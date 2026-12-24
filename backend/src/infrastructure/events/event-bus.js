import { randomUUID } from 'node:crypto';
import { UnrecoverableError } from 'bullmq';
import { EventValidationError } from './event.registry.js';

const CONSUMER_ID = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/;

/**
 * In-process event bus on top of the outbox.
 *
 *  publish(tx, event)  - validates the contract and inserts into the outbox in the CALLER'S transaction.
 *                        Nothing reaches the queue from here; the outbox publisher does that after commit.
 *  subscribe(...)      - a module registers a consumer for an event type at bootstrap.
 *  dispatch(envelope)  - used by the worker: validates, then runs every consumer of the type with
 *                        per-(event, consumer) deduplication.
 *
 * Module boundaries: a consumer lives in the module that owns the reaction and may use only its own
 * repositories plus other modules' PUBLIC services. The bus never hands out another module's internals.
 * Delivery is at-least-once: consumers must be idempotent; the processed_events marker enforces it.
 */
export function createEventBus({ registry, outbox, processed, prisma, logger }) {
  const consumers = new Map(); // type -> [{ id, mode, handler }]
  const consumerIds = new Set();

  return {
    async publish(tx, input) {
      const envelope = registry.validate({
        id: input.id ?? randomUUID(),
        type: input.type,
        version: input.version ?? 1,
        aggregate: input.aggregate,
        occurredAt: input.occurredAt ?? new Date().toISOString(),
        correlationId: input.correlationId ?? null,
        causationId: input.causationId ?? null,
        payload: input.payload ?? {},
      });
      await outbox.insert(tx, envelope);
      return envelope;
    },

    /**
     * mode 'transactional': handler(envelope, { tx }) - writes through tx, atomic with the marker.
     * mode 'external'     : handler(envelope, { idempotencyKey }) - provider-level idempotency required.
     */
    subscribe({ consumer, type, handler, mode = 'transactional' }) {
      if (!CONSUMER_ID.test(consumer) || consumer.length > 100) throw new Error(`invalid consumer id "${consumer}" (use module.action, lowercase)`);
      if (!['transactional', 'external'].includes(mode)) throw new Error(`invalid consumer mode "${mode}"`);
      if (consumerIds.has(`${consumer}|${type}`)) throw new Error(`consumer ${consumer} already subscribed to ${type}`);
      consumerIds.add(`${consumer}|${type}`);
      if (!consumers.has(type)) consumers.set(type, []);
      consumers.get(type).push({ consumer, mode, handler });
    },

    consumersFor: (type) => (consumers.get(type) ?? []).map((c) => c.consumer),

    async dispatch(input) {
      let envelope;
      try {
        envelope = registry.validate(input);
      } catch (err) {
        if (err instanceof EventValidationError) throw new UnrecoverableError(`${err.message}: ${JSON.stringify(err.details ?? [])}`);
        throw err;
      }
      const targets = consumers.get(envelope.type) ?? [];
      const log = logger.child({ eventId: envelope.id, eventType: envelope.type, correlationId: envelope.correlationId ?? undefined });
      const outcome = [];
      for (const { consumer, mode, handler } of targets) {
        const key = { eventId: envelope.id, consumer };
        const run =
          mode === 'transactional'
            ? processed.runOnce(prisma, key, (tx) => handler(envelope, { tx }))
            : processed.runExternal(prisma, key, (ctx) => handler(envelope, ctx));
        const res = await run; // a throw here fails the job -> BullMQ retries; finished consumers are skipped next time
        outcome.push({ consumer, status: res.status });
        log.debug({ consumer, status: res.status }, 'event consumer finished');
      }
      if (targets.length === 0) log.debug('no consumers registered for event');
      return outcome;
    },
  };
}
