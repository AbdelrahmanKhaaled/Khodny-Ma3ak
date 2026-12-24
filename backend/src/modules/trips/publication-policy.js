import { z } from 'zod';

/**
 * Financial publication policy PORT (R-16, R-30..R-37). Provider-independent: Phase 07 (wallets, debt policies,
 * commission rules, subscriptions) implements `facts()`; until then the only production adapter is `disabled`,
 * which makes every publication fail closed with FINANCIAL_POLICY_UNAVAILABLE. Nothing here assumes zero debt,
 * "no subscription", an exemption or a default approval.
 *
 * Contract: facts(db, input) runs IN-PROCESS inside the publication transaction (`db` is that transaction), so a
 * Phase 07 adapter can lock wallet/subscription rows in the same transaction. It must never call a remote
 * service (no external calls inside DB transactions). It returns:
 *   {
 *     boundaryBasis: 'DEPARTURE' | 'ARRIVAL',       // DEC-B1 is a POLICY INPUT, never hard-coded here
 *     commissionPolicyVersion: int >= 1,           // DEC-B2: the rate itself is NOT snapshotted in Phase 04
 *     debtPolicyVersion: int >= 1,
 *     debtBlocked: boolean,                        // debt limit reached (R-16, R-37: regardless of subscription)
 *     subscription: null | { ref, validFrom, validUntil, eligible: boolean }   // eligible = active + paid
 *   }
 * Any thrown error, timeout or malformed answer = provider unavailable (fail closed).
 */
export class FinancialPolicyUnavailable extends Error {
  constructor(reason = 'unavailable') {
    super('financial publication policy unavailable');
    this.code = 'FINANCIAL_POLICY_UNAVAILABLE';
    this.reason = reason;
  }
}

const factsSchema = z.object({
  boundaryBasis: z.enum(['DEPARTURE', 'ARRIVAL']),
  commissionPolicyVersion: z.number().int().min(1),
  debtPolicyVersion: z.number().int().min(1),
  debtBlocked: z.boolean(),
  subscription: z.object({
    ref: z.string().min(1).max(64),
    validFrom: z.coerce.date(),
    validUntil: z.coerce.date(),
    eligible: z.boolean(),
  }).strict().nullable(),
}).strict();

/** Production default until Phase 07: always unavailable (publication blocked, drafts still editable). */
export function createDisabledPublicationPolicy() {
  return Object.freeze({
    name: 'disabled',
    testOnly: false,
    async facts() {
      throw new FinancialPolicyUnavailable('no financial policy provider is configured (Phase 07)');
    },
  });
}

/**
 * Deterministic TEST-ONLY adapter (end-to-end publication tests). Refused by buildApi outside NODE_ENV=test.
 * `set(scenario)` replaces the answer; `set(null)` makes it unavailable; `perCaptain` overrides by captain id.
 */
export function createTestPublicationPolicy(initial = null) {
  let scenario = initial;
  const perCaptain = new Map();
  return {
    name: 'test',
    testOnly: true,
    calls: 0,
    set(next) { scenario = next; },
    setFor(captainId, next) { perCaptain.set(captainId, next); },
    async facts(_db, input) {
      this.calls += 1;
      const s = perCaptain.has(input.captainId) ? perCaptain.get(input.captainId) : scenario;
      if (!s) throw new FinancialPolicyUnavailable('test scenario: unavailable');
      return typeof s === 'function' ? s(input) : s;
    },
  };
}

/** Call the provider and validate its answer. Returns { available:false, reason } instead of throwing. */
export async function loadFinancialFacts(policy, db, input) {
  try {
    const raw = await policy.facts(db, input);
    const parsed = factsSchema.safeParse(raw);
    if (!parsed.success) return { available: false, reason: 'malformed provider answer' };
    const f = parsed.data;
    if (f.subscription && !(f.subscription.validUntil > f.subscription.validFrom)) return { available: false, reason: 'invalid subscription period' };
    return { available: true, facts: f };
  } catch (err) {
    return { available: false, reason: err instanceof FinancialPolicyUnavailable ? err.reason : 'provider error' };
  }
}

/**
 * Commission exemption rule (R-30, R-31), deterministic and provider-independent:
 *   boundaryAt = departureAt or arrivalAt, chosen by the policy's boundaryBasis (DEC-B1)
 *   exempt  <=> an ELIGIBLE (active, paid) subscription covers boundaryAt: validFrom <= boundaryAt <= validUntil
 * Reasons: SUBSCRIPTION_COVERS | SUBSCRIPTION_NOT_COVERING_SCHEDULE | SUBSCRIPTION_NOT_ELIGIBLE | NO_SUBSCRIPTION.
 * A non-exempt trip may still be published with normal per-booking commission after explicit acknowledgement.
 */
export function decideCommission(facts, { departureAt, arrivalAt }) {
  const boundaryAt = facts.boundaryBasis === 'ARRIVAL' ? arrivalAt : departureAt;
  const sub = facts.subscription;
  const base = { boundaryBasis: facts.boundaryBasis, boundaryAt, subscriptionRef: sub?.ref ?? null, subscriptionValidUntil: sub?.validUntil ?? null };
  if (!sub) return { ...base, isExempt: false, reason: 'NO_SUBSCRIPTION' };
  if (!sub.eligible) return { ...base, isExempt: false, reason: 'SUBSCRIPTION_NOT_ELIGIBLE' };
  const covers = boundaryAt.getTime() >= sub.validFrom.getTime() && boundaryAt.getTime() <= sub.validUntil.getTime();
  return covers ? { ...base, isExempt: true, reason: 'SUBSCRIPTION_COVERS' } : { ...base, isExempt: false, reason: 'SUBSCRIPTION_NOT_COVERING_SCHEDULE' };
}
