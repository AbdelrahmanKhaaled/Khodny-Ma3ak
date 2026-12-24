import { randomUUID } from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';
import { randomDigits, safeEqualHex, maskPhone, PASSWORD_POLICY } from './auth.crypto.js';

const APP_TO_TYPE = { customer: 'CUSTOMER', captain: 'CAPTAIN', admin: 'ADMIN' };

/**
 * Authentication flows.
 *
 * Mobile (FR-AUTH-001/002/003): phone OTP is the only sign-in method.
 *   1. POST /auth/otp/request  - same response whether or not the phone is registered.
 *   2. POST /auth/otp/verify   - verified + profile exists for that app  -> session (signed in)
 *                                verified + no profile for that app       -> short-lived registration token
 *      No account is created and no session is opened before a successful verification.
 *   3. POST /auth/register/{customer|captain} - consumes the registration token once, creates the identity
 *      (or adds the second profile to an existing identity, R-02) and opens the session atomically.
 * Admin: email + password (Argon2id), lockout after ADMIN_MAX_FAILED_LOGINS, uniform errors.
 *
 * OTP parameters are DEC-06 (pending) and come from configuration. Codes are random, stored only as
 * HMAC('otp', challengeId:code), single-use, limited by attempts, expiry, resend cooldown and a send window.
 */
export function createAuthService({ env, prisma, repo, sessions, users, accessControl, hasher, passwords, normalizePhone, sms, rateLimitStore, audit, tokens, logger }) {
  const codeHash = (challengeId, code) => hasher.hmac('otp', `${challengeId}:${code}`);
  const phoneKey = (phone) => hasher.hmac('phone', phone).slice(0, 32);

  async function limit(key, windowMs) {
    try {
      return await rateLimitStore.hit(key, windowMs);
    } catch (err) {
      logger.warn({ reason: err.message }, 'OTP limiter unavailable (fail closed)');
      throw new ApiError(503, 'Service temporarily unavailable', { code: 'RATE_LIMIT_UNAVAILABLE' });
    }
  }

  async function tokensResponse(bundle, userId) {
    return { ...bundle, user: await users.getMe(prisma, userId) };
  }

  return {
    // ---------------------------------------------- OTP ------------------------------------------------------
    async requestOtp({ phone: rawPhone, app }, ctx) {
      const phone = normalizePhone(rawPhone);
      if (!phone) throw new ApiError(422, 'Invalid phone number', { code: 'INVALID_PHONE' });
      if (sms.kind === 'disabled') throw new ApiError(503, 'Login code delivery is not available', { code: 'OTP_DELIVERY_UNAVAILABLE' });

      const pk = phoneKey(phone);
      const cooldown = await limit(`${env.VALKEY_KEY_PREFIX}:otp:cooldown:${pk}`, env.OTP_RESEND_INTERVAL_SECONDS * 1000);
      if (cooldown.count > 1) {
        throw new ApiError(429, 'Please wait before requesting a new code', { code: 'OTP_RESEND_TOO_SOON', details: [{ retryAfterSeconds: Math.ceil(cooldown.ttlMs / 1000) }] });
      }
      const window = await limit(`${env.VALKEY_KEY_PREFIX}:otp:window:${pk}`, env.OTP_SEND_WINDOW_SECONDS * 1000);
      if (window.count > env.OTP_MAX_SENDS_PER_WINDOW) {
        await audit.recordBestEffort(prisma, { action: 'auth.otp_send_limited', resourceType: 'phone', resourceId: pk, outcome: 'DENIED', metadata: { phone: maskPhone(phone) } }, ctx);
        throw new ApiError(429, 'Too many codes requested; try later', { code: 'OTP_SEND_LIMIT', details: [{ retryAfterSeconds: Math.ceil(window.ttlMs / 1000) }] });
      }

      const id = randomUUID();
      const code = randomDigits(env.OTP_LENGTH);
      const expiresAt = new Date(Date.now() + env.OTP_TTL_SECONDS * 1000);
      await prisma.$transaction(async (tx) => {
        await repo.supersedePending(tx, phone); // only the newest code is valid
        await repo.createChallenge(tx, { id, phoneE164: phone, appType: APP_TO_TYPE[app], codeHash: codeHash(id, code), maxAttempts: env.OTP_MAX_ATTEMPTS, expiresAt, requestIpHash: ctx.ip ? hasher.hmac('ip', ctx.ip) : null });
      });
      try {
        await sms.sendOtp({ to: phone, code, purpose: 'LOGIN', challengeId: id });
      } catch (err) {
        await repo.markDeliveryFailed(prisma, id);
        await audit.recordBestEffort(prisma, { action: 'auth.otp_delivery_failed', resourceType: 'otp_challenge', resourceId: id, outcome: 'FAILURE', metadata: { phone: maskPhone(phone) } }, ctx);
        if (err instanceof ApiError) throw err;
        throw new ApiError(503, 'Could not send the login code', { code: 'OTP_DELIVERY_FAILED' });
      }
      await audit.recordBestEffort(prisma, { action: 'auth.otp_requested', resourceType: 'otp_challenge', resourceId: id, metadata: { phone: maskPhone(phone), app } }, ctx);
      return { challengeId: id, expiresAt: expiresAt.toISOString(), codeLength: env.OTP_LENGTH, resendAfterSeconds: env.OTP_RESEND_INTERVAL_SECONDS };
    },

    async verifyOtp({ challengeId, code, app, device }, ctx) {
      const result = await prisma.$transaction(async (tx) => {
        const c = await repo.lockChallenge(tx, challengeId);
        if (!c || c.appType !== APP_TO_TYPE[app]) return { error: 'OTP_INVALID' };
        if (c.status === 'VERIFIED') return { error: 'OTP_ALREADY_USED', c };
        if (c.status === 'LOCKED') return { error: 'OTP_LOCKED', c };
        if (c.status !== 'PENDING') return { error: 'OTP_INVALID', c };
        if (c.expiresAt <= new Date()) return { error: 'OTP_EXPIRED', c };
        if (!safeEqualHex(c.codeHash, codeHash(c.id, code))) {
          const lock = c.attemptCount + 1 >= c.maxAttempts;
          await repo.recordFailedAttempt(tx, c.id, { lock });
          return { error: lock ? 'OTP_LOCKED' : 'OTP_INVALID', c, attemptsLeft: Math.max(0, c.maxAttempts - c.attemptCount - 1) };
        }
        await repo.markVerified(tx, c.id);
        const account = await users.lockAccountByPhone(tx, c.phoneE164);
        const hasProfile = account && (app === 'customer' ? account.customerProfileId : account.captainProfileId);
        if (hasProfile) {
          await repo.consume(tx, c.id);
          if (account.status !== 'ACTIVE') return { error: `ACCOUNT_${account.status}`, c, userId: account.id };
          const bundle = await sessions.createSession(tx, { userId: account.id, app, device, ip: ctx.ip, userAgent: ctx.userAgent });
          return { signedIn: true, bundle, userId: account.id, c };
        }
        return { registration: true, c, existingIdentity: Boolean(account) };
      });

      const phone = result.c ? maskPhone(result.c.phoneE164) : undefined;
      if (result.error) {
        await audit.recordBestEffort(prisma, { action: 'auth.otp_verify_failed', resourceType: 'otp_challenge', resourceId: challengeId, outcome: 'FAILURE', metadata: { reason: result.error, phone } }, { ...ctx, actorId: result.userId ?? null });
        const map = {
          OTP_INVALID: [400, 'Invalid code'],
          OTP_EXPIRED: [400, 'The code has expired; request a new one'],
          OTP_LOCKED: [400, 'Too many wrong attempts; request a new code'],
          OTP_ALREADY_USED: [400, 'This code was already used'],
          ACCOUNT_SUSPENDED: [403, 'This account is suspended'],
          ACCOUNT_DEACTIVATED: [403, 'This account is deactivated'],
        };
        const [status, message] = map[result.error];
        throw new ApiError(status, message, { code: result.error, details: result.attemptsLeft !== undefined ? [{ attemptsLeft: result.attemptsLeft }] : undefined });
      }
      if (result.signedIn) {
        await audit.recordBestEffort(prisma, { action: 'auth.login_succeeded', resourceType: 'session', resourceId: result.bundle.session.id, metadata: { app, method: 'otp' } }, { ...ctx, actorType: 'USER', actorId: result.userId });
        return { status: 'AUTHENTICATED', ...(await tokensResponse(result.bundle, result.userId)) };
      }
      const reg = await tokens.signRegistration({ challengeId, phone: result.c.phoneE164, app });
      return { status: 'REGISTRATION_REQUIRED', registrationToken: reg.token, registrationTokenExpiresAt: reg.expiresAt.toISOString(), existingIdentity: result.existingIdentity };
    },

    /** Consume a registration token once; create the profile and the session in one transaction. */
    async register(app, { registrationToken, fullName, email, device }, ctx) {
      const claims = await tokens.verifyRegistration(registrationToken);
      if (claims.app !== app) throw new ApiError(401, 'Invalid token', { code: 'REGISTRATION_TOKEN_INVALID' });
      const out = await prisma.$transaction(async (tx) => {
        const c = await repo.lockChallenge(tx, claims.challengeId);
        const valid = c && c.status === 'VERIFIED' && !c.consumedAt && c.phoneE164 === claims.phone && c.appType === APP_TO_TYPE[app];
        if (!valid || !(await repo.consume(tx, c.id))) throw new ApiError(401, 'Registration token already used or invalid', { code: 'REGISTRATION_TOKEN_INVALID' });
        const { userId } = await users.registerProfile(tx, { phone: c.phoneE164, app, fullName, email }, ctx);
        const bundle = await sessions.createSession(tx, { userId, app, device, ip: ctx.ip, userAgent: ctx.userAgent });
        return { userId, bundle };
      });
      await audit.recordBestEffort(prisma, { action: 'auth.login_succeeded', resourceType: 'session', resourceId: out.bundle.session.id, metadata: { app, method: 'registration' } }, { ...ctx, actorType: 'USER', actorId: out.userId });
      return { status: 'AUTHENTICATED', ...(await tokensResponse(out.bundle, out.userId)) };
    },

    // ---------------------------------------------- admin ----------------------------------------------------
    async adminLogin({ email, password, device }, ctx) {
      const lim = await limit(`${env.VALKEY_KEY_PREFIX}:admin-login:${hasher.hmac('email', email).slice(0, 32)}`, env.ADMIN_LOCKOUT_MINUTES * 60_000);
      const tooMany = new ApiError(429, 'Too many sign-in attempts; try again later', { code: 'TOO_MANY_ATTEMPTS' });
      const invalid = new ApiError(401, 'Invalid email or password', { code: 'INVALID_CREDENTIALS' });
      if (lim.count > env.ADMIN_MAX_FAILED_LOGINS * 2) throw tooMany;

      const admin = await users.findAdminByEmail(prisma, email);
      if (!admin) {
        await passwords.verifyDummy(password);
        await audit.recordBestEffort(prisma, { action: 'auth.admin_login_failed', resourceType: 'admin', outcome: 'FAILURE', metadata: { reason: 'invalid_credentials' } }, ctx);
        throw invalid;
      }
      if (admin.lockedUntil && admin.lockedUntil > new Date()) {
        await passwords.verifyDummy(password);
        await audit.recordBestEffort(prisma, { action: 'auth.admin_login_failed', resourceType: 'admin', resourceId: admin.userId, outcome: 'DENIED', metadata: { reason: 'locked' } }, ctx);
        throw tooMany;
      }
      const ok = await passwords.verify(admin.passwordHash, password);
      if (!ok) {
        const after = await users.recordAdminFailure(prisma, admin.id, { maxFailures: env.ADMIN_MAX_FAILED_LOGINS, lockUntil: new Date(Date.now() + env.ADMIN_LOCKOUT_MINUTES * 60_000) });
        const locked = Boolean(after?.lockedUntil && after.lockedUntil > new Date());
        await audit.recordBestEffort(prisma, { action: locked ? 'auth.admin_locked' : 'auth.admin_login_failed', resourceType: 'admin', resourceId: admin.userId, outcome: 'FAILURE', metadata: { reason: 'invalid_credentials', locked } }, ctx);
        throw locked ? tooMany : invalid;
      }
      if (admin.user.status !== 'ACTIVE') {
        await audit.recordBestEffort(prisma, { action: 'auth.admin_login_failed', resourceType: 'admin', resourceId: admin.userId, outcome: 'DENIED', metadata: { reason: `account_${admin.user.status.toLowerCase()}` } }, ctx);
        throw new ApiError(403, 'This account is not active', { code: `ACCOUNT_${admin.user.status}` });
      }
      const newHash = passwords.needsRehash(admin.passwordHash) ? await passwords.hash(password) : null;
      const bundle = await prisma.$transaction(async (tx) => {
        await users.recordAdminSuccess(tx, admin.id, newHash);
        return sessions.createSession(tx, { userId: admin.userId, app: 'admin', device, ip: ctx.ip, userAgent: ctx.userAgent });
      });
      await audit.recordBestEffort(prisma, { action: 'auth.login_succeeded', resourceType: 'session', resourceId: bundle.session.id, metadata: { app: 'admin', method: 'password', rehashed: Boolean(newHash) } }, { ...ctx, actorType: 'ADMIN', actorId: admin.userId });
      const me = await users.getMe(prisma, admin.userId);
      return { status: 'AUTHENTICATED', ...bundle, user: { ...me, roles: await accessControl.rolesForUser(prisma, admin.userId) } };
    },

    async changeAdminPassword(auth, { currentPassword, newPassword }, ctx) {
      const admin = await users.findAdminByUserId(prisma, auth.userId);
      if (!admin) throw ApiError.forbidden();
      if (!(await passwords.verify(admin.passwordHash, currentPassword))) {
        await audit.recordBestEffort(prisma, { action: 'auth.password_change_failed', resourceType: 'admin', resourceId: auth.userId, outcome: 'FAILURE' }, ctx);
        throw new ApiError(401, 'Current password is incorrect', { code: 'INVALID_CREDENTIALS' });
      }
      if (newPassword.length < PASSWORD_POLICY.minLength || newPassword.length > PASSWORD_POLICY.maxLength) throw ApiError.validation([{ path: 'newPassword', message: `must be ${PASSWORD_POLICY.minLength}-${PASSWORD_POLICY.maxLength} characters` }]);
      if (newPassword === currentPassword || newPassword.toLowerCase().includes(admin.email.split('@')[0].toLowerCase())) {
        throw ApiError.validation([{ path: 'newPassword', message: 'must differ from the current password and not contain the email name' }]);
      }
      const hash = await passwords.hash(newPassword);
      const revoked = await prisma.$transaction(async (tx) => {
        await users.updateAdminPassword(tx, auth.userId, hash);
        const all = await sessions.revokeAllForUser(tx, auth.userId, 'PASSWORD_CHANGED');
        await audit.record(tx, { action: 'auth.password_changed', resourceType: 'admin', resourceId: auth.userId, metadata: { revokedSessions: all } }, ctx);
        return all;
      });
      return { passwordChanged: true, revokedSessions: revoked, reauthenticate: true };
    },

    // ---------------------------------------------- sessions -------------------------------------------------
    refresh: (refreshToken, ctx) => sessions.refresh(refreshToken, ctx),

    async logout(auth, ctx) {
      const n = await sessions.revokeSession(prisma, auth.sessionId, 'LOGOUT');
      await audit.recordBestEffort(prisma, { action: 'auth.logout', resourceType: 'session', resourceId: auth.sessionId }, ctx);
      return { loggedOut: n > 0 };
    },
    async logoutAll(auth, ctx) {
      const n = await sessions.revokeAllForUser(prisma, auth.userId, 'LOGOUT_ALL');
      await audit.recordBestEffort(prisma, { action: 'auth.logout_all', resourceType: 'user', resourceId: auth.userId, metadata: { revokedSessions: n } }, ctx);
      return { revokedSessions: n };
    },
  };
}
