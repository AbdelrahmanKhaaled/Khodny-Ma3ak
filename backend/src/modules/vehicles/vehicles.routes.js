import { Router } from 'express';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireApp } from '../../middlewares/auth.middleware.js';
import { idempotent } from '../../middlewares/idempotency.middleware.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { auditContext } from '../audit/index.js';
import { createVehicleBody, updateVehicleBody, archiveVehicleBody, vehicleIdParams } from './vehicles.validation.js';

/** /api/v1/captain/vehicles (captain app). Ownership = authenticated captain. Mutations idempotent + audited. */
export function createCaptainVehiclesRouter({ prisma, vehicles, idempotency, authenticate }) {
  const router = Router();
  const guard = [authenticate, requireApp('captain')];
  router.get('/vehicles', ...guard, async (req, res) => ApiResponse.ok(res, await vehicles.listMine(prisma, req.auth.userId)));
  router.get('/vehicles/:id', ...guard, validate({ params: vehicleIdParams }), async (req, res) => ApiResponse.ok(res, await vehicles.getMine(prisma, req.auth.userId, req.validated.params.id)));
  router.post('/vehicles', ...guard, validate({ body: createVehicleBody }), idempotent({
    service: idempotency, operation: 'vehicle.create',
    handler: async (req, { tx }) => ({ status: 201, message: 'Vehicle registered', data: await vehicles.create(tx, req.auth.userId, req.validated.body, auditContext(req)) }),
  }));
  router.patch('/vehicles/:id', ...guard, validate({ params: vehicleIdParams, body: updateVehicleBody }), idempotent({
    service: idempotency, operation: 'vehicle.update',
    handler: async (req, { tx }) => ({ status: 200, message: 'Vehicle updated', data: await vehicles.update(tx, req.auth.userId, req.validated.params.id, req.validated.body, auditContext(req)) }),
  }));
  router.post('/vehicles/:id/archive', ...guard, validate({ params: vehicleIdParams, body: archiveVehicleBody }), idempotent({
    service: idempotency, operation: 'vehicle.archive',
    handler: async (req, { tx }) => ({ status: 200, message: 'Vehicle archived', data: await vehicles.archive(tx, req.auth.userId, req.validated.params.id, req.validated.body, auditContext(req)) }),
  }));
  return router;
}
