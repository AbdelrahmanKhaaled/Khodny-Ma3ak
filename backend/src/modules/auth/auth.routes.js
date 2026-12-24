import { Router } from 'express';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireApp } from '../../middlewares/auth.middleware.js';
import { createRateLimiter } from '../../middlewares/rate-limit.middleware.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { auditContext } from '../audit/index.js';
import { otpRequestBody, otpVerifyBody, registerCustomerBody, registerCaptainBody, adminLoginBody, refreshBody, changePasswordBody, idParam } from './auth.validation.js';

const ctxOf = (req) => ({ ...auditContext(req), userAgent: req.get('user-agent') });

/** Credentials must never be cached by browsers or proxies. */
const noStore = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  next();
};

/**
 * /api/v1/auth. Every route is behind a dedicated per-IP limiter that FAILS CLOSED (503) when Valkey is down.
 * These endpoints are NOT wrapped by the generic idempotency layer on purpose: their responses contain
 * credentials, which must never be stored or replayed. OTP challenges and registration tokens are
 * single-use, which gives the same protection.
 */
export function createAuthRouter({ env, logger, auth, authenticate, rateLimitStore }) {
  const router = Router();
  router.use(noStore);
  router.use(createRateLimiter({ store: rateLimitStore, env, logger, name: 'auth', limit: env.AUTH_RATE_LIMIT_MAX, windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS, failMode: 'closed' }));

  router.post('/otp/request', validate({ body: otpRequestBody }), async (req, res) => {
    try {
      return ApiResponse.ok(res, await auth.requestOtp(req.validated.body, ctxOf(req)), { message: 'If the number can receive SMS, a code has been sent' });
    } catch (err) {
      const retry = err?.details?.[0]?.retryAfterSeconds;
      if (retry) res.setHeader('Retry-After', String(retry));
      throw err;
    }
  });
  router.post('/otp/verify', validate({ body: otpVerifyBody }), async (req, res) => {
    const data = await auth.verifyOtp(req.validated.body, ctxOf(req));
    return ApiResponse.ok(res, data, { message: data.status === 'AUTHENTICATED' ? 'Signed in' : 'Registration required' });
  });
  router.post('/register/customer', validate({ body: registerCustomerBody }), async (req, res) =>
    ApiResponse.created(res, await auth.register('customer', req.validated.body, ctxOf(req)), 'Customer account created'));
  router.post('/register/captain', validate({ body: registerCaptainBody }), async (req, res) =>
    ApiResponse.created(res, await auth.register('captain', req.validated.body, ctxOf(req)), 'Captain account created'));
  router.post('/admin/login', validate({ body: adminLoginBody }), async (req, res) =>
    ApiResponse.ok(res, await auth.adminLogin(req.validated.body, ctxOf(req)), { message: 'Signed in' }));
  router.post('/refresh', validate({ body: refreshBody }), async (req, res) =>
    ApiResponse.ok(res, await auth.refresh(req.validated.body.refreshToken, ctxOf(req)), { message: 'Tokens refreshed' }));
  router.post('/logout', authenticate, async (req, res) => ApiResponse.ok(res, await auth.logout(req.auth, ctxOf(req)), { message: 'Signed out' }));
  router.post('/logout-all', authenticate, async (req, res) => ApiResponse.ok(res, await auth.logoutAll(req.auth, ctxOf(req)), { message: 'Signed out everywhere' }));
  return router;
}

/** /api/v1/me/{sessions,devices,password}: the caller's own security objects only (ownership enforced). */
export function createMySecurityRouter({ sessions, auth, authenticate }) {
  const router = Router();
  router.use(noStore);
  router.get('/sessions', authenticate, async (req, res) => ApiResponse.ok(res, await sessions.listMySessions(req.auth.userId, req.auth.sessionId)));
  router.delete('/sessions/:id', authenticate, validate({ params: idParam }), async (req, res) =>
    ApiResponse.ok(res, await sessions.revokeMySession(req.auth.userId, req.validated.params.id, ctxOf(req)), { message: 'Session revoked' }));
  router.get('/devices', authenticate, async (req, res) => ApiResponse.ok(res, await sessions.listMyDevices(req.auth.userId)));
  router.delete('/devices/:id', authenticate, validate({ params: idParam }), async (req, res) =>
    ApiResponse.ok(res, await sessions.revokeMyDevice(req.auth.userId, req.validated.params.id, ctxOf(req)), { message: 'Device removed' }));
  router.post('/password', authenticate, requireApp('admin'), validate({ body: changePasswordBody }), async (req, res) =>
    ApiResponse.ok(res, await auth.changeAdminPassword(req.auth, req.validated.body, ctxOf(req)), { message: 'Password changed; sign in again' }));
  return router;
}
