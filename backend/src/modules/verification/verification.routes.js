import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireApp } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permissions.middleware.js';
import { idempotent } from '../../middlewares/idempotency.middleware.js';
import { ApiError } from '../../utils/ApiError.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { paginationSchema, buildPageMeta } from '../../utils/pagination.js';
import { auditContext } from '../audit/index.js';

const code = z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/);
const text = (max) => z.string().trim().min(3).max(max).regex(/^[^\p{Cc}<>]+$/u);
const submitBody = z.object({ subject: z.enum(['CAPTAIN', 'VEHICLE']), vehicleId: z.uuid().optional() }).strict();
const requestParams = z.object({ id: z.uuid() });
const itemParams = z.object({ id: z.uuid(), versionId: z.uuid() });
const expected = z.object({ expectedVersion: z.number().int().min(1) }).strict();
const itemBody = z.object({ decision: z.enum(['ACCEPTED', 'NEEDS_CORRECTION']), note: text(500).optional(), expectedVersion: z.number().int().min(1) }).strict();
const completionBody = z.object({ expectedVersion: z.number().int().min(1), message: text(1000) }).strict();
const noteBody = z.object({ visibility: z.enum(['INTERNAL', 'CAPTAIN']), body: text(1000) }).strict();
const queueQuery = paginationSchema.extend({ status: z.enum(['SUBMITTED', 'IN_REVIEW', 'NEEDS_COMPLETION', 'APPROVED']).optional(), subject: z.enum(['CAPTAIN', 'VEHICLE']).optional(), captainId: z.uuid().optional() });
const policyBody = z.object({
  subject: z.enum(['CAPTAIN', 'VEHICLE']),
  notes: z.string().trim().max(500).optional(),
  requirements: z.array(z.object({
    documentTypeCode: code,
    groupCode: code,
    isRequired: z.boolean(),
    requiresExpiry: z.boolean().optional(),
    requiredSlots: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{1,29}$/)).min(1).max(10).optional(),
    serviceCode: code.optional(),
    transportMethodCode: code.optional(),
    vehicleTypeCode: code.optional(),
  }).strict()).max(50),
}).strict();
const userParams = z.object({ userId: z.uuid() });

const actorOf = (req) => ({ userId: req.auth.userId, permissions: req.auth.permissions });

/** /api/v1/captain/verification* (captain app). */
export function createCaptainVerificationRouter({ prisma, verification, idempotency, authenticate }) {
  const router = Router();
  const guard = [authenticate, requireApp('captain')];
  router.get('/verification', ...guard, async (req, res) => ApiResponse.ok(res, await verification.statusForCaptain(prisma, req.auth.userId)));
  router.post('/verification/submit', ...guard, validate({ body: submitBody }), idempotent({
    service: idempotency, operation: 'verification.submit',
    handler: async (req, { tx }) => ({ status: 201, message: 'Submitted for review', data: await verification.submit(tx, req.auth.userId, req.validated.body, auditContext(req)) }),
  }));
  return router;
}

/** /api/v1/admin/verification/*: review queue and decisions (verification.view / verification.review). */
export function createAdminVerificationRouter({ prisma, verification, masterData, documents, idempotency, authenticate, requireAdmin }) {
  const router = Router();
  const guard = [authenticate, requireAdmin];
  const view = requirePermission('verification.view');
  const review = requirePermission('verification.review');
  const configure = requirePermission('verification.configure');

  router.get('/verification/requests', ...guard, view, validate({ query: queueQuery }), async (req, res) => {
    const { page, pageSize, ...filters } = req.validated.query;
    const { items, total } = await verification.queue(prisma, filters, { page, pageSize });
    return ApiResponse.ok(res, items, { meta: buildPageMeta({ page, pageSize }, total) });
  });
  router.get('/verification/requests/:id', ...guard, view, validate({ params: requestParams }), async (req, res) => ApiResponse.ok(res, await verification.details(prisma, req.validated.params.id)));

  const decision = (operation, fn, schema, params = requestParams) => [
    ...guard, review, validate({ params, body: schema }),
    idempotent({ service: idempotency, operation, handler: async (req, { tx }) => ({ status: 200, message: 'OK', data: await fn(tx, req) }) }),
  ];
  router.post('/verification/requests/:id/start-review', ...decision('verification.start_review', (tx, req) => verification.startReview(tx, actorOf(req), req.validated.params.id, req.validated.body, auditContext(req)), expected));
  router.put('/verification/requests/:id/items/:versionId', ...decision('verification.review_item', (tx, req) => verification.reviewItem(tx, actorOf(req), req.validated.params.id, req.validated.params.versionId, req.validated.body, auditContext(req)), itemBody, itemParams));
  router.post('/verification/requests/:id/notes', ...decision('verification.add_note', (tx, req) => verification.addNote(tx, actorOf(req), req.validated.params.id, req.validated.body, auditContext(req)), noteBody));
  router.post('/verification/requests/:id/request-completion', ...decision('verification.request_completion', (tx, req) => verification.requestCompletion(tx, actorOf(req), req.validated.params.id, req.validated.body, auditContext(req)), completionBody));
  router.post('/verification/requests/:id/approve', ...decision('verification.approve', (tx, req) => verification.approve(tx, actorOf(req), req.validated.params.id, req.validated.body, auditContext(req)), expected));

  router.get('/captains/:userId', ...guard, view, validate({ params: userParams }), async (req, res) => ApiResponse.ok(res, await verification.captainForAdmin(prisma, req.validated.params.userId)));

  // ---- requirement policies (verification.configure; SUPER_ADMIN only by default) ----
  router.get('/verification/policies', ...guard, view, async (_req, res) => ApiResponse.ok(res, await verification.listPolicies(prisma)));
  router.post('/verification/policies', ...guard, configure, validate({ body: policyBody }), idempotent({
    service: idempotency, operation: 'verification.policy.create',
    handler: async (req, { tx }) => {
      const body = req.validated.body;
      const types = new Map((await documents.listTypes(tx, { includeInactive: true })).filter((t) => t.isActive).map((t) => [t.code, t]));
      const resolver = async (resource, codes) => {
        const rows = codes.length ? await masterData.findByCodes(tx, resource, codes) : [];
        const map = new Map(rows.filter((r) => r.isActive).map((r) => [r.code, r.id]));
        const missing = codes.filter((c) => !map.has(c));
        if (missing.length) throw ApiError.validation(missing.map((c) => ({ path: resource, message: `unknown or inactive code ${c}` })));
        return (c) => map.get(c);
      };
      const uniq = (k) => [...new Set(body.requirements.map((r) => r[k]).filter(Boolean))];
      const lookups = {
        documentTypes: types,
        service: await resolver('services', uniq('serviceCode')),
        transportMethod: await resolver('transport-methods', uniq('transportMethodCode')),
        vehicleType: await resolver('vehicle-types', uniq('vehicleTypeCode')),
      };
      return { status: 201, message: 'Draft policy created', data: await verification.createPolicy(tx, actorOf(req), body, auditContext(req), lookups) };
    },
  }));
  router.post('/verification/policies/:id/activate', ...guard, configure, validate({ params: requestParams }), idempotent({
    service: idempotency, operation: 'verification.policy.activate',
    handler: async (req, { tx }) => ({ status: 200, message: 'Policy activated', data: await verification.activatePolicy(tx, actorOf(req), req.validated.params.id, auditContext(req)) }),
  }));
  return router;
}
