import { z } from 'zod';
import { findSensitivePaths } from '../../utils/sensitive.js';

/** Common envelope carried by every domain event (outbox row -> queue job -> consumer). */
export const eventEnvelopeSchema = z.object({
  id: z.uuid(),
  type: z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/, 'e.g. booking.confirmed'),
  version: z.number().int().min(1).max(32767),
  aggregate: z.object({ type: z.string().min(1).max(80), id: z.string().min(1).max(64) }),
  occurredAt: z.iso.datetime(),
  correlationId: z.string().max(64).nullish(),
  causationId: z.string().max(64).nullish(),
  payload: z.record(z.string(), z.unknown()),
});

export class EventValidationError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'EventValidationError';
    this.details = details;
  }
}

/**
 * Versioned event contracts. Modules register the events they own at bootstrap:
 *   registry.define({ type: 'booking.confirmed', version: 1, payload: z.object({...}) })
 * A new payload shape is a NEW version; old versions stay registered while old events may exist.
 * Phase 02 registers no business events.
 */
export function createEventRegistry() {
  const contracts = new Map();
  const key = (type, version) => `${type}@${version}`;

  return {
    define({ type, version, payload }) {
      if (!payload?.safeParse) throw new Error(`event ${type}@${version}: payload must be a Zod schema`);
      if (contracts.has(key(type, version))) throw new Error(`event ${type}@${version} already defined`);
      contracts.set(key(type, version), { type, version, payload });
    },
    has: (type, version) => contracts.has(key(type, version)),
    /** Validate envelope + payload against the registered contract. Returns the parsed envelope. */
    validate(input) {
      const env = eventEnvelopeSchema.safeParse(input);
      if (!env.success) throw new EventValidationError('invalid event envelope', env.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
      const contract = contracts.get(key(env.data.type, env.data.version));
      if (!contract) throw new EventValidationError(`unknown event contract ${env.data.type}@${env.data.version}`);
      const body = contract.payload.safeParse(env.data.payload);
      if (!body.success) throw new EventValidationError('invalid event payload', body.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
      const sensitive = findSensitivePaths(body.data);
      if (sensitive.length) throw new EventValidationError('event payload contains sensitive fields', sensitive.map((path) => ({ path })));
      return { ...env.data, payload: body.data };
    },
  };
}
