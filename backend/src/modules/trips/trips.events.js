import { z } from 'zod';

/** Versioned trip events (outbox). Payloads carry ids, versions, codes and UTC times only: no personal data. */
export const TRIP_EVENTS = Object.freeze({
  draftCreated: 'trip.draft_created',
  draftUpdated: 'trip.draft_updated',
  assessed: 'trip.assessed',
  published: 'trip.published',
  rescheduled: 'trip.rescheduled',
  offerRevised: 'trip.offer_revised',
});

const id = z.string().max(64);
const code = z.string().max(40);
const iso = z.string().max(40);

export function registerTripEvents(registry) {
  const draft = z.object({ tripId: id, captainId: id, version: z.number().int() }).strict();
  registry.define({ type: TRIP_EVENTS.draftCreated, version: 1, payload: draft });
  registry.define({ type: TRIP_EVENTS.draftUpdated, version: 1, payload: draft });
  registry.define({ type: TRIP_EVENTS.assessed, version: 1, payload: z.object({ tripId: id, assessmentId: id, purpose: z.enum(['PUBLICATION', 'RESCHEDULE']), tripVersion: z.number().int(), publishable: z.boolean() }).strict() });
  const schedule = { tripId: id, captainId: id, version: z.number().int(), assessmentId: id, departureAt: iso, arrivalAt: iso, commissionExempt: z.boolean() };
  registry.define({ type: TRIP_EVENTS.published, version: 1, payload: z.object({ ...schedule, serviceCodes: z.array(code).max(3) }).strict() });
  registry.define({ type: TRIP_EVENTS.rescheduled, version: 1, payload: z.object(schedule).strict() });
  registry.define({ type: TRIP_EVENTS.offerRevised, version: 1, payload: z.object({ tripId: id, serviceCode: code, priceVersion: z.number().int(), version: z.number().int(), capacityChanged: z.boolean() }).strict() });
}
