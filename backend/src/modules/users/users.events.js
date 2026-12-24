import { z } from 'zod';

export const USER_EVENTS = Object.freeze({ registered: 'identity.user_registered', statusChanged: 'identity.user_status_changed' });

const status = z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']);

/** Payloads carry ids and states only: never phone numbers, emails, names or tokens. */
export function registerUserEvents(registry) {
  registry.define({ type: USER_EVENTS.registered, version: 1, payload: z.object({ userId: z.string().max(64), profile: z.enum(['customer', 'captain']), newIdentity: z.boolean() }).strict() });
  registry.define({ type: USER_EVENTS.statusChanged, version: 1, payload: z.object({ userId: z.string().max(64), from: status, to: status }).strict() });
}
