import { Router } from 'express';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireApp } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permissions.middleware.js';
import { idempotent } from '../../middlewares/idempotency.middleware.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { buildPageMeta } from '../../utils/pagination.js';
import { auditContext } from '../audit/index.js';
import {
  createTripBody, updateTripBody, assessBody, applyAssessmentBody, reviseOfferBody, tripParams, serviceParams, myTripsQuery, adminTripsQuery,
} from './trips.validation.js';

/** /api/v1/captain/trips* (captain app). Ownership = authenticated captain; other captains' trips answer 404. */
export function createCaptainTripsRouter({ prisma, trips, idempotency, authenticate }) {
  const router = Router();
  const guard = [authenticate, requireApp('captain')];
  const mutation = (operation, status, message, fn) => idempotent({
    service: idempotency, operation,
    handler: async (req, { tx }) => ({ status, message, data: await fn(tx, req) }),
  });

  router.get('/trips', ...guard, validate({ query: myTripsQuery }), async (req, res) => {
    const { page, pageSize, ...filters } = req.validated.query;
    const { items, total } = await trips.listMine(prisma, req.auth.userId, filters, { page, pageSize });
    return ApiResponse.ok(res, items, { meta: buildPageMeta({ page, pageSize }, total) });
  });
  router.get('/trips/:id', ...guard, validate({ params: tripParams }), async (req, res) => ApiResponse.ok(res, await trips.getMine(prisma, req.auth.userId, req.validated.params.id)));
  router.post('/trips', ...guard, validate({ body: createTripBody }), mutation('trip.create_draft', 201, 'Draft trip created',
    (tx, req) => trips.createDraft(tx, req.auth.userId, req.validated.body, auditContext(req))));
  router.patch('/trips/:id', ...guard, validate({ params: tripParams, body: updateTripBody }), mutation('trip.update_draft', 200, 'Draft trip updated',
    (tx, req) => trips.updateDraft(tx, req.auth.userId, req.validated.params.id, req.validated.body, auditContext(req))));
  router.post('/trips/:id/assessments', ...guard, validate({ params: tripParams, body: assessBody }), mutation('trip.assess', 201, 'Assessment recorded',
    (tx, req) => trips.assess(tx, req.auth.userId, req.validated.params.id, req.validated.body, auditContext(req))));
  router.post('/trips/:id/publish', ...guard, validate({ params: tripParams, body: applyAssessmentBody }), mutation('trip.publish', 200, 'Trip published',
    (tx, req) => trips.publish(tx, req.auth.userId, req.validated.params.id, req.validated.body, auditContext(req))));
  router.post('/trips/:id/reschedule', ...guard, validate({ params: tripParams, body: applyAssessmentBody }), mutation('trip.reschedule', 200, 'Trip rescheduled',
    (tx, req) => trips.reschedule(tx, req.auth.userId, req.validated.params.id, req.validated.body, auditContext(req))));
  router.post('/trips/:id/services/:serviceCode/revisions', ...guard, validate({ params: serviceParams, body: reviseOfferBody }), mutation('trip.revise_offer', 201, 'Offer revised',
    (tx, req) => trips.reviseOffer(tx, req.auth.userId, req.validated.params.id, req.validated.params.serviceCode, req.validated.body, auditContext(req))));
  return router;
}

/**
 * /api/v1/admin/trips*: read-only inspection (trips.view). Commission assessments and acknowledgements need the
 * separate trips.assessments.view permission. No admin publication, cancellation or eligibility bypass exists.
 */
export function createAdminTripsRouter({ prisma, trips, authenticate, requireAdmin }) {
  const router = Router();
  const guard = [authenticate, requireAdmin];
  router.get('/trips', ...guard, requirePermission('trips.view'), validate({ query: adminTripsQuery }), async (req, res) => {
    const { page, pageSize, ...filters } = req.validated.query;
    const { items, total } = await trips.adminList(prisma, filters, { page, pageSize });
    return ApiResponse.ok(res, items, { meta: buildPageMeta({ page, pageSize }, total) });
  });
  router.get('/trips/:id', ...guard, requirePermission('trips.view'), validate({ params: tripParams }), async (req, res) =>
    ApiResponse.ok(res, await trips.adminGet(prisma, req.validated.params.id, { withAssessments: req.auth.permissions.includes('trips.assessments.view') })));
  router.get('/trips/:id/assessments', ...guard, requirePermission('trips.assessments.view'), validate({ params: tripParams }), async (req, res) =>
    ApiResponse.ok(res, await trips.adminAssessments(prisma, req.validated.params.id)));
  return router;
}
