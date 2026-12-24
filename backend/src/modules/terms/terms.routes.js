import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireApp } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permissions.middleware.js';
import { idempotent } from '../../middlewares/idempotency.middleware.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { auditContext } from '../audit/index.js';

const kind = z.enum(['CUSTOMER', 'CAPTAIN', 'COMMISSION']);
const idParams = z.object({ id: z.uuid() });
const createBody = z.object({
  kind,
  /** Reference to the externally managed legal text (DEC-B10). Never the text itself. */
  contentRef: z.string().trim().min(3).max(255).regex(/^[^\p{Cc}<>]+$/u),
  contentSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  effectiveFrom: z.iso.datetime({ offset: true }).optional(),
}).strict();

/** /api/v1/terms*: customer and captain apps read the active version of their kinds and accept explicitly. */
export function createTermsRouter({ prisma, terms, idempotency, authenticate }) {
  const router = Router();
  const guard = [authenticate, requireApp('customer', 'captain')];
  router.get('/current', ...guard, validate({ query: z.object({ kind }) }), async (req, res) => ApiResponse.ok(res, await terms.current(prisma, req.auth.app, req.validated.query.kind)));
  router.get('/acceptances', ...guard, async (req, res) => ApiResponse.ok(res, await terms.myAcceptances(prisma, req.auth.userId)));
  router.post('/:id/accept', ...guard, validate({ params: idParams, body: z.object({}).strict() }), idempotent({
    service: idempotency, operation: 'terms.accept',
    handler: async (req, { tx }) => {
      const data = await terms.accept(tx, { userId: req.auth.userId, app: req.auth.app }, req.validated.params.id, auditContext(req));
      return { status: data.created ? 201 : 200, message: data.created ? 'Terms accepted' : 'Already accepted', data };
    },
  }));
  return router;
}

/** /api/v1/admin/terms*: versioned metadata only (terms.manage). No legal content is stored or seeded. */
export function createAdminTermsRouter({ prisma, terms, idempotency, authenticate, requireAdmin }) {
  const router = Router();
  const guard = [authenticate, requireAdmin, requirePermission('terms.manage')];
  const actor = (req) => ({ userId: req.auth.userId });
  router.get('/terms', ...guard, validate({ query: z.object({ kind: kind.optional() }) }), async (req, res) => ApiResponse.ok(res, (await terms.list(prisma, req.validated.query.kind)).map(terms.view)));
  router.post('/terms', ...guard, validate({ body: createBody }), idempotent({
    service: idempotency, operation: 'terms.create',
    handler: async (req, { tx }) => ({ status: 201, message: 'Terms version created (DRAFT)', data: await terms.create(tx, actor(req), req.validated.body, auditContext(req)) }),
  }));
  router.post('/terms/:id/activate', ...guard, validate({ params: idParams, body: z.object({}).strict() }), idempotent({
    service: idempotency, operation: 'terms.activate',
    handler: async (req, { tx }) => ({ status: 200, message: 'Terms version activated', data: await terms.activate(tx, actor(req), req.validated.params.id, auditContext(req)) }),
  }));
  return router;
}
