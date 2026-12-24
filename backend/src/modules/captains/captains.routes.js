import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireApp } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permissions.middleware.js';
import { idempotent } from '../../middlewares/idempotency.middleware.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { auditContext } from '../audit/index.js';

const code = z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/);
const codesBody = z.object({ codes: z.array(code).max(20) }).strict();
const eligibilityQuery = z.object({ service: code.optional(), transportMethod: code.optional(), vehicleId: z.uuid().optional() }).strict();
const compatParams = z.object({ transportMethodCode: code, serviceCode: code });
const compatBody = z.object({ isActive: z.boolean() }).strict();
const userParams = z.object({ userId: z.uuid() });

/** /api/v1/captain/*: onboarding (selections, progress) and self-eligibility. Captain identity from the session. */
export function createCaptainRouter({ prisma, captains, eligibility, idempotency, authenticate }) {
  const router = Router();
  const guard = [authenticate, requireApp('captain')];
  router.get('/onboarding', ...guard, async (req, res) => ApiResponse.ok(res, await captains.onboarding(prisma, req.auth.userId)));
  router.get('/selections', ...guard, async (req, res) => {
    const c = await captains.requireCaptain(prisma, req.auth.userId);
    return ApiResponse.ok(res, await captains.selections(prisma, c.id));
  });
  router.put('/services', ...guard, validate({ body: codesBody }), idempotent({
    service: idempotency, operation: 'captain.services.set',
    handler: async (req, { tx }) => ({ status: 200, message: 'Services saved', data: await captains.setServices(tx, req.auth.userId, req.validated.body.codes, auditContext(req)) }),
  }));
  router.put('/transport-methods', ...guard, validate({ body: codesBody }), idempotent({
    service: idempotency, operation: 'captain.transport_methods.set',
    handler: async (req, { tx }) => ({ status: 200, message: 'Transport methods saved', data: await captains.setTransportMethods(tx, req.auth.userId, req.validated.body.codes, auditContext(req)) }),
  }));
  router.get('/eligibility', ...guard, validate({ query: eligibilityQuery }), async (req, res) => {
    const q = req.validated.query;
    return ApiResponse.ok(res, await eligibility.evaluate(prisma, req.auth.userId, { serviceCode: q.service, transportMethodCode: q.transportMethod, vehicleId: q.vehicleId }));
  });
  return router;
}

/** Admin: captain eligibility (verification.view) and the transport/service compatibility matrix (DEC-20). */
export function createAdminCaptainsRouter({ prisma, captains, eligibility, idempotency, authenticate, requireAdmin }) {
  const router = Router();
  const guard = [authenticate, requireAdmin];
  router.get('/captains/:userId/eligibility', ...guard, requirePermission('verification.view'), validate({ params: userParams, query: eligibilityQuery }), async (req, res) => {
    const q = req.validated.query;
    return ApiResponse.ok(res, await eligibility.evaluate(prisma, req.validated.params.userId, { serviceCode: q.service, transportMethodCode: q.transportMethod, vehicleId: q.vehicleId }));
  });
  router.get('/compatibility', ...guard, requirePermission('masterdata.view'), async (_req, res) => ApiResponse.ok(res, await captains.listCompatibility(prisma)));
  router.put('/compatibility/:transportMethodCode/:serviceCode', ...guard, requirePermission('masterdata.manage'), validate({ params: compatParams, body: compatBody }), idempotent({
    service: idempotency, operation: 'masterdata.compatibility.set',
    handler: async (req, { tx }) => ({ status: 200, message: 'Compatibility saved', data: await captains.setCompatibility(tx, req.validated.params.transportMethodCode, req.validated.params.serviceCode, req.validated.body.isActive, auditContext(req)) }),
  }));
  return router;
}
