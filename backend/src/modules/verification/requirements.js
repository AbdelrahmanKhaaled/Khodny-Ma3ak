const todayUtc = () => new Date(new Date().toISOString().slice(0, 10));

/**
 * Document requirement evaluation (shared by onboarding readiness, submission, approval and eligibility).
 *
 * - No ACTIVE policy for the subject => policyConfigured=false (callers fail closed; never "complete").
 * - A requirement applies when every non-null scope column matches the captain's ACTIVE selections
 *   (service, transport method) and, for VEHICLE documents, the vehicle type.
 * - Requirements sharing a group_code are alternatives: the group is satisfied when any member is satisfied.
 *   A group is required when any member has is_required=true; optional groups never block.
 * - Each needed slot is checked on the CURRENT version:
 *     submit      : present, not NEEDS_CORRECTION, expiry present/valid when required
 *     approve     : present, ACCEPTED in THIS request (exact version id), expiry valid
 *     eligibility : present, reviewStatus ACCEPTED, expiry valid (expired documents block)
 */
export function createRequirementsEvaluator({ repo, documents, captainSelections, vehicles }) {
  return async function evaluate(db, { captainId, subject, vehicleId, mode = 'submit', policy, approvedVersionIds }) {
    const p = policy ?? (await repo.activePolicy(db, subject));
    if (!p) return { policyConfigured: false, policyId: null, policyVersion: null, complete: false, groups: [], issues: [] };

    const sel = await captainSelections(db, captainId);
    const serviceIds = new Set(sel.services.map((s) => s.id));
    const tmIds = new Set(sel.transportMethods.map((t) => t.id));
    let vehicle = null;
    if (subject === 'VEHICLE') vehicle = vehicleId ? await vehicles.findById(db, vehicleId) : null;
    const subjectRef = subject === 'VEHICLE' ? vehicle?.id : captainId;

    const applicable = p.requirements.filter((r) =>
      (r.serviceId === null || serviceIds.has(r.serviceId))
      && (r.transportMethodId === null || tmIds.has(r.transportMethodId))
      && (subject === 'VEHICLE' ? r.vehicleTypeId === null || r.vehicleTypeId === vehicle?.vehicleTypeId : r.vehicleTypeId === null));

    const current = new Map();
    if (subjectRef) for (const d of await documents.currentForSubject(db, subjectRef)) current.set(`${d.documentTypeId}:${d.slot}`, d.version);
    const today = todayUtc();

    const checkRequirement = (r) => {
      const slots = Array.isArray(r.requiredSlots) && r.requiredSlots.length ? r.requiredSlots : r.documentType.slots;
      const issues = [];
      for (const slot of slots) {
        const detail = { group: r.groupCode, documentType: r.documentType.code, slot };
        const v = current.get(`${r.documentTypeId}:${slot}`);
        if (!v) {
          issues.push({ code: 'DOCUMENT_MISSING', detail });
          continue;
        }
        if (mode === 'submit' && v.reviewStatus === 'NEEDS_CORRECTION') issues.push({ code: 'DOCUMENT_NEEDS_CORRECTION', detail });
        if (mode === 'approve' && !approvedVersionIds?.has(v.id)) issues.push({ code: 'DOCUMENT_NOT_ACCEPTED', detail });
        if (mode === 'eligibility' && v.reviewStatus !== 'ACCEPTED') issues.push({ code: 'DOCUMENT_NOT_ACCEPTED', detail });
        if (r.requiresExpiry && !v.expiresOn) issues.push({ code: 'DOCUMENT_EXPIRY_MISSING', detail });
        if (v.expiresOn && v.expiresOn < today) issues.push({ code: 'DOCUMENT_EXPIRED', detail });
      }
      return issues;
    };

    const byGroup = new Map();
    for (const r of applicable) byGroup.set(r.groupCode, [...(byGroup.get(r.groupCode) ?? []), r]);
    const groups = [];
    const issues = [];
    for (const [groupCode, reqs] of byGroup) {
      const required = reqs.some((r) => r.isRequired);
      const results = reqs.map((r) => ({ r, issues: checkRequirement(r) }));
      const satisfied = results.some((x) => x.issues.length === 0);
      groups.push({ groupCode, required, satisfied, documentTypes: reqs.map((r) => r.documentType.code) });
      if (required && !satisfied) {
        const best = results.reduce((a, b) => (b.issues.length < a.issues.length ? b : a));
        issues.push(...best.issues);
      }
    }
    return { policyConfigured: true, policyId: p.id, policyVersion: p.version, complete: issues.length === 0, groups, issues };
  };
}
