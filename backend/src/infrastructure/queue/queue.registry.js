import { createQueue, createQueueEvents, createWorker } from './queue.factory.js';

/**
 * Owns every Queue / Worker / QueueEvents instance of a process so shutdown is one call and
 * nothing is created twice. Producers and workers are created with different connections.
 */
export function createQueueRegistry({ env, valkey, logger }) {
  const queues = new Map();
  const workers = new Map();
  const events = new Map();

  return {
    /** Producer-side queue (API / outbox publisher). */
    queue(name) {
      if (!queues.has(name)) {
        queues.set(name, createQueue(name, { env, logger, connection: valkey.bullConnection('queue') }));
      }
      return queues.get(name);
    },
    /** Consumer-side worker. One per queue per process. */
    registerWorker(name, processor, options = {}) {
      if (workers.has(name)) throw new Error(`worker for queue "${name}" already registered`);
      const worker = createWorker(name, processor, { env, logger, connection: valkey.bullConnection('worker'), ...options });
      workers.set(name, worker);
      return worker;
    },
    queueEvents(name) {
      if (!events.has(name)) {
        events.set(name, createQueueEvents(name, { env, logger, connection: valkey.bullConnection('queue') }));
      }
      return events.get(name);
    },
    /** Waits for in-flight jobs to finish (worker.close), then closes producers. */
    async close() {
      await Promise.allSettled(Array.from(workers.values()).map((w) => w.close()));
      await Promise.allSettled(Array.from(events.values()).map((e) => e.close()));
      await Promise.allSettled(Array.from(queues.values()).map((q) => q.close()));
      workers.clear();
      events.clear();
      queues.clear();
    },
  };
}
