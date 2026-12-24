import { toSkipTake } from '../../utils/pagination.js';

const POLICY_INCLUDE = { requirements: { include: { documentType: true } } };

/** The ONLY code touching policies, requirements, verification requests, items, notes and history. */
export function createVerificationRepository() {
  return {
    // ------------------------------------------------ policies ---------------------------------------------
    activePolicy: (db, subject) => db.documentRequirementPolicy.findUnique({ where: { activeKey: subject }, include: POLICY_INCLUDE }),
    findPolicy: (db, id) => db.documentRequirementPolicy.findUnique({ where: { id }, include: POLICY_INCLUDE }),
    listPolicies: (db, subject) => db.documentRequirementPolicy.findMany({ where: subject ? { subject } : {}, orderBy: [{ subject: 'asc' }, { version: 'desc' }], include: POLICY_INCLUDE }),
    async lockPoliciesOf(db, subject) {
      await db.$queryRaw`SELECT id FROM document_requirement_policies WHERE subject = ${subject} FOR UPDATE`;
    },
    nextPolicyVersion: async (db, subject) => ((await db.documentRequirementPolicy.findFirst({ where: { subject }, orderBy: { version: 'desc' }, select: { version: true } }))?.version ?? 0) + 1,
    createPolicy: (db, data) => db.documentRequirementPolicy.create({ data, include: POLICY_INCLUDE }),
    retireActive: (db, subject) => db.documentRequirementPolicy.updateMany({ where: { activeKey: subject }, data: { status: 'RETIRED', activeKey: null } }),
    activate: (db, id, subject) => db.documentRequirementPolicy.update({ where: { id }, data: { status: 'ACTIVE', activeKey: subject, activatedAt: new Date() }, include: POLICY_INCLUDE }),

    // ------------------------------------------------ requests ---------------------------------------------
    findOpenBySubject: (db, subjectRef) => db.verificationRequest.findUnique({ where: { openKey: subjectRef } }),
    findRequest: (db, id) => db.verificationRequest.findUnique({ where: { id } }),
    async lockRequest(db, id) {
      await db.$queryRaw`SELECT id FROM verification_requests WHERE id = ${id} FOR UPDATE`;
      return db.verificationRequest.findUnique({ where: { id } });
    },
    createRequest: (db, data) => db.verificationRequest.create({ data }),
    updateRequest: (db, id, data) => db.verificationRequest.update({ where: { id }, data: { ...data, version: { increment: 1 } } }),
    async queue(db, { status, subject, captainId }, page) {
      const where = { ...(status ? { status } : {}), ...(subject ? { subject } : {}), ...(captainId ? { captainId } : {}) };
      const [items, total] = await Promise.all([
        db.verificationRequest.findMany({ where, orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }], ...toSkipTake(page) }),
        db.verificationRequest.count({ where }),
      ]);
      return { items, total };
    },
    requestsForCaptain: (db, captainId) => db.verificationRequest.findMany({ where: { captainId }, orderBy: { submittedAt: 'desc' } }),

    // ------------------------------------------- items / notes / history -----------------------------------
    upsertItem: (db, { requestId, documentVersionId, decision, note, reviewerId }) =>
      db.verificationReviewItem.upsert({
        where: { requestId_documentVersionId: { requestId, documentVersionId } },
        create: { requestId, documentVersionId, decision, note: note ?? null, reviewerId },
        update: { decision, note: note ?? null, reviewerId, reviewedAt: new Date() },
      }),
    itemsForRequest: (db, requestId) => db.verificationReviewItem.findMany({ where: { requestId }, orderBy: { reviewedAt: 'asc' } }),
    addNote: (db, data) => db.verificationReviewNote.create({ data }),
    notesForRequest: (db, requestId, visibility) => db.verificationReviewNote.findMany({ where: { requestId, ...(visibility ? { visibility } : {}) }, orderBy: { createdAt: 'asc' } }),
    addHistory: (db, data) => db.verificationStatusHistory.create({ data }),
    historyForCaptain: (db, captainId) => db.verificationStatusHistory.findMany({ where: { captainId }, orderBy: { createdAt: 'asc' } }),
    historyForSubject: (db, subjectRef) => db.verificationStatusHistory.findMany({ where: { subjectRef }, orderBy: { createdAt: 'asc' } }),
  };
}
