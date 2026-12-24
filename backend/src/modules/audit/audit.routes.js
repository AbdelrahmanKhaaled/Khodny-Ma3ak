import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.middleware.js';
import { requirePermission } from '../../middlewares/permissions.middleware.js';
import { paginationSchema, buildPageMeta } from '../../utils/pagination.js';
import { ApiResponse } from '../../utils/ApiResponse.js';

export const auditQuerySchema = paginationSchema.extend({
  actorId: z.string().max(64).optional(),
  action: z.string().max(120).optional(),
  resourceType: z.string().max(80).optional(),
  resourceId: z.string().max(64).optional(),
  outcome: z.enum(['SUCCESS', 'FAILURE', 'DENIED']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

/** GET /api/v1/admin/audit-logs (admin app, audit.view). Read-only: no mutation endpoints exist for audit. */
export function createAuditRouter({ prisma, audit, authenticate, requireAdmin }) {
  const router = Router();
  router.get('/audit-logs', authenticate, requireAdmin, requirePermission('audit.view'), validate({ query: auditQuerySchema }), async (req, res) => {
    const { page, pageSize, ...filters } = req.validated.query;
    const { items, total } = await audit.list(prisma, filters, { page, pageSize });
    return ApiResponse.ok(res, items, { meta: buildPageMeta({ page, pageSize }, total) });
  });
  return router;
}
