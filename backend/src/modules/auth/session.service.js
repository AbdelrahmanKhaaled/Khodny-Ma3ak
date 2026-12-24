import { randomUUID } from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';
import { randomToken } from './auth.crypto.js';

const APP_TO_TYPE = { customer: 'CUSTOMER', captain: 'CAPTAIN', admin: 'ADMIN' };
const TYPE_TO_APP = { CUSTOMER: 'customer', CAPTAIN: 'captain', ADMIN: 'admin' };

/**
 * Sessions, devices and refresh-token rotation.
 *
 * - A session is bound to one device (mobile: required; admin web: optional) and one app (NFR-SEC-02).
 *   Logging in again on the same device+app revokes the previous session of that device.
 * - Refresh tokens are 256-bit random strings; only HMAC('refresh', token) is stored. Every refresh rotates:
 *   the old token becomes ROTATED and points to its replacement.
 * - Reuse detection: presenting a ROTATED token after REFRESH_REUSE_GRACE_SECONDS revokes the whole session
 *   (token family). Inside the grace window a concurrent duplicate refresh gets 409 REFRESH_CONFLICT and
 *   nothing is revoked (two parallel requests from one legitimate client).
 * - Access tokens are verified against the session and the account on every request.
 */
export function createSessionService({ env, prisma, repo, tokens, hasher, users, accessControl, audit, logger }) {
  const hashRefresh = (token) => hasher.hmac('refresh', token);
  const sessionTtlMs = (app) => (app === 'admin' ? env.ADMIN_SESSION_TTL_HOURS * 3600_000 : env.MOBILE_SESSION_TTL_DAYS * 86400_000);

  async function issueRefresh(tx, sessionId, expiresAt) {
    const refreshToken = randomToken(32);
    const { id } = await repo.insertRefreshToken(tx, { id: randomUUID(), sessionId, tokenHash: hashRefresh(refreshToken), expiresAt });
    return { refreshToken, refreshTokenId: id };
  }

  async function bundle(userId, sessionId, app, refreshToken, refreshExpiresAt) {
    const access = await tokens.signAccess({ userId, sessionId, app });
    return {
      tokenType: 'Bearer',
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      refreshToken,
      refreshTokenExpiresAt: refreshExpiresAt.toISOString(),
      session: { id: sessionId, app },
    };
  }

  return {
    /** Create a session (+device, +refresh token) inside the caller's transaction. */
    async createSession(tx, { userId, app, device, ip, userAgent }) {
      let deviceId = null;
      if (device) {
        ({ id: deviceId } = await repo.upsertDevice(tx, { userId, appType: APP_TO_TYPE[app], platform: device.platform, deviceKey: device.deviceKey, label: device.label }));
        await repo.revokeSessions(tx, { deviceId, appType: APP_TO_TYPE[app] }, 'REPLACED_ON_DEVICE');
      } else if (app !== 'admin') {
        throw ApiError.badRequest('A registered device is required for mobile sessions');
      }
      const expiresAt = new Date(Date.now() + sessionTtlMs(app));
      const { id: sessionId } = await repo.createSession(tx, {
        id: randomUUID(),
        userId,
        deviceId,
        appType: APP_TO_TYPE[app],
        expiresAt,
        ipHash: ip ? hasher.hmac('ip', ip) : null,
        userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
      });
      const { refreshToken } = await issueRefresh(tx, sessionId, expiresAt);
      return bundle(userId, sessionId, app, refreshToken, expiresAt);
    },

    /** Rotate a refresh token. One transaction, row-locked on the presented token. */
    async refresh(refreshToken, ctx) {
      if (typeof refreshToken !== 'string' || refreshToken.length < 20 || refreshToken.length > 512) throw new ApiError(401, 'Invalid refresh token', { code: 'REFRESH_TOKEN_INVALID' });
      const outcome = await prisma.$transaction(async (tx) => {
        const row = await repo.lockRefreshToken(tx, hashRefresh(refreshToken));
        if (!row) return { error: 'REFRESH_TOKEN_INVALID' };
        const session = await repo.findSession(tx, row.sessionId);
        if (row.status === 'REVOKED' || !session || session.revokedAt) return { error: 'SESSION_REVOKED', session };
        if (row.status === 'ROTATED') {
          const graceMs = env.REFRESH_REUSE_GRACE_SECONDS * 1000;
          if (row.rotatedAt && Date.now() - row.rotatedAt.getTime() <= graceMs) return { error: 'REFRESH_CONFLICT', session };
          await repo.revokeSessions(tx, { id: session.id }, 'REFRESH_TOKEN_REUSE');
          return { error: 'REFRESH_TOKEN_REUSED', session, revoked: true };
        }
        if (row.expiresAt <= new Date() || session.expiresAt <= new Date()) return { error: 'SESSION_EXPIRED', session };
        const account = await users.getAccountSummary(tx, session.userId);
        if (!account || account.status !== 'ACTIVE') {
          await repo.revokeSessions(tx, { id: session.id }, `ACCOUNT_${account?.status ?? 'MISSING'}`);
          return { error: 'ACCOUNT_NOT_ACTIVE', session, revoked: true };
        }
        const next = await issueRefresh(tx, session.id, session.expiresAt);
        await repo.markRotated(tx, row.id, next.refreshTokenId);
        await repo.touchSession(tx, session.id);
        return { session, refreshToken: next.refreshToken };
      });

      if (outcome.error) {
        const s = outcome.session;
        if (outcome.error === 'REFRESH_TOKEN_REUSED') {
          logger.warn({ sessionId: s?.id, userId: s?.userId, requestId: ctx.correlationId }, 'refresh token reuse detected; session revoked');
          await audit.recordBestEffort(prisma, { action: 'auth.refresh_reuse_detected', resourceType: 'session', resourceId: s?.id, outcome: 'DENIED', metadata: { revoked: true } }, { ...ctx, actorType: 'USER', actorId: s?.userId });
        }
        const map = {
          REFRESH_TOKEN_INVALID: [401, 'Invalid refresh token'],
          SESSION_REVOKED: [401, 'Session has been revoked'],
          REFRESH_CONFLICT: [409, 'This refresh token was just used; use the newest tokens'],
          REFRESH_TOKEN_REUSED: [401, 'Refresh token reuse detected; session revoked'],
          SESSION_EXPIRED: [401, 'Session expired'],
          ACCOUNT_NOT_ACTIVE: [403, 'This account is not active'],
        };
        const [status, message] = map[outcome.error];
        throw new ApiError(status, message, { code: outcome.error });
      }
      const s = outcome.session;
      return bundle(s.userId, s.id, TYPE_TO_APP[s.appType], outcome.refreshToken, s.expiresAt);
    },

    /** Verifier for requireAuth(): token -> req.auth. Rejects revoked/expired sessions and inactive accounts. */
    async verifyAccessToken(token) {
      const claims = await tokens.verifyAccess(token);
      const session = await repo.findSession(prisma, claims.sessionId);
      if (!session || session.userId !== claims.userId || TYPE_TO_APP[session.appType] !== claims.app) throw ApiError.unauthorized();
      if (session.revokedAt) throw new ApiError(401, 'Session has been revoked', { code: 'SESSION_REVOKED' });
      if (session.expiresAt <= new Date()) throw new ApiError(401, 'Session expired', { code: 'SESSION_EXPIRED' });
      const account = await users.getAccountSummary(prisma, claims.userId);
      if (!account) throw ApiError.unauthorized();
      if (account.status !== 'ACTIVE') throw new ApiError(403, 'This account is not active', { code: `ACCOUNT_${account.status}` });
      const hasProfile = { customer: account.hasCustomer, captain: account.hasCaptain, admin: account.isAdmin }[claims.app];
      if (!hasProfile) throw ApiError.unauthorized();
      const permissions = claims.app === 'admin' ? await accessControl.permissionsForUser(prisma, claims.userId) : [];
      return { userId: claims.userId, sessionId: session.id, app: claims.app, permissions };
    },

    revokeSession: (db, sessionId, reason) => repo.revokeSessions(db, { id: sessionId }, reason),
    /** Used by the users module (suspension) through injection. */
    revokeAllForUser: (db, userId, reason) => repo.revokeSessions(db, { userId }, reason),

    listMySessions: async (userId, currentSessionId) =>
      (await repo.listActiveSessions(prisma, userId)).map((s) => ({ ...s, app: TYPE_TO_APP[s.appType], appType: undefined, current: s.id === currentSessionId })),

    /** Ownership: another user's session id is reported as not found (no enumeration). */
    async revokeMySession(userId, sessionId, ctx) {
      const s = await repo.findSession(prisma, sessionId);
      if (!s || s.userId !== userId) throw ApiError.notFound('Session not found');
      const n = await repo.revokeSessions(prisma, { id: sessionId }, 'USER_REVOKED');
      await audit.record(prisma, { action: 'auth.session_revoked', resourceType: 'session', resourceId: sessionId, metadata: { revoked: n } }, ctx);
      return { sessionId, revoked: n > 0 };
    },

    listMyDevices: (userId) => repo.listDevices(prisma, userId),

    async revokeMyDevice(userId, deviceId, ctx) {
      return prisma.$transaction(async (tx) => {
        const d = await repo.findDevice(tx, deviceId);
        if (!d || d.userId !== userId) throw ApiError.notFound('Device not found');
        if (!d.revokedAt) await repo.revokeDevice(tx, deviceId);
        const n = await repo.revokeSessions(tx, { deviceId }, 'DEVICE_REVOKED');
        await audit.record(tx, { action: 'auth.device_revoked', resourceType: 'device', resourceId: deviceId, metadata: { revokedSessions: n } }, ctx);
        return { deviceId, revokedSessions: n };
      });
    },
  };
}
