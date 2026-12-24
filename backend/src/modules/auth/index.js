// Public interface of the auth module.
import { createAuthRepository } from './auth.repository.js';
import { createSessionService } from './session.service.js';
import { createAuthService } from './auth.service.js';
import { createHasher, createPasswordHasher, createPhoneNormalizer } from './auth.crypto.js';
import { createTokenService } from './auth.tokens.js';

export { createAuthRouter, createMySecurityRouter } from './auth.routes.js';
export { authSwagger } from './auth.swagger.js';
export { createHasher, createPasswordHasher, createPhoneNormalizer, maskPhone, PASSWORD_POLICY } from './auth.crypto.js';

/** Fail at startup (names only, never values) when the API is started without auth secrets. */
export function assertAuthConfig(env) {
  const missing = ['AUTH_JWT_SECRET', 'AUTH_HMAC_SECRET'].filter((k) => !env[k]);
  if (missing.length) throw new Error(`Authentication is not configured: set ${missing.join(', ')} (see backend/.env.example)`);
}

/**
 * Build the auth module. `users` and `accessControl` are the other modules' public services.
 * Returns the session service (verifier + revocation used by other modules) and the auth flows.
 */
export function createAuthModule({ env, prisma, users, accessControl, audit, sms, rateLimitStore, logger }) {
  assertAuthConfig(env);
  const repo = createAuthRepository();
  const hasher = createHasher(env.AUTH_HMAC_SECRET);
  const tokens = createTokenService(env);
  const passwords = createPasswordHasher(env);
  const sessions = createSessionService({ env, prisma, repo, tokens, hasher, users, accessControl, audit, logger });
  const auth = createAuthService({ env, prisma, repo, sessions, users, accessControl, hasher, passwords, normalizePhone: createPhoneNormalizer(env), sms, rateLimitStore, audit, tokens, logger });
  return { sessions, auth, hasher, passwords, tokens };
}
