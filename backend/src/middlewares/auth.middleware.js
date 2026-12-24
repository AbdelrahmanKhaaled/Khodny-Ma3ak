import { ApiError } from '../utils/ApiError.js';

/**
 * Authentication guard. `verifier(token)` (the auth module's verifyAccessToken) validates the access token,
 * the session (not revoked, not expired) and the account status, and returns the req.auth context:
 *   req.auth = { userId, sessionId, app: 'customer'|'captain'|'admin', permissions: string[] }
 * Without a verifier the guard fails closed (501). Identity is never taken from headers or body.
 */
export function requireAuth(verifier) {
  return async (req, _res, next) => {
    try {
      if (typeof verifier !== 'function') throw ApiError.notImplemented('Authentication is not available yet');
      const header = req.get('authorization') ?? '';
      const [scheme, token, extra] = header.split(' ');
      if (scheme !== 'Bearer' || !token || extra !== undefined) throw ApiError.unauthorized();
      const auth = await verifier(token);
      if (!auth) throw ApiError.unauthorized();
      req.auth = auth;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Restrict a route to sessions of the given app(s). Deny by default. */
export function requireApp(...apps) {
  return (req, _res, next) => {
    if (!req.auth) return next(ApiError.unauthorized());
    if (!apps.includes(req.auth.app)) return next(new ApiError(403, 'This endpoint is not available for this app', { code: 'WRONG_APP' }));
    return next();
  };
}
