import { z } from 'zod';
import { ApiError } from '../../utils/ApiError.js';

export const TERMS_EVENTS = Object.freeze({ activated: 'terms.activated', accepted: 'terms.accepted' });

export function registerTermsEvents(registry) {
  const kind = z.enum(['CUSTOMER', 'CAPTAIN', 'COMMISSION']);
  registry.define({ type: TERMS_EVENTS.activated, version: 1, payload: z.object({ termsDocumentId: z.string().max(64), kind, version: z.number().int() }).strict() });
  registry.define({ type: TERMS_EVENTS.accepted, version: 1, payload: z.object({ termsDocumentId: z.string().max(64), kind, version: z.number().int(), userId: z.string().max(64) }).strict() });
}

/** Which terms kinds a mobile app may show and accept. Admin sessions never accept terms. */
export const KINDS_BY_APP = Object.freeze({ customer: ['CUSTOMER'], captain: ['CAPTAIN', 'COMMISSION'] });
const APP_TYPE = { customer: 'CUSTOMER', captain: 'CAPTAIN' };

const view = (d) => d && ({
  id: d.id, kind: d.kind, version: d.version, status: d.status, contentRef: d.contentRef, contentSha256: d.contentSha256,
  effectiveFrom: d.effectiveFrom, createdAt: d.createdAt, activatedAt: d.activatedAt,
});

/**
 * Terms foundation (R-60). Versioned METADATA only: legal content is pending (DEC-B10), so nothing is seeded and
 * the platform never fabricates an acceptance. A version is created as DRAFT, activated once (the previous ACTIVE
 * version of the kind is RETIRED in the same transaction), and never edited. Acceptances are immutable rows,
 * one per (user, version), written only by the user's own explicit request from the matching app.
 * The ONLY code touching terms_documents and user_terms_acceptances.
 */
export function createTermsService({ audit, bus }) {
  return {
    view,
    activeDocument: (db, kind) => db.termsDocument.findUnique({ where: { activeKey: kind } }),
    list: (db, kind) => db.termsDocument.findMany({ where: kind ? { kind } : {}, orderBy: [{ kind: 'asc' }, { version: 'desc' }] }),

    async create(tx, actor, { kind, contentRef, contentSha256, effectiveFrom }, ctx) {
      await tx.$queryRaw`SELECT id FROM terms_documents WHERE kind = ${kind} FOR UPDATE`;
      const last = await tx.termsDocument.findFirst({ where: { kind }, orderBy: { version: 'desc' }, select: { version: true } });
      let doc;
      try {
        doc = await tx.termsDocument.create({ data: { kind, version: (last?.version ?? 0) + 1, contentRef, contentSha256: contentSha256 ?? null, effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : null, createdById: actor.userId } });
      } catch (err) {
        if (err?.code === 'P2002') throw new ApiError(409, 'A terms version was created concurrently; retry', { code: 'CONCURRENT_MODIFICATION' });
        throw err;
      }
      await audit.record(tx, { action: 'terms.created', resourceType: 'terms_document', resourceId: doc.id, metadata: { kind, version: doc.version } }, ctx);
      return view(doc);
    },

    async activate(tx, actor, id, ctx) {
      const plain = await tx.termsDocument.findUnique({ where: { id } });
      if (!plain) throw ApiError.notFound('Terms document not found');
      await tx.$queryRaw`SELECT id FROM terms_documents WHERE kind = ${plain.kind} FOR UPDATE`;
      const doc = await tx.termsDocument.findUnique({ where: { id } });
      if (doc.status !== 'DRAFT') throw new ApiError(409, `Terms version is ${doc.status}`, { code: 'TERMS_NOT_DRAFT' });
      await tx.termsDocument.updateMany({ where: { activeKey: doc.kind }, data: { status: 'RETIRED', activeKey: null } });
      const active = await tx.termsDocument.update({ where: { id }, data: { status: 'ACTIVE', activeKey: doc.kind, activatedAt: new Date() } });
      await audit.record(tx, { action: 'terms.activated', resourceType: 'terms_document', resourceId: id, metadata: { kind: doc.kind, version: doc.version } }, ctx);
      await bus.publish(tx, { type: TERMS_EVENTS.activated, aggregate: { type: 'terms_document', id }, correlationId: ctx.correlationId, payload: { termsDocumentId: id, kind: doc.kind, version: doc.version } });
      return view(active);
    },

    async current(db, app, kind) {
      if (!KINDS_BY_APP[app]?.includes(kind)) throw new ApiError(403, 'These terms are not available for this app', { code: 'TERMS_KIND_NOT_ALLOWED' });
      const doc = await db.termsDocument.findUnique({ where: { activeKey: kind } });
      if (!doc) throw new ApiError(404, 'No active terms of this kind yet (content pending)', { code: 'TERMS_NOT_AVAILABLE' });
      return view(doc);
    },

    /** Explicit acceptance by the authenticated user (immutable; a repeat returns the existing record). */
    async accept(tx, { userId, app }, termsDocumentId, ctx) {
      const doc = await tx.termsDocument.findUnique({ where: { id: termsDocumentId } });
      if (!doc) throw ApiError.notFound('Terms document not found');
      if (!KINDS_BY_APP[app]?.includes(doc.kind)) throw new ApiError(403, 'These terms are not available for this app', { code: 'TERMS_KIND_NOT_ALLOWED' });
      if (doc.status !== 'ACTIVE') throw new ApiError(409, 'Only the active terms version can be accepted', { code: 'TERMS_NOT_ACTIVE' });
      const existing = await tx.userTermsAcceptance.findUnique({ where: { userId_termsDocumentId: { userId, termsDocumentId } } });
      if (existing) return { id: existing.id, termsDocumentId, kind: doc.kind, version: doc.version, acceptedAt: existing.acceptedAt, created: false };
      let row;
      try {
        row = await tx.userTermsAcceptance.create({ data: { userId, termsDocumentId, appType: APP_TYPE[app] } });
      } catch (err) {
        if (err?.code === 'P2002') throw new ApiError(409, 'This terms version was accepted concurrently', { code: 'CONCURRENT_MODIFICATION' });
        throw err;
      }
      await audit.record(tx, { action: 'terms.accepted', resourceType: 'terms_document', resourceId: termsDocumentId, metadata: { kind: doc.kind, version: doc.version, app } }, ctx);
      await bus.publish(tx, { type: TERMS_EVENTS.accepted, aggregate: { type: 'terms_document', id: termsDocumentId }, correlationId: ctx.correlationId, payload: { termsDocumentId, kind: doc.kind, version: doc.version, userId } });
      return { id: row.id, termsDocumentId, kind: doc.kind, version: doc.version, acceptedAt: row.acceptedAt, created: true };
    },

    myAcceptances: async (db, userId) => (await db.userTermsAcceptance.findMany({ where: { userId }, include: { termsDocument: true }, orderBy: { acceptedAt: 'asc' } }))
      .map((a) => ({ id: a.id, termsDocumentId: a.termsDocumentId, kind: a.termsDocument.kind, version: a.termsDocument.version, appType: a.appType, acceptedAt: a.acceptedAt })),
  };
}
