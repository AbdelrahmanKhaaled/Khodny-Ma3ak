import { z } from 'zod';
import { ApiError } from '../../utils/ApiError.js';
import { validateUpload, sanitizeFilename } from './file-validation.js';

export const DOCUMENT_EVENTS = Object.freeze({ versionUploaded: 'document.version_uploaded', typeChanged: 'document.type_changed' });

export function registerDocumentEvents(registry) {
  registry.define({ type: DOCUMENT_EVENTS.versionUploaded, version: 1, payload: z.object({ captainId: z.string().max(64), documentId: z.string().max(64), versionId: z.string().max(64), subject: z.enum(['CAPTAIN', 'VEHICLE']), versionNo: z.number().int() }).strict() });
  registry.define({ type: DOCUMENT_EVENTS.typeChanged, version: 1, payload: z.object({ documentTypeCode: z.string().max(40), change: z.enum(['created', 'updated']) }).strict() });
}

const UPLOAD_ERRORS = {
  FILE_EMPTY: [422, 'The file is empty'],
  FILE_TOO_SMALL: [422, 'The file is too small to be a valid document'],
  FILE_TOO_LARGE: [413, 'The file is too large'],
  FILE_TYPE_NOT_ALLOWED: [415, 'This file type is not allowed'],
  FILE_SIGNATURE_MISMATCH: [415, 'The file content does not match its declared type'],
};

const todayUtc = () => new Date(new Date().toISOString().slice(0, 10));

export const versionView = (v) => v && ({
  id: v.id,
  versionNo: v.versionNo,
  status: v.status,
  reviewStatus: v.reviewStatus,
  scanStatus: v.scanStatus,
  mimeType: v.mimeType,
  sizeBytes: v.sizeBytes,
  expiresOn: v.expiresOn ? v.expiresOn.toISOString().slice(0, 10) : null,
  uploadedAt: v.uploadedAt,
  reviewedAt: v.reviewedAt,
});

/**
 * Private documents (FR-AUTH-007, NFR-SEC-05). The ONLY code touching document_types, documents and
 * document_versions. Files are encrypted (AES-256-GCM) and stored under random server keys; the database
 * holds metadata only. Storage writes are NOT atomic with MySQL: the file is written first, the DB rows second;
 * a failed DB write deletes the file (compensation) and anything left behind is reported by
 * scripts/storage-orphans.mjs (manual, dry-run by default). Reviewed content is never deleted.
 */
export function createDocumentsService({ env, users, vehicles, storage, cipher, verificationGuard, audit, bus }) {
  async function requireCaptain(db, userId) {
    const c = await users.getCaptainByUserId(db, userId);
    if (!c) throw new ApiError(403, 'A captain profile is required', { code: 'NOT_A_CAPTAIN' });
    return c;
  }

  async function readContent(version, ctx, purpose) {
    let object;
    try {
      object = await storage.get(version.storageKey);
    } catch (err) {
      await audit.recordBestEffort(ctx.db, { action: 'document.content_unavailable', resourceType: 'document_version', resourceId: version.id, outcome: 'FAILURE', metadata: { reason: err.code ?? 'read_error' } }, ctx);
      throw new ApiError(503, 'The document content is not available', { code: 'DOCUMENT_UNAVAILABLE' });
    }
    let plain;
    try {
      plain = cipher.decrypt(object);
    } catch {
      plain = null;
    }
    if (!plain || cipher.sha256(plain) !== version.sha256 || plain.length !== version.sizeBytes) {
      await audit.recordBestEffort(ctx.db, { action: 'document.integrity_failed', resourceType: 'document_version', resourceId: version.id, outcome: 'FAILURE' }, ctx);
      throw new ApiError(500, 'The document failed its integrity check', { code: 'DOCUMENT_INTEGRITY_FAILED' });
    }
    // Access log (NFR-SEC-05): every successful read of document content is audited.
    await audit.record(ctx.db, { action: 'document.accessed', resourceType: 'document_version', resourceId: version.id, metadata: { purpose } }, ctx);
    return { buffer: plain, mimeType: version.mimeType, fileName: `document-${version.id}.${version.fileExtension}` };
  }

  return {
    versionView,

    // ------------------------------------------- document types -------------------------------------------
    listTypes: (db, { includeInactive = false } = {}) =>
      db.documentType.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: { code: 'asc' } }),
    typesByIds: (db, ids) => db.documentType.findMany({ where: { id: { in: ids } } }),
    async createType(tx, input, ctx) {
      let t;
      try {
        t = await tx.documentType.create({ data: input });
      } catch (err) {
        if (err?.code === 'P2002') throw new ApiError(409, 'A document type with this code already exists', { code: 'DOCUMENT_TYPE_DUPLICATE' });
        throw err;
      }
      await audit.record(tx, { action: 'document.type_created', resourceType: 'document_type', resourceId: t.id, metadata: { code: t.code, subject: t.subject, slots: t.slots } }, ctx);
      await bus.publish(tx, { type: DOCUMENT_EVENTS.typeChanged, aggregate: { type: 'document_type', id: t.id }, correlationId: ctx.correlationId, payload: { documentTypeCode: t.code, change: 'created' } });
      return t;
    },
    async updateType(tx, id, input, ctx) {
      const before = await tx.documentType.findUnique({ where: { id } });
      if (!before) throw ApiError.notFound('Document type not found');
      const t = await tx.documentType.update({ where: { id }, data: input });
      await audit.record(tx, { action: 'document.type_updated', resourceType: 'document_type', resourceId: id, metadata: { code: t.code, fields: Object.keys(input) } }, ctx);
      await bus.publish(tx, { type: DOCUMENT_EVENTS.typeChanged, aggregate: { type: 'document_type', id }, correlationId: ctx.correlationId, payload: { documentTypeCode: t.code, change: 'updated' } });
      return t;
    },

    // ------------------------------------------------ upload ----------------------------------------------
    /**
     * Upload a new version (runs inside the idempotency transaction `tx`). Order: validate -> lock subject ->
     * guard rules -> write encrypted object -> DB rows (+audit, +outbox). Any failure after the write deletes
     * the object again; a crash in between leaves an orphan for the manual orphan report.
     */
    async upload(tx, userId, { subject, vehicleId, documentTypeCode, slot, expiresOn }, file, ctx) {
      const captain = await requireCaptain(tx, userId);
      const check = validateUpload({ buffer: file.buffer, declaredType: file.contentType, allowed: env.DOCUMENT_ALLOWED_MIME_TYPES, maxBytes: env.DOCUMENT_MAX_BYTES });
      if (check.error) {
        const [status, message] = UPLOAD_ERRORS[check.error];
        throw new ApiError(status, message, { code: check.error });
      }
      const type = await tx.documentType.findUnique({ where: { code: documentTypeCode } });
      if (!type || !type.isActive) throw ApiError.validation([{ path: 'documentTypeCode', message: 'unknown or inactive document type' }]);
      if (type.subject !== subject) throw ApiError.validation([{ path: 'documentTypeCode', message: `this document type belongs to ${type.subject} documents` }]);
      if (!Array.isArray(type.slots) || !type.slots.includes(slot)) throw ApiError.validation([{ path: 'slot', message: `slot must be one of ${(type.slots ?? []).join(', ')}` }]);
      if (expiresOn && new Date(expiresOn) < todayUtc()) throw new ApiError(422, 'The document has already expired', { code: 'DOCUMENT_EXPIRED' });

      // Lock the subject (same lock as verification submission/decisions) and apply the review guards.
      let subjectRef;
      let subjectStatus;
      if (subject === 'CAPTAIN') {
        if (vehicleId) throw ApiError.validation([{ path: 'vehicleId', message: 'not allowed for captain documents' }]);
        const locked = await users.lockCaptain(tx, captain.id);
        subjectRef = captain.id;
        subjectStatus = locked.verificationStatus;
      } else {
        if (!vehicleId) throw ApiError.validation([{ path: 'vehicleId', message: 'required for vehicle documents' }]);
        const v = await vehicles.lockVehicle(tx, vehicleId);
        if (!v || v.captainId !== captain.id) throw ApiError.notFound('Vehicle not found');
        if (v.status !== 'ACTIVE') throw new ApiError(409, 'Archived vehicles cannot receive documents', { code: 'VEHICLE_ARCHIVED' });
        subjectRef = v.id;
        subjectStatus = v.verificationStatus;
      }
      if (await verificationGuard.hasOpenRequest(tx, subjectRef)) {
        throw new ApiError(409, 'Documents cannot change while they are under review', { code: 'DOCUMENT_UNDER_REVIEW' });
      }

      const doc = await tx.document.upsert({
        where: { subjectRef_documentTypeId_slot: { subjectRef, documentTypeId: type.id, slot } },
        create: { captainId: captain.id, subject, vehicleId: subject === 'VEHICLE' ? vehicleId : null, subjectRef, documentTypeId: type.id, slot },
        update: {},
      });
      await tx.$queryRaw`SELECT id FROM documents WHERE id = ${doc.id} FOR UPDATE`;
      const current = await tx.documentVersion.findFirst({ where: { documentId: doc.id, status: 'CURRENT' } });
      if (current?.reviewStatus === 'ACCEPTED' && subjectStatus === 'VERIFIED') {
        throw new ApiError(409, 'An accepted document of a verified profile cannot be replaced (re-verification policy pending)', { code: 'DOCUMENT_LOCKED' });
      }
      const last = await tx.documentVersion.findFirst({ where: { documentId: doc.id }, orderBy: { versionNo: 'desc' }, select: { versionNo: true } });

      const storageKey = storage.newKey();
      await storage.put(storageKey, cipher.encrypt(file.buffer));
      try {
        if (current) await tx.documentVersion.update({ where: { id: current.id }, data: { status: 'SUPERSEDED', currentKey: null } });
        const version = await tx.documentVersion.create({
          data: {
            documentId: doc.id,
            versionNo: (last?.versionNo ?? 0) + 1,
            currentKey: doc.id,
            storageKey,
            sha256: cipher.sha256(file.buffer),
            sizeBytes: file.buffer.length,
            mimeType: check.mime,
            fileExtension: check.ext,
            originalFilename: sanitizeFilename(file.fileName),
            encKeyId: cipher.keyId,
            expiresOn: expiresOn ? new Date(expiresOn) : null,
            uploadedById: userId,
          },
        });
        await audit.record(tx, { action: 'document.version_uploaded', resourceType: 'document', resourceId: doc.id, metadata: { documentType: type.code, slot, subject, versionNo: version.versionNo, mimeType: check.mime, sizeBytes: file.buffer.length, replaced: Boolean(current) } }, ctx);
        await bus.publish(tx, { type: DOCUMENT_EVENTS.versionUploaded, aggregate: { type: 'document', id: doc.id }, correlationId: ctx.correlationId, payload: { captainId: captain.id, documentId: doc.id, versionId: version.id, subject, versionNo: version.versionNo } });
        return { documentId: doc.id, documentType: type.code, slot, subject, vehicleId: doc.vehicleId, version: versionView(version) };
      } catch (err) {
        await storage.delete(storageKey).catch(() => {}); // compensation; leftovers are reported as orphans
        throw err;
      }
    },

    // --------------------------------------------- reads (owner) ------------------------------------------
    async listMine(db, userId) {
      const c = await requireCaptain(db, userId);
      const docs = await db.document.findMany({ where: { captainId: c.id }, orderBy: { createdAt: 'asc' }, include: { documentType: { select: { code: true } }, versions: { where: { status: 'CURRENT' } } } });
      return docs.map((d) => ({ id: d.id, subject: d.subject, vehicleId: d.vehicleId, documentType: d.documentType.code, slot: d.slot, currentVersion: versionView(d.versions[0]) }));
    },
    async getMine(db, userId, documentId) {
      const c = await requireCaptain(db, userId);
      const d = await db.document.findFirst({ where: { id: documentId, captainId: c.id }, include: { documentType: { select: { code: true } }, versions: { orderBy: { versionNo: 'desc' } } } });
      if (!d) throw ApiError.notFound('Document not found');
      return { id: d.id, subject: d.subject, vehicleId: d.vehicleId, documentType: d.documentType.code, slot: d.slot, versions: d.versions.map(versionView) };
    },
    async readMine(db, userId, documentId, versionId, ctx) {
      const c = await requireCaptain(db, userId);
      const v = await db.documentVersion.findFirst({ where: { id: versionId, documentId, document: { captainId: c.id } } });
      if (!v) throw ApiError.notFound('Document not found');
      return readContent(v, { ...ctx, db }, 'owner');
    },

    // --------------------------------------- reads (reviewers / modules) -----------------------------------
    async readForReviewer(db, versionId, ctx) {
      const v = await db.documentVersion.findUnique({ where: { id: versionId } });
      if (!v) throw ApiError.notFound('Document not found');
      return readContent(v, { ...ctx, db }, 'review');
    },
    getVersion: (db, versionId) => db.documentVersion.findUnique({ where: { id: versionId }, include: { document: true } }),
    /** CURRENT versions of every document of a subject (captain id or vehicle id). */
    async currentForSubject(db, subjectRef) {
      const docs = await db.document.findMany({ where: { subjectRef }, include: { versions: { where: { status: 'CURRENT' } } } });
      return docs.filter((d) => d.versions.length).map((d) => ({ documentId: d.id, documentTypeId: d.documentTypeId, slot: d.slot, version: d.versions[0] }));
    },
    async historyForSubject(db, subjectRef) {
      const docs = await db.document.findMany({ where: { subjectRef }, include: { documentType: { select: { code: true } }, versions: { orderBy: { versionNo: 'desc' } } } });
      return docs.map((d) => ({ id: d.id, documentType: d.documentType.code, slot: d.slot, versions: d.versions.map(versionView) }));
    },
    setReviewStatus: (tx, versionId, reviewStatus) => tx.documentVersion.update({ where: { id: versionId }, data: { reviewStatus, reviewedAt: new Date() } }),
    /** Storage keys referenced by the database (orphan report). */
    allStorageKeys: async (db) => new Set((await db.documentVersion.findMany({ select: { storageKey: true } })).map((r) => r.storageKey)),
  };
}
