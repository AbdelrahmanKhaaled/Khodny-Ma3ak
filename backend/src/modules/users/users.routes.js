import { Router } from 'express';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireApp } from '../../middlewares/auth.middleware.js';
import { idempotent } from '../../middlewares/idempotency.middleware.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { buildPageMeta } from '../../utils/pagination.js';
import { auditContext } from '../audit/index.js';
import { updateCustomerProfileBody, updateCaptainProfileBody, listUsersQuery, userIdParams, changeStatusBody } from './users.validation.js';

/** /api/v1/me (profile of the authenticated account only: ownership comes from req.auth, never from input). */
export function createMeRouter({ prisma, users, accessControl, authenticate }) {
  const router = Router();
  router.get('/', authenticate, async (req, res) => {
    const me = await users.getMe(prisma, req.auth.userId);
    const extra = req.auth.app === 'admin' ? { roles: await accessControl.rolesForUser(prisma, req.auth.userId), permissions: req.auth.permissions } : {};
    return ApiResponse.ok(res, { ...me, app: req.auth.app, ...extra });
  });
  router.patch('/customer-profile', authenticate, requireApp('customer'), validate({ body: updateCustomerProfileBody }), async (req, res) =>
    ApiResponse.ok(res, await users.updateMyProfile(prisma, req.auth.userId, 'customer', req.validated.body, auditContext(req)), { message: 'Profile updated' }));
  router.patch('/captain-profile', authenticate, requireApp('captain'), validate({ body: updateCaptainProfileBody }), async (req, res) =>
    ApiResponse.ok(res, await users.updateMyProfile(prisma, req.auth.userId, 'captain', req.validated.body, auditContext(req)), { message: 'Profile updated' }));
  return router;
}

/** /api/v1/admin/users: account administration (admin app; per-profile permissions checked in the service). */
export function createAdminUsersRouter({ prisma, users, idempotency, authenticate, requireAdmin }) {
  const router = Router();
  router.get('/users', authenticate, requireAdmin, validate({ query: listUsersQuery }), async (req, res) => {
    const q = req.validated.query;
    const { items, total } = await users.listUsers(prisma, req.auth.permissions, q);
    return ApiResponse.ok(res, items, { meta: buildPageMeta(q, total) });
  });
  router.get('/users/:id', authenticate, requireAdmin, validate({ params: userIdParams }), async (req, res) =>
    ApiResponse.ok(res, await users.getUserForAdmin(prisma, req.auth.permissions, req.validated.params.id)));
  router.patch('/users/:id/status', authenticate, requireAdmin, validate({ params: userIdParams, body: changeStatusBody }), idempotent({
    service: idempotency,
    operation: 'identity.user.status',
    handler: async (req, { tx }) => {
      const data = await users.changeStatus(tx, { userId: req.auth.userId, permissions: req.auth.permissions }, req.validated.params.id, req.validated.body, auditContext(req));
      return { status: 200, message: data.changed ? 'Status changed' : 'Status unchanged', data };
    },
  }));
  return router;
}
