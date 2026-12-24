import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.middleware.js';
import { requirePermission } from '../../middlewares/permissions.middleware.js';
import { idempotent } from '../../middlewares/idempotency.middleware.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { auditContext } from '../audit/index.js';

export const roleParams = z.object({ userId: z.uuid(), roleCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,49}$/) });

/** Admin RBAC endpoints. Mutations are idempotent (Idempotency-Key) and audited in the same transaction. */
export function createAccessControlRouter({ prisma, accessControl, idempotency, authenticate, requireAdmin }) {
  const router = Router();
  const guard = [authenticate, requireAdmin];

  router.get('/roles', ...guard, requirePermission('admins.view'), async (_req, res) => ApiResponse.ok(res, await accessControl.listRoles(prisma)));
  router.get('/permissions', ...guard, requirePermission('admins.view'), async (_req, res) => ApiResponse.ok(res, await accessControl.listPermissions(prisma)));

  const actorOf = (req) => ({ userId: req.auth.userId, permissions: req.auth.permissions });

  router.put('/users/:userId/roles/:roleCode', ...guard, requirePermission('admins.manage'), validate({ params: roleParams }), idempotent({
    service: idempotency,
    operation: 'access.role.assign',
    handler: async (req, { tx }) => {
      const { userId, roleCode } = req.validated.params;
      const data = await accessControl.assignRole(tx, actorOf(req), userId, roleCode, auditContext(req));
      return { status: 200, message: data.changed ? 'Role assigned' : 'Role already assigned', data };
    },
  }));

  router.delete('/users/:userId/roles/:roleCode', ...guard, requirePermission('admins.manage'), validate({ params: roleParams }), idempotent({
    service: idempotency,
    operation: 'access.role.revoke',
    handler: async (req, { tx }) => {
      const { userId, roleCode } = req.validated.params;
      const data = await accessControl.revokeRole(tx, actorOf(req), userId, roleCode, auditContext(req));
      return { status: 200, message: data.changed ? 'Role revoked' : 'Role was not assigned', data };
    },
  }));

  return router;
}
