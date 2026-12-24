/**
 * Infrastructure queue catalogue. Only queues that infrastructure itself needs are defined.
 * Business queues (notifications, payments, ...) are added by their modules when implemented,
 * by extending this catalogue and registering a processor; nothing else here changes.
 */
export const QUEUE_NAMES = Object.freeze({
  /** Target of the outbox publisher: one job per domain event, jobId = event id. */
  DOMAIN_EVENTS: 'domain-events',
});

/** Default job options: bounded retries, exponential backoff, bounded retention. */
export function defaultJobOptions(env) {
  return {
    attempts: env.QUEUE_JOB_ATTEMPTS,
    backoff: { type: 'exponential', delay: env.QUEUE_BACKOFF_MS },
    removeOnComplete: { age: env.QUEUE_KEEP_COMPLETED_SECONDS, count: env.QUEUE_KEEP_COMPLETED_COUNT },
    // Failed jobs are kept for inspection/replay; never silently dropped sooner than configured.
    removeOnFail: { age: env.QUEUE_KEEP_FAILED_SECONDS, count: env.QUEUE_KEEP_FAILED_COUNT },
  };
}
