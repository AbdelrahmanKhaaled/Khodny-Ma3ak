import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.middleware.js';
import { requirePermission } from '../../middlewares/permissions.middleware.js';
import { idempotent } from '../../middlewares/idempotency.middleware.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { paginationSchema, buildPageMeta } from '../../utils/pagination.js';
import { auditContext } from '../audit/index.js';
import { RESOURCE_NAMES } from './master-data.resources.js';

const resourceParam = z.object({ resource: z.enum(RESOURCE_NAMES) });
const itemParams = resourceParam.extend({ id: z.uuid() });
const listQuery = paginationSchema.extend({ pageSize: z.coerce.number().int().min(1).max(100).default(100) }).passthrough();
const adminListQuery = listQuery.extend({ isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() });

const filtersOf = (q) => {
  const { page: _p, pageSize: _s, isActive: _a, ...rest } = q;
  return rest;
};

/** GET /api/v1/master-data/:resource (public, active items only). */
export function createPublicMasterDataRouter({ prisma, masterData }) {
  const router = Router();
  router.get('/:resource', validate({ params: resourceParam, query: listQuery }), async (req, res) => {
    const q = req.validated.query;
    const { items, total } = await masterData.listPublic(prisma, req.validated.params.resource, filtersOf(q), q);
    return ApiResponse.ok(res, items, { meta: buildPageMeta(q, total) });
  });
  return router;
}

/** /api/v1/admin/master-data (admin app). Reads: masterdata.view. Writes: masterdata.manage, idempotent, audited. */
export function createAdminMasterDataRouter({ prisma, masterData, idempotency, authenticate, requireAdmin }) {
  const router = Router();
  const guard = [authenticate, requireAdmin];

  router.get('/master-data/:resource', ...guard, requirePermission('masterdata.view'), validate({ params: resourceParam, query: adminListQuery }), async (req, res) => {
    const q = req.validated.query;
    const { items, total } = await masterData.listAdmin(prisma, req.validated.params.resource, { ...filtersOf(q), isActive: q.isActive }, q);
    return ApiResponse.ok(res, items, { meta: buildPageMeta(q, total) });
  });
  router.get('/master-data/:resource/:id', ...guard, requirePermission('masterdata.view'), validate({ params: itemParams }), async (req, res) =>
    ApiResponse.ok(res, await masterData.get(prisma, req.validated.params.resource, req.validated.params.id)));

  router.post('/master-data/:resource', ...guard, requirePermission('masterdata.manage'), validate({ params: resourceParam }), idempotent({
    service: idempotency,
    operation: 'masterdata.create',
    handler: async (req, { tx }) => ({ status: 201, message: 'Created', data: await masterData.create(tx, req.validated.params.resource, req.body, auditContext(req)) }),
  }));
  router.patch('/master-data/:resource/:id', ...guard, requirePermission('masterdata.manage'), validate({ params: itemParams }), idempotent({
    service: idempotency,
    operation: 'masterdata.update',
    handler: async (req, { tx }) => ({ status: 200, message: 'Updated', data: await masterData.update(tx, req.validated.params.resource, req.validated.params.id, req.body, auditContext(req)) }),
  }));
  // No DELETE: deactivate with PATCH { isActive: false } (safe deletion; references stay valid).
  return router;
}
