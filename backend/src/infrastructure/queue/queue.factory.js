import { Queue, Worker, QueueEvents } from 'bullmq';
import { defaultJobOptions } from './queues.js';

/**
 * Thin factories so every queue/worker is created with the same prefix, retry policy and
 * observability hooks. Producers (API) and consumers (worker process) get DIFFERENT connection
 * options from the Valkey manager: producers fail fast, workers use blocking commands.
 */
export function createQueue(name, { env, connection, logger }) {
  const queue = new Queue(name, { connection, prefix: env.QUEUE_PREFIX, defaultJobOptions: defaultJobOptions(env) });
  queue.on('error', (err) => logger.warn({ queue: name, reason: err.message }, 'queue error'));
  return queue;
}

export function createQueueEvents(name, { env, connection, logger }) {
  const events = new QueueEvents(name, { connection, prefix: env.QUEUE_PREFIX });
  events.on('error', (err) => logger.warn({ queue: name, reason: err.message }, 'queue events error'));
  return events;
}

/**
 * Create a worker with structured lifecycle logging.
 * `processor(job)` must be idempotent: BullMQ is at-least-once (stalled jobs are re-run).
 */
export function createWorker(name, processor, { env, connection, logger, concurrency = env.WORKER_CONCURRENCY }) {
  const worker = new Worker(name, processor, {
    connection,
    prefix: env.QUEUE_PREFIX,
    concurrency,
    autorun: true,
  });
  worker.on('error', (err) => logger.error({ queue: name, reason: err.message }, 'worker error'));
  worker.on('completed', (job) => logger.debug({ queue: name, jobId: job.id, attempt: job.attemptsMade }, 'job completed'));
  worker.on('failed', (job, err) => {
    const attempts = job?.opts?.attempts ?? 1;
    const exhausted = job ? job.attemptsMade >= attempts || err?.name === 'UnrecoverableError' : true;
    logger[exhausted ? 'error' : 'warn'](
      { queue: name, jobId: job?.id, eventId: job?.data?.id, attempt: job?.attemptsMade, maxAttempts: attempts, reason: err?.message?.slice(0, 300) },
      exhausted ? 'job failed permanently (kept in failed set)' : 'job failed, will retry',
    );
  });
  worker.on('stalled', (jobId) => logger.warn({ queue: name, jobId }, 'job stalled, will be re-run'));
  return worker;
}
