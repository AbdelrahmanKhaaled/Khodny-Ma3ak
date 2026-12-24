import { toSkipTake } from '../../utils/pagination.js';

/** The ONLY module that touches audit_logs. Insert and read only. */
export function createAuditRepository() {
  return {
    insert: (db, data) => db.auditLog.create({ data, select: { id: true } }),
    async list(db, { actorId, action, resourceType, resourceId, outcome, from, to }, page) {
      const where = {
        ...(actorId ? { actorId } : {}),
        ...(action ? { action } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(outcome ? { outcome } : {}),
        ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      };
      const [items, total] = await Promise.all([
        db.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...toSkipTake(page), omit: { ipHash: true } }),
        db.auditLog.count({ where }),
      ]);
      return { items, total };
    },
  };
}
