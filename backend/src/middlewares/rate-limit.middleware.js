import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';

/**
 * Distributed fixed-window rate limiter.
 *
 * Client identity is req.ip. With TRUST_PROXY=false it is the socket address; behind Nginx set
 * TRUST_PROXY to the proxy hop count/address so Express derives the client IP from X-Forwarded-For
 * ONLY from trusted hops. X-Forwarded-For sent by arbitrary clients is ignored otherwise.
 *
 * Failure policy when the store is unavailable:
 *   failMode 'closed' (default, mandatory for sensitive policies): respond 503 RATE_LIMIT_UNAVAILABLE.
 *   failMode 'open'  : allow the request and log a warning. Only for low-risk, read-only routes.
 * Health/readiness routes are mounted before the limiter and are never affected.
 *
 * Future auth policies (login, OTP, QR verification) call createRateLimiter with their own
 * name/limit/window/keyGenerator and failMode 'closed'.
 */
export function createRateLimiter({
  store,
  env,
  logger,
  name = 'global',
  limit = env.RATE_LIMIT_MAX,
  windowMs = env.RATE_LIMIT_WINDOW_MS,
  failMode = env.RATE_LIMIT_FAIL_MODE,
  keyGenerator = (req) => req.ip ?? 'unknown',
}) {
  return async (req, res, next) => {
    let result;
    try {
      const key = `${env.VALKEY_KEY_PREFIX}:rl:${name}:${keyGenerator(req)}`;
      result = await store.hit(key, windowMs);
    } catch (err) {
      logger.warn({ reason: err.message, code: err.code, policy: name, failMode, requestId: req.id }, 'rate limit store unavailable');
      if (failMode === 'open') return next();
      return next(new ApiError(503, 'Service temporarily unavailable', { code: 'RATE_LIMIT_UNAVAILABLE' }));
    }
    const resetSeconds = Math.max(1, Math.ceil(result.ttlMs / 1000));
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - result.count)));
    res.setHeader('RateLimit-Reset', String(resetSeconds));
    if (result.count > limit) {
      res.setHeader('Retry-After', String(resetSeconds));
      logger.warn({ policy: name, requestId: req.id }, 'rate limit exceeded');
      return ApiResponse.error(res, { status: 429, message: 'Too many requests', code: 'RATE_LIMITED' });
    }
    return next();
  };
}
