import { z } from 'zod';

export const CAPTAIN_EVENTS = Object.freeze({
  selectionsChanged: 'captain.selections_changed',
  compatibilityChanged: 'captain.compatibility_changed',
});

/** Ids and codes only: no names, phones, plates, document data. */
export function registerCaptainEvents(registry) {
  registry.define({ type: CAPTAIN_EVENTS.selectionsChanged, version: 1, payload: z.object({ captainId: z.string().max(64), kind: z.enum(['services', 'transport_methods']), codes: z.array(z.string().max(40)).max(20) }).strict() });
  registry.define({ type: CAPTAIN_EVENTS.compatibilityChanged, version: 1, payload: z.object({ transportMethodCode: z.string().max(40), serviceCode: z.string().max(40), isActive: z.boolean() }).strict() });
}
