import { randomUUID } from 'node:crypto';

/** Exponential backoff with +-20% jitter, capped. attempt is 1-based. */
export function computeBackoffMs(attempt, { baseMs, maxMs }, random = Math.random) {
  const raw = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return Math.round(raw * (0.8 + random() * 0.4));
}

/** Rebuild the public event envelope from an outbox row. */
export function rowToEnvelope(row) {
  return {
    id: row.id,
    type: row.eventType,
    version: row.eventVersion,
    aggregate: { type: row.aggregateType, id: row.aggregateId },
    occurredAt: row.occurredAt.toISOString(),
    correlationId: row.correlationId,
    causationId: row.causationId,
    payload: row.payload,
  };
}

/**
 * Outbox publisher: DB -> queue, AT-LEAST-ONCE.
 *
 * MySQL and Valkey cannot share a transaction, so there are two failure windows:
 *  1. Queue add fails                      -> event stays in the outbox and is retried with backoff.
 *  2. Queue add succeeds, process dies before markPublished
 *                                          -> lease expires, event is claimed again and re-added; the
 *                                             deterministic jobId (= event id) makes BullMQ ignore the
 *                                             duplicate while the job still exists, and consumers dedupe
 *                                             through processed_events if it was already removed.
 * Multiple publisher instances are safe (SKIP LOCKED claims + claim token on every state change).
 */
export function createOutboxPublisher({ prisma, repository, getQueue, env, logger, publisherId = `pub-${process.pid}-${randomUUID().slice(0, 8)}` }) {
  let timer = null;
  let running = false;
  let inFlight = Promise.resolve();
  const settings = { baseMs: env.OUTBOX_BACKOFF_BASE_MS, maxMs: env.OUTBOX_BACKOFF_MAX_MS };

  async function publishOnce() {
    const maxAttempts = env.OUTBOX_MAX_ATTEMPTS;
    const exhausted = await repository.failExhausted(prisma, { maxAttempts });
    if (Number(exhausted) > 0) logger.error({ count: Number(exhausted) }, 'outbox events failed permanently after lease expiry');

    const claimed = await repository.claimBatch(prisma, { publisherId, limit: env.OUTBOX_BATCH_SIZE, leaseMs: env.OUTBOX_LEASE_MS, maxAttempts });
    let published = 0;
    for (const { row, claimToken } of claimed) {
      const envelope = rowToEnvelope(row);
      const log = logger.child({ eventId: row.id, eventType: row.eventType, correlationId: row.correlationId ?? undefined });
      try {
        await getQueue().add(row.eventType, envelope, { jobId: row.id });
        const ok = await repository.markPublished(prisma, row.id, claimToken);
        if (ok) published += 1;
        else log.warn('outbox lease lost before marking published; event may be re-published (deduplicated downstream)');
        log.debug({ attempt: row.attemptCount }, 'outbox event published');
      } catch (err) {
        const retryDelayMs = computeBackoffMs(row.attemptCount, settings);
        await repository.markFailed(prisma, row.id, claimToken, err, { retryDelayMs, maxAttempts });
        log.warn({ attempt: row.attemptCount, maxAttempts, retryInMs: retryDelayMs, reason: err.message }, 'outbox publish failed, will retry');
      }
    }
    return { claimed: claimed.length, published };
  }

  async function tick() {
    if (running) return;
    running = true;
    try {
      let result;
      do {
        result = await publishOnce();
      } while (result.claimed >= env.OUTBOX_BATCH_SIZE && timer); // drain backlog without waiting
      const stats = await repository.stats(prisma);
      if (stats.counts.PENDING + stats.counts.PUBLISHING + stats.counts.FAILED > 0) {
        logger.info({ outboxLagMs: stats.oldestUnpublishedLagMs, ...stats.counts }, 'outbox status');
      }
    } catch (err) {
      logger.error({ reason: err.message }, 'outbox publisher cycle failed');
    } finally {
      running = false;
    }
  }

  return {
    publisherId,
    publishOnce,
    start() {
      if (timer) return;
      timer = setInterval(() => { inFlight = tick(); }, env.OUTBOX_POLL_INTERVAL_MS);
      inFlight = tick();
      logger.info({ publisherId, pollMs: env.OUTBOX_POLL_INTERVAL_MS }, 'outbox publisher started');
    },
    /** Stop polling and wait for the cycle in progress (graceful shutdown). */
    async stop() {
      if (timer) clearInterval(timer);
      timer = null;
      await inFlight;
      logger.info({ publisherId }, 'outbox publisher stopped');
    },
  };
}
