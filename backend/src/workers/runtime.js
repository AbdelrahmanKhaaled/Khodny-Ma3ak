import { createEventRegistry } from '../infrastructure/events/event.registry.js';
import { createEventBus } from '../infrastructure/events/event-bus.js';
import { createOutboxRepository } from '../infrastructure/events/outbox.repository.js';
import { createOutboxPublisher } from '../infrastructure/events/outbox.publisher.js';
import { createProcessedEventRepository } from '../infrastructure/events/processed-event.repository.js';
import { createQueueRegistry } from '../infrastructure/queue/queue.registry.js';
import { QUEUE_NAMES } from '../infrastructure/queue/queues.js';
import { eventModules } from './modules.js';

/**
 * Worker runtime: wires registry -> bus -> BullMQ worker (consumers) and the outbox publisher.
 * Separate from src/worker.js so it can be started and stopped in tests.
 *
 * Phase 02 registers NO business events or consumers (eventModules is empty). Modules plug in via
 * workers/modules.js: { name, registerEvents(registry), registerConsumers(bus) }.
 */
export async function startWorkerRuntime({ env, logger, prisma, valkey, modules = eventModules, publishOutbox = true }) {
  const registry = createEventRegistry();
  const outbox = createOutboxRepository();
  const processed = createProcessedEventRepository();
  const bus = createEventBus({ registry, outbox, processed, prisma, logger });
  for (const m of modules) m.registerEvents?.(registry);
  for (const m of modules) m.registerConsumers?.(bus);

  const queues = createQueueRegistry({ env, valkey, logger });
  queues.registerWorker(QUEUE_NAMES.DOMAIN_EVENTS, (job) => bus.dispatch(job.data));

  const publisher = createOutboxPublisher({
    prisma,
    repository: outbox,
    getQueue: () => queues.queue(QUEUE_NAMES.DOMAIN_EVENTS),
    env,
    logger,
  });
  if (publishOutbox) publisher.start();

  let stopping = null;
  return {
    registry,
    bus,
    queues,
    publisher,
    /** Stop taking new work, let in-flight jobs and the current publish cycle finish, close queues. */
    stop() {
      stopping ??= (async () => {
        await publisher.stop();
        await queues.close();
      })();
      return stopping;
    },
  };
}
