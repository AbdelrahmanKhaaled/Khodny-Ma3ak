import { randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify, errors } from 'jose';
import { ApiError } from '../../utils/ApiError.js';

export const AUDIENCE = Object.freeze({ access: 'khodny:access', registration: 'khodny:registration' });
const APPS = new Set(['customer', 'captain', 'admin']);

/**
 * Short-lived signed tokens (HS256, AUTH_JWT_SECRET):
 *   access       - {sub: userId, sid: sessionId, app}; ACCESS_TOKEN_TTL_SECONDS (default 15 min). The session
 *                  and account status are re-checked on every request, so revocation is immediate.
 *   registration - {sub: otpChallengeId, phone, app}; issued after a verified OTP for a phone that has no
 *                  profile for that app yet. Single-use: consuming it marks the challenge consumed.
 * Refresh tokens are NOT JWTs: they are random opaque strings stored only as keyed hashes.
 */
export function createTokenService(env) {
  if (!env.AUTH_JWT_SECRET) throw new Error('AUTH_JWT_SECRET is required');
  const key = new TextEncoder().encode(env.AUTH_JWT_SECRET);
  const issuer = env.AUTH_JWT_ISSUER;

  async function sign(audience, subject, claims, ttlSeconds) {
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(subject)
      .setIssuedAt(now)
      .setExpirationTime(now + ttlSeconds)
      .setJti(randomUUID())
      .sign(key);
    return { token, expiresAt: new Date((now + ttlSeconds) * 1000) };
  }

  async function verify(audience, token, invalidCode) {
    if (typeof token !== 'string' || token.length > 4096) throw new ApiError(401, 'Invalid token', { code: invalidCode });
    try {
      const { payload } = await jwtVerify(token, key, { issuer, audience, algorithms: ['HS256'], clockTolerance: 5 });
      return payload;
    } catch (err) {
      if (err instanceof errors.JWTExpired) throw new ApiError(401, 'Token expired', { code: 'TOKEN_EXPIRED' });
      throw new ApiError(401, 'Invalid token', { code: invalidCode });
    }
  }

  return {
    signAccess: ({ userId, sessionId, app }) => sign(AUDIENCE.access, userId, { sid: sessionId, app }, env.ACCESS_TOKEN_TTL_SECONDS),
    async verifyAccess(token) {
      const p = await verify(AUDIENCE.access, token, 'UNAUTHORIZED');
      if (typeof p.sid !== 'string' || !APPS.has(p.app) || typeof p.sub !== 'string') throw ApiError.unauthorized('Invalid token');
      return { userId: p.sub, sessionId: p.sid, app: p.app };
    },
    signRegistration: ({ challengeId, phone, app }) => sign(AUDIENCE.registration, challengeId, { phone, app }, env.REGISTRATION_TOKEN_TTL_SECONDS),
    async verifyRegistration(token) {
      const p = await verify(AUDIENCE.registration, token, 'REGISTRATION_TOKEN_INVALID');
      if (typeof p.phone !== 'string' || !APPS.has(p.app)) throw new ApiError(401, 'Invalid token', { code: 'REGISTRATION_TOKEN_INVALID' });
      return { challengeId: p.sub, phone: p.phone, app: p.app };
    },
  };
}
