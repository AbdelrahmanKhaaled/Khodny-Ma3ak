import { z } from 'zod';
import { ApiError } from '../../utils/ApiError.js';
import { createVerificationRepository } from './verification.repository.js';
import { createRequirementsEvaluator } from './requirements.js';

export const VERIFICATION_EVENTS = Object.freeze({
  submitted: 'verification.submitted',
  reviewStarted: 'verification.review_started',
  itemReviewed: 'verification.item_reviewed',
  completionRequested: 'verification.completion_requested',
  approved: 'verification.approved',
  statusChanged: 'verification.subject_status_changed',
  policyActivated: 'verification.policy_activated',
});

const id = z.string().max(64);
const subject = z.enum(['CAPTAIN', 'VEHICLE']);
const status = z.enum(['NEW', 'UNDER_REVIEW', 'NEEDS_COMPLETION', 'VERIFIED']);
export function registerVerificationEvents(registry) {
  const req = z.object({ requestId: id, subject, captainId: id, vehicleId: id.nullable() }).strict();
  registry.define({ type: VERIFICATION_EVENTS.submitted, version: 1, payload: req });
  registry.define({ type: VERIFICATION_EVENTS.reviewStarted, version: 1, payload: req });
  registry.define({ type: VERIFICATION_EVENTS.completionRequested, version: 1, payload: req });
  registry.define({ type: VERIFICATION_EVENTS.approved, version: 1, payload: req });
  registry.define({ type: VERIFICATION_EVENTS.itemReviewed, version: 1, payload: z.object({ requestId: id, documentVersionId: id, decision: z.enum(['ACCEPTED', 'NEEDS_CORRECTION']) }).strict() });
  registry.define({ type: VERIFICATION_EVENTS.statusChanged, version: 1, payload: z.object({ subject, subjectRef: id, captainId: id, from: status, to: status }).strict() });
  registry.define({ type: VERIFICATION_EVENTS.policyActivated, version: 1, payload: z.object({ policyId: id, subject, version: z.number().int() }).strict() });
}

const SUBMITTABLE = new Set(['NEW', 'NEEDS_COMPLETION']);

/**
 * Captain and vehicle verification (FR-AUTH-007/008, DEC-12 pending).
 *
 * Status machine (CaptainVerificationStatus, used for captains and vehicles):
 *   NEW --submit--> UNDER_REVIEW --approve--> VERIFIED
 *   NEEDS_COMPLETION --submit--> UNDER_REVIEW --request completion--> NEEDS_COMPLETION
 *   VERIFIED --> (no transition: re-verification policy pending, DEC-B15)
 * There is no rejection state (not approved). Decisions are manual (SRS: transitions are managed
 * administratively); their acceptance rules are configuration (requirement policies). Without an active
 * policy, submission and approval fail closed.
 *
 * Concurrency: subject row lock -> request row lock; one open request per subject (open_key unique);
 * every reviewer decision carries expectedVersion (optimistic token) -> STALE_REVIEW when outdated.
 * Every decision writes request state, subject status, history, audit and outbox events in ONE transaction
 * (together with the idempotency completion record).
 */
export function createVerificationService({ users, vehicles, documents, captains, audit, bus }) {
  const repo = createVerificationRepository();
  const evaluate = createRequirementsEvaluator({ repo, documents, captainSelections: (db, cid) => captains.selections(db, cid), vehicles });

  async function lockSubject(tx, request) {
    if (request.subject === 'CAPTAIN') {
      const c = await users.lockCaptain(tx, request.captainId);
      return { status: c.verificationStatus, ownerUserId: c.userId };
    }
    const v = await vehicles.lockVehicle(tx, request.vehicleId);
    const c = await users.getCaptainById(tx, request.captainId);
    return { status: v.verificationStatus, ownerUserId: c.userId, vehicle: v };
  }

  async function setSubjectStatus(tx, request, from, to, actor, reason) {
    if (request.subject === 'CAPTAIN') await users.setCaptainVerificationStatus(tx, request.captainId, to);
    else await vehicles.setVerificationStatus(tx, request.vehicleId, to);
    await repo.addHistory(tx, { subject: request.subject, subjectRef: request.subjectRef, captainId: request.captainId, requestId: request.id, fromStatus: from, toStatus: to, actorType: actor.type, actorId: actor.userId ?? null, reason: reason ?? null });
    await bus.publish(tx, { type: VERIFICATION_EVENTS.statusChanged, aggregate: { type: request.subject.toLowerCase(), id: request.subjectRef }, correlationId: actor.correlationId, payload: { subject: request.subject, subjectRef: request.subjectRef, captainId: request.captainId, from, to } });
  }

  const eventPayload = (r) => ({ requestId: r.id, subject: r.subject, captainId: r.captainId, vehicleId: r.vehicleId ?? null });

  /** Load + lock a request for a reviewer decision and apply the common guards. */
  async function forDecision(tx, actor, requestId, expectedVersion, allowed = ['IN_REVIEW']) {
    const plain = await repo.findRequest(tx, requestId);
    if (!plain) throw ApiError.notFound('Verification request not found');
    const subj = await lockSubject(tx, plain); // subject first, then request (same order as submission/upload)
    const request = await repo.lockRequest(tx, requestId);
    if (subj.ownerUserId === actor.userId) throw new ApiError(403, 'You cannot review your own verification', { code: 'SELF_REVIEW' });
    if (!allowed.includes(request.status)) throw new ApiError(409, `The request is ${request.status}`, { code: 'INVALID_REQUEST_STATE' });
    if (request.version !== expectedVersion) throw new ApiError(409, 'The request changed since you loaded it; reload and review again', { code: 'STALE_REVIEW', details: [{ currentVersion: request.version }] });
    return { request, subj };
  }

  return {
    evaluate,
    readiness: (db, { captainId, subject: s, vehicleId }) => evaluate(db, { captainId, subject: s, vehicleId, mode: 'submit' }),
    hasOpenRequest: async (db, subjectRef) => Boolean(await repo.findOpenBySubject(db, subjectRef)),
    openRequestFor: (db, captainId) => repo.findOpenBySubject(db, captainId),

    // ----------------------------------------------- captain -----------------------------------------------
    async submit(tx, userId, { subject: s, vehicleId }, ctx) {
      const captain = await users.getCaptainByUserId(tx, userId);
      if (!captain) throw new ApiError(403, 'A captain profile is required', { code: 'NOT_A_CAPTAIN' });
      let current;
      let subjectRef;
      if (s === 'CAPTAIN') {
        if (vehicleId) throw ApiError.validation([{ path: 'vehicleId', message: 'not allowed for captain verification' }]);
        current = (await users.lockCaptain(tx, captain.id)).verificationStatus;
        subjectRef = captain.id;
        const sel = await captains.selections(tx, captain.id);
        const missing = [];
        if (!sel.services.length) missing.push('SERVICES_NOT_SELECTED');
        if (!sel.transportMethods.length) missing.push('TRANSPORT_METHODS_NOT_SELECTED');
        if (captains.vehicleRequiredForOnboarding(sel) && !(await vehicles.listForCaptain(tx, captain.id)).some((v) => v.status === 'ACTIVE')) missing.push('VEHICLE_REQUIRED');
        if (missing.length) throw new ApiError(409, 'Onboarding is not complete', { code: 'ONBOARDING_INCOMPLETE', details: missing.map((code) => ({ code })) });
      } else {
        if (!vehicleId) throw ApiError.validation([{ path: 'vehicleId', message: 'required for vehicle verification' }]);
        const v = await vehicles.lockVehicle(tx, vehicleId);
        if (!v || v.captainId !== captain.id) throw ApiError.notFound('Vehicle not found');
        if (v.status !== 'ACTIVE') throw new ApiError(409, 'Archived vehicles cannot be verified', { code: 'VEHICLE_ARCHIVED' });
        current = v.verificationStatus;
        subjectRef = v.id;
      }
      if (await repo.findOpenBySubject(tx, subjectRef)) throw new ApiError(409, 'A verification request is already open', { code: 'VERIFICATION_ALREADY_OPEN' });
      if (!SUBMITTABLE.has(current)) throw new ApiError(409, `Verification cannot be submitted while ${current}`, { code: 'VERIFICATION_NOT_ALLOWED' });
      const policy = await repo.activePolicy(tx, s);
      if (!policy) throw new ApiError(409, 'Document requirements are not configured yet; verification is unavailable', { code: 'DOCUMENT_POLICY_MISSING' });
      const readiness = await evaluate(tx, { captainId: captain.id, subject: s, vehicleId, mode: 'submit', policy });
      if (!readiness.complete) throw new ApiError(409, 'Required documents are missing or invalid', { code: 'DOCUMENTS_INCOMPLETE', details: readiness.issues.map((i) => ({ code: i.code, ...i.detail })) });
      let request;
      try {
        request = await repo.createRequest(tx, { captainId: captain.id, subject: s, vehicleId: s === 'VEHICLE' ? vehicleId : null, subjectRef, openKey: subjectRef, policyId: policy.id });
      } catch (err) {
        if (err?.code === 'P2002') throw new ApiError(409, 'A verification request is already open', { code: 'VERIFICATION_ALREADY_OPEN' });
        throw err;
      }
      const actor = { type: 'USER', userId, correlationId: ctx.correlationId };
      await setSubjectStatus(tx, request, current, 'UNDER_REVIEW', actor, 'submitted');
      await audit.record(tx, { action: 'verification.submitted', resourceType: 'verification_request', resourceId: request.id, metadata: { subject: s, policyVersion: policy.version } }, ctx);
      await bus.publish(tx, { type: VERIFICATION_EVENTS.submitted, aggregate: { type: 'verification_request', id: request.id }, correlationId: ctx.correlationId, payload: eventPayload(request) });
      return { requestId: request.id, subject: s, status: request.status, subjectStatus: 'UNDER_REVIEW', policyVersion: policy.version };
    },

    /** Captain view: statuses, open/last requests, captain-visible notes and per-document corrections. */
    async statusForCaptain(db, userId) {
      const captain = await users.getCaptainByUserId(db, userId);
      if (!captain) throw new ApiError(403, 'A captain profile is required', { code: 'NOT_A_CAPTAIN' });
      const requests = await repo.requestsForCaptain(db, captain.id);
      const latestBySubject = new Map();
      for (const r of requests) if (!latestBySubject.has(r.subjectRef)) latestBySubject.set(r.subjectRef, r);
      const out = [];
      for (const r of latestBySubject.values()) {
        const notes = await repo.notesForRequest(db, r.id, 'CAPTAIN');
        const corrections = (await repo.itemsForRequest(db, r.id)).filter((i) => i.decision === 'NEEDS_CORRECTION').map((i) => ({ documentVersionId: i.documentVersionId, note: i.note }));
        out.push({ requestId: r.id, subject: r.subject, vehicleId: r.vehicleId, status: r.status, submittedAt: r.submittedAt, decidedAt: r.decidedAt, notes: notes.map((n) => ({ body: n.body, createdAt: n.createdAt })), corrections });
      }
      const vehiclesList = await vehicles.listForCaptain(db, captain.id);
      return {
        captain: { id: captain.id, verificationStatus: captain.verificationStatus },
        vehicles: vehiclesList.map((v) => ({ id: v.id, status: v.status, verificationStatus: v.verificationStatus })),
        requests: out,
      };
    },

    // ------------------------------------------------ admin ------------------------------------------------
    async queue(db, filters, page) {
      const { items, total } = await repo.queue(db, filters, page);
      const captainsById = new Map();
      for (const r of items) if (!captainsById.has(r.captainId)) captainsById.set(r.captainId, await users.getCaptainById(db, r.captainId));
      return {
        total,
        items: items.map((r) => ({ id: r.id, subject: r.subject, vehicleId: r.vehicleId, status: r.status, version: r.version, submittedAt: r.submittedAt, reviewStartedAt: r.reviewStartedAt, assignedReviewerId: r.assignedReviewerId, captain: { id: r.captainId, fullName: captainsById.get(r.captainId)?.fullName ?? null } })),
      };
    },

    async details(db, requestId) {
      const r = await repo.findRequest(db, requestId);
      if (!r) throw ApiError.notFound('Verification request not found');
      const captain = await users.getCaptainById(db, r.captainId);
      const items = await repo.itemsForRequest(db, r.id);
      const accepted = new Set(items.filter((i) => i.decision === 'ACCEPTED').map((i) => i.documentVersionId));
      const policy = await repo.findPolicy(db, r.policyId);
      return {
        request: r,
        captain: { id: captain.id, userId: captain.userId, fullName: captain.fullName, verificationStatus: captain.verificationStatus, accountStatus: captain.user.status, phone: captain.user.phoneE164 },
        vehicle: r.vehicleId ? vehicles.toView(await vehicles.findById(db, r.vehicleId)) : null,
        selections: await captains.selections(db, r.captainId),
        documents: await documents.historyForSubject(db, r.subjectRef),
        items,
        notes: await repo.notesForRequest(db, r.id),
        history: await repo.historyForSubject(db, r.subjectRef),
        policy: policy && { id: policy.id, version: policy.version, status: policy.status },
        approvalCheck: await evaluate(db, { captainId: r.captainId, subject: r.subject, vehicleId: r.vehicleId, mode: 'approve', policy, approvedVersionIds: accepted }),
      };
    },

    async startReview(tx, actor, requestId, { expectedVersion }, ctx) {
      const { request } = await forDecision(tx, actor, requestId, expectedVersion, ['SUBMITTED']);
      const updated = await repo.updateRequest(tx, request.id, { status: 'IN_REVIEW', assignedReviewerId: actor.userId, reviewStartedAt: new Date() });
      await audit.record(tx, { action: 'verification.review_started', resourceType: 'verification_request', resourceId: request.id }, ctx);
      await bus.publish(tx, { type: VERIFICATION_EVENTS.reviewStarted, aggregate: { type: 'verification_request', id: request.id }, correlationId: ctx.correlationId, payload: eventPayload(request) });
      return { requestId: request.id, status: updated.status, version: updated.version };
    },

    async reviewItem(tx, actor, requestId, documentVersionId, { decision, note, expectedVersion }, ctx) {
      const { request } = await forDecision(tx, actor, requestId, expectedVersion);
      if (decision === 'NEEDS_CORRECTION' && !note) throw ApiError.validation([{ path: 'note', message: 'a note for the captain is required when asking for a correction' }]);
      const version = await documents.getVersion(tx, documentVersionId);
      if (!version || version.document.subjectRef !== request.subjectRef) throw ApiError.notFound('Document version not found in this request');
      if (version.status !== 'CURRENT') throw new ApiError(409, 'This is not the current version of the document', { code: 'STALE_REVIEW' });
      await repo.upsertItem(tx, { requestId: request.id, documentVersionId, decision, note, reviewerId: actor.userId });
      await documents.setReviewStatus(tx, documentVersionId, decision);
      const updated = await repo.updateRequest(tx, request.id, {});
      await audit.record(tx, { action: 'verification.item_reviewed', resourceType: 'document_version', resourceId: documentVersionId, metadata: { requestId: request.id, decision } }, ctx);
      await bus.publish(tx, { type: VERIFICATION_EVENTS.itemReviewed, aggregate: { type: 'verification_request', id: request.id }, correlationId: ctx.correlationId, payload: { requestId: request.id, documentVersionId, decision } });
      return { requestId: request.id, documentVersionId, decision, version: updated.version };
    },

    async addNote(tx, actor, requestId, { visibility, body }, ctx) {
      const r = await repo.findRequest(tx, requestId);
      if (!r) throw ApiError.notFound('Verification request not found');
      const captain = await users.getCaptainById(tx, r.captainId);
      if (captain.userId === actor.userId) throw new ApiError(403, 'You cannot review your own verification', { code: 'SELF_REVIEW' });
      const note = await repo.addNote(tx, { requestId, authorId: actor.userId, visibility, body });
      await audit.record(tx, { action: 'verification.note_added', resourceType: 'verification_request', resourceId: requestId, metadata: { visibility } }, ctx);
      return { id: note.id, visibility, createdAt: note.createdAt };
    },

    async requestCompletion(tx, actor, requestId, { expectedVersion, message }, ctx) {
      const { request, subj } = await forDecision(tx, actor, requestId, expectedVersion);
      await repo.addNote(tx, { requestId: request.id, authorId: actor.userId, visibility: 'CAPTAIN', body: message });
      const updated = await repo.updateRequest(tx, request.id, { status: 'NEEDS_COMPLETION', openKey: null, decidedAt: new Date(), decidedById: actor.userId });
      await setSubjectStatus(tx, request, subj.status, 'NEEDS_COMPLETION', { type: 'ADMIN', userId: actor.userId, correlationId: ctx.correlationId }, 'completion requested');
      await audit.record(tx, { action: 'verification.completion_requested', resourceType: 'verification_request', resourceId: request.id, metadata: { subject: request.subject } }, ctx);
      await bus.publish(tx, { type: VERIFICATION_EVENTS.completionRequested, aggregate: { type: 'verification_request', id: request.id }, correlationId: ctx.correlationId, payload: eventPayload(request) });
      return { requestId: request.id, status: updated.status, subjectStatus: 'NEEDS_COMPLETION' };
    },

    async approve(tx, actor, requestId, { expectedVersion }, ctx) {
      const { request, subj } = await forDecision(tx, actor, requestId, expectedVersion);
      const active = await repo.activePolicy(tx, request.subject);
      if (!active) throw new ApiError(409, 'Document requirements are not configured', { code: 'DOCUMENT_POLICY_MISSING' });
      if (active.id !== request.policyId) throw new ApiError(409, 'The requirement policy changed during review; request completion so the captain resubmits', { code: 'POLICY_CHANGED' });
      const items = await repo.itemsForRequest(tx, request.id);
      if (items.some((i) => i.decision === 'NEEDS_CORRECTION')) throw new ApiError(409, 'Some documents need correction; request completion instead', { code: 'CORRECTIONS_PENDING' });
      for (const i of items) {
        const v = await documents.getVersion(tx, i.documentVersionId);
        if (v.status !== 'CURRENT') throw new ApiError(409, 'A reviewed document was replaced; review again', { code: 'STALE_REVIEW' });
      }
      const check = await evaluate(tx, { captainId: request.captainId, subject: request.subject, vehicleId: request.vehicleId, mode: 'approve', policy: active, approvedVersionIds: new Set(items.filter((i) => i.decision === 'ACCEPTED').map((i) => i.documentVersionId)) });
      if (!check.complete) throw new ApiError(409, 'Required documents are not all accepted', { code: 'REQUIREMENTS_NOT_MET', details: check.issues.map((i) => ({ code: i.code, ...i.detail })) });
      const updated = await repo.updateRequest(tx, request.id, { status: 'APPROVED', openKey: null, decidedAt: new Date(), decidedById: actor.userId });
      await setSubjectStatus(tx, request, subj.status, 'VERIFIED', { type: 'ADMIN', userId: actor.userId, correlationId: ctx.correlationId }, 'approved');
      await audit.record(tx, { action: 'verification.approved', resourceType: 'verification_request', resourceId: request.id, metadata: { subject: request.subject, policyVersion: active.version, acceptedVersions: items.length } }, ctx);
      await bus.publish(tx, { type: VERIFICATION_EVENTS.approved, aggregate: { type: 'verification_request', id: request.id }, correlationId: ctx.correlationId, payload: eventPayload(request) });
      return { requestId: request.id, status: updated.status, subjectStatus: 'VERIFIED' };
    },

    /** Admin captain view (verification.view): profile, selections, vehicles, documents, history. */
    async captainForAdmin(db, userId) {
      const captain = await users.getCaptainByUserId(db, userId);
      if (!captain) throw ApiError.notFound('Captain not found');
      const full = await users.getCaptainById(db, captain.id);
      const vs = await vehicles.listForCaptain(db, captain.id);
      return {
        captain: { id: captain.id, userId, fullName: full.fullName, verificationStatus: full.verificationStatus, accountStatus: full.user.status, phone: full.user.phoneE164, createdAt: full.createdAt },
        selections: await captains.selections(db, captain.id),
        vehicles: await Promise.all(vs.map(async (v) => ({ ...vehicles.toView(v), documents: await documents.historyForSubject(db, v.id) }))),
        documents: await documents.historyForSubject(db, captain.id),
        requests: await repo.requestsForCaptain(db, captain.id),
        history: await repo.historyForCaptain(db, captain.id),
      };
    },

    // ----------------------------------------------- policies ----------------------------------------------
    listPolicies: (db, s) => repo.listPolicies(db, s),
    /** New DRAFT policy version with its requirement lines (never changes an existing policy). */
    async createPolicy(tx, actor, { subject: s, notes, requirements }, ctx, lookups) {
      await repo.lockPoliciesOf(tx, s);
      const data = [];
      for (const r of requirements) {
        const type = lookups.documentTypes.get(r.documentTypeCode);
        if (!type) throw ApiError.validation([{ path: 'documentTypeCode', message: `unknown document type ${r.documentTypeCode}` }]);
        if (type.subject !== s) throw ApiError.validation([{ path: 'documentTypeCode', message: `${type.code} is a ${type.subject} document` }]);
        if (r.requiredSlots?.some((slot) => !type.slots.includes(slot))) throw ApiError.validation([{ path: 'requiredSlots', message: `unknown slot for ${type.code}` }]);
        if (s === 'CAPTAIN' && r.vehicleTypeCode) throw ApiError.validation([{ path: 'vehicleTypeCode', message: 'only for vehicle documents' }]);
        data.push({
          documentTypeId: type.id,
          groupCode: r.groupCode,
          isRequired: r.isRequired,
          requiresExpiry: r.requiresExpiry ?? false,
          requiredSlots: r.requiredSlots ?? undefined,
          serviceId: r.serviceCode ? lookups.service(r.serviceCode) : null,
          transportMethodId: r.transportMethodCode ? lookups.transportMethod(r.transportMethodCode) : null,
          vehicleTypeId: r.vehicleTypeCode ? lookups.vehicleType(r.vehicleTypeCode) : null,
        });
      }
      const version = await repo.nextPolicyVersion(tx, s);
      const policy = await repo.createPolicy(tx, { subject: s, version, notes: notes ?? null, createdById: actor.userId, requirements: { create: data } });
      await audit.record(tx, { action: 'verification.policy_created', resourceType: 'document_requirement_policy', resourceId: policy.id, metadata: { subject: s, version, requirements: data.length } }, ctx);
      return policy;
    },
    async activatePolicy(tx, actor, policyId, ctx) {
      const p = await repo.findPolicy(tx, policyId);
      if (!p) throw ApiError.notFound('Policy not found');
      await repo.lockPoliciesOf(tx, p.subject);
      if (p.status !== 'DRAFT') throw new ApiError(409, `Policy is ${p.status}`, { code: 'POLICY_NOT_DRAFT' });
      await repo.retireActive(tx, p.subject);
      const activated = await repo.activate(tx, p.id, p.subject);
      await audit.record(tx, { action: 'verification.policy_activated', resourceType: 'document_requirement_policy', resourceId: p.id, metadata: { subject: p.subject, version: p.version } }, ctx);
      await bus.publish(tx, { type: VERIFICATION_EVENTS.policyActivated, aggregate: { type: 'document_requirement_policy', id: p.id }, correlationId: ctx.correlationId, payload: { policyId: p.id, subject: p.subject, version: p.version } });
      return activated;
    },
  };
}
