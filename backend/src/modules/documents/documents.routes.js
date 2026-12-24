import { Router } from 'express';
import express from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.middleware.js';
import { requireApp } from '../../middlewares/auth.middleware.js';
import { requirePermission } from '../../middlewares/permissions.middleware.js';
import { idempotent } from '../../middlewares/idempotency.middleware.js';
import { createRateLimiter } from '../../middlewares/rate-limit.middleware.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { auditContext } from '../audit/index.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'invalid date');
export const uploadQuery = z.object({
  subject: z.enum(['CAPTAIN', 'VEHICLE']),
  documentTypeCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/),
  slot: z.string().regex(/^[A-Z][A-Z0-9_]{1,29}$/),
  vehicleId: z.uuid().optional(),
  expiresOn: isoDate.optional(),
}).strict();
const docParams = z.object({ id: z.uuid() });
const versionParams = z.object({ id: z.uuid(), versionId: z.uuid() });
const reviewerVersionParams = z.object({ versionId: z.uuid() });
const typeBody = z.object({
  code: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/),
  nameAr: z.string().trim().min(1).max(100).regex(/^[^\p{C}<>]+$/u),
  nameEn: z.string().trim().min(1).max(100).regex(/^[^\p{C}<>]+$/u),
  subject: z.enum(['CAPTAIN', 'VEHICLE']),
  slots: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{1,29}$/)).min(1).max(10).refine((s) => new Set(s).size === s.length, 'duplicate slots'),
  isActive: z.boolean().optional(),
}).strict();
const typeUpdateBody = typeBody.pick({ nameAr: true, nameEn: true, isActive: true }).partial().strict().refine((v) => Object.keys(v).length > 0, 'nothing to update');

/** Binary download with headers that prevent caching, sniffing and inline execution. */
export function sendDocument(res, { buffer, mimeType, fileName }) {
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  return res.status(200).end(buffer);
}

/** /api/v1/captain/... document endpoints (captain app, own documents only). */
export function createCaptainDocumentsRouter({ env, logger, prisma, documents, idempotency, authenticate, rateLimitStore }) {
  const router = Router();
  const guard = [authenticate, requireApp('captain')];
  const uploadLimiter = createRateLimiter({ store: rateLimitStore, env, logger, name: 'document-upload', limit: env.DOCUMENT_UPLOAD_RATE_MAX, windowMs: env.DOCUMENT_UPLOAD_RATE_WINDOW_MS, failMode: 'closed', keyGenerator: (req) => req.auth.userId });

  router.get('/document-types', ...guard, async (_req, res) => ApiResponse.ok(res, (await documents.listTypes(prisma)).map((t) => ({ code: t.code, nameAr: t.nameAr, nameEn: t.nameEn, subject: t.subject, slots: t.slots }))));
  router.get('/documents', ...guard, async (req, res) => ApiResponse.ok(res, await documents.listMine(prisma, req.auth.userId)));
  router.get('/documents/:id', ...guard, validate({ params: docParams }), async (req, res) => ApiResponse.ok(res, await documents.getMine(prisma, req.auth.userId, req.validated.params.id)));
  router.get('/documents/:id/versions/:versionId/content', ...guard, validate({ params: versionParams }), async (req, res) =>
    sendDocument(res, await documents.readMine(prisma, req.auth.userId, req.validated.params.id, req.validated.params.versionId, auditContext(req))));

  // Raw binary body (no multipart parser): Content-Type = file type, metadata in the query string,
  // optional display name in X-File-Name. Size limit enforced while reading (413 before buffering more).
  router.post('/documents', ...guard, uploadLimiter, express.raw({ type: () => true, limit: env.DOCUMENT_MAX_BYTES }), validate({ query: uploadQuery }), idempotent({
    service: idempotency,
    operation: 'document.upload',
    fingerprintBody: (req) => ({ sha256: Buffer.isBuffer(req.body) ? createHash('sha256').update(req.body).digest('hex') : null, contentType: req.get('content-type') }),
    handler: async (req, { tx }) => ({
      status: 201,
      message: 'Document uploaded',
      data: await documents.upload(tx, req.auth.userId, req.validated.query, { buffer: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), contentType: req.get('content-type'), fileName: req.get('x-file-name') }, auditContext(req)),
    }),
  }));
  return router;
}

/** Admin: reviewer download (narrow permission) and document-type configuration. */
export function createAdminDocumentsRouter({ prisma, documents, idempotency, authenticate, requireAdmin }) {
  const router = Router();
  const guard = [authenticate, requireAdmin];
  router.get('/verification/document-versions/:versionId/content', ...guard, requirePermission('verification.documents.view'), validate({ params: reviewerVersionParams }), async (req, res) =>
    sendDocument(res, await documents.readForReviewer(prisma, req.validated.params.versionId, auditContext(req))));

  router.get('/verification/document-types', ...guard, requirePermission('verification.view'), async (_req, res) => ApiResponse.ok(res, await documents.listTypes(prisma, { includeInactive: true })));
  router.post('/verification/document-types', ...guard, requirePermission('verification.configure'), validate({ body: typeBody }), idempotent({
    service: idempotency, operation: 'document.type.create',
    handler: async (req, { tx }) => ({ status: 201, message: 'Document type created', data: await documents.createType(tx, req.validated.body, auditContext(req)) }),
  }));
  router.patch('/verification/document-types/:id', ...guard, requirePermission('verification.configure'), validate({ params: docParams, body: typeUpdateBody }), idempotent({
    service: idempotency, operation: 'document.type.update',
    handler: async (req, { tx }) => ({ status: 200, message: 'Document type updated', data: await documents.updateType(tx, req.validated.params.id, req.validated.body, auditContext(req)) }),
  }));
  return router;
}
