import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { sanitizeError } from '../../utils/sensitive.js';

/**
 * Outbox state machine (see docs/architecture/infrastructure/OUTBOX.md):
 *
 *   insert ──> PENDING ──claim──> PUBLISHING ──markPublished──> PUBLISHED
 *                 ^                    │
 *                 │   markFailed       │ lease expires (publisher died)
 *                 └──(attempts left)───┤──> reclaimed (attempt_count + 1)
 *                                      └──(attempts exhausted)──> FAILED (kept for operators)
 *
 * All time comparisons use the DATABASE clock in UTC (UTC_TIMESTAMP(3)), so publishers on different
 * hosts cannot disagree about lease expiry. Rows are never deleted here (retention policy pending).
 */
const toInt = (v) => Number(v);
const microseconds = (ms) => Math.max(0, Math.round(ms)) * 1000;

export function createOutboxRepository() {
  return {
    /**
     * Insert an event in the CALLER'S transaction (`tx` is a Prisma transaction client).
     * The event is committed or rolled back together with the business write.
     */
    async insert(tx, envelope) {
      return tx.outboxEvent.create({
        data: {
          id: envelope.id,
          eventType: envelope.type,
          eventVersion: envelope.version,
          aggregateType: envelope.aggregate.type,
          aggregateId: envelope.aggregate.id,
          correlationId: envelope.correlationId ?? null,
          causationId: envelope.causationId ?? null,
          payload: envelope.payload,
          occurredAt: new Date(envelope.occurredAt),
        },
      });
    },

    /** Mark expired-lease rows whose attempts are used up as FAILED (so they are not retried forever). */
    async failExhausted(prisma, { maxAttempts }) {
      return prisma.$executeRaw`
        UPDATE outbox_events
           SET status = 'FAILED', claim_token = NULL, claimed_by = NULL, lease_expires_at = NULL,
               last_error = 'lease expired after max attempts', updated_at = UTC_TIMESTAMP(3)
         WHERE status = 'PUBLISHING' AND lease_expires_at <= UTC_TIMESTAMP(3) AND attempt_count >= ${maxAttempts}`;
    },

    /**
     * Atomically claim up to `limit` due events. SELECT ... FOR UPDATE SKIP LOCKED means concurrent
     * publishers never wait for or receive the same row; the lease makes a dead publisher's claim
     * recoverable once lease_expires_at passes.
     */
    async claimBatch(prisma, { publisherId, limit, leaseMs, maxAttempts }) {
      const safeLimit = Prisma.raw(String(Math.max(1, Math.min(500, Math.trunc(limit)))));
      const claimToken = randomUUID();
      const rows = await prisma.$transaction(async (tx) => {
        // Two index-friendly queries instead of one OR query: the PENDING scan walks idx_outbox_claim
        // in order (no filesort even with a large backlog); expired leases are rare and fill what is left.
        const due = await tx.$queryRaw`
          SELECT id FROM outbox_events
           WHERE status = 'PENDING' AND available_at <= UTC_TIMESTAMP(3)
           ORDER BY available_at, created_at
           LIMIT ${safeLimit}
           FOR UPDATE SKIP LOCKED`;
        if (due.length < Math.trunc(limit)) {
          const remaining = Prisma.raw(String(Math.trunc(limit) - due.length));
          const expired = await tx.$queryRaw`
            SELECT id FROM outbox_events
             WHERE status = 'PUBLISHING' AND lease_expires_at <= UTC_TIMESTAMP(3) AND attempt_count < ${maxAttempts}
             ORDER BY lease_expires_at
             LIMIT ${remaining}
             FOR UPDATE SKIP LOCKED`;
          due.push(...expired);
        }
        if (due.length === 0) return [];
        const ids = due.map((r) => r.id);
        await tx.$executeRaw`
          UPDATE outbox_events
             SET status = 'PUBLISHING', claimed_by = ${publisherId}, claim_token = ${claimToken},
                 claimed_at = UTC_TIMESTAMP(3),
                 lease_expires_at = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ${microseconds(leaseMs)} MICROSECOND),
                 attempt_count = attempt_count + 1, updated_at = UTC_TIMESTAMP(3)
           WHERE id IN (${Prisma.join(ids)})`;
        return tx.outboxEvent.findMany({ where: { id: { in: ids } }, orderBy: [{ availableAt: 'asc' }, { createdAt: 'asc' }] });
      });
      return rows.map((row) => ({ row, claimToken }));
    },

    /** Only the holder of the claim token may mark an event published. Returns false if the lease was lost. */
    async markPublished(prisma, id, claimToken) {
      const n = await prisma.$executeRaw`
        UPDATE outbox_events
           SET status = 'PUBLISHED', published_at = UTC_TIMESTAMP(3), claim_token = NULL, claimed_by = NULL,
               lease_expires_at = NULL, last_error = NULL, updated_at = UTC_TIMESTAMP(3)
         WHERE id = ${id} AND status = 'PUBLISHING' AND claim_token = ${claimToken}`;
      return toInt(n) === 1;
    },

    /** Release a claim after a failed publish: retry later (PENDING) or give up (FAILED) when attempts are used up. */
    async markFailed(prisma, id, claimToken, error, { retryDelayMs, maxAttempts }) {
      const message = sanitizeError(error, 500);
      const n = await prisma.$executeRaw`
        UPDATE outbox_events
           SET status = IF(attempt_count >= ${maxAttempts}, 'FAILED', 'PENDING'),
               available_at = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ${microseconds(retryDelayMs)} MICROSECOND),
               claim_token = NULL, claimed_by = NULL, lease_expires_at = NULL,
               last_error = ${message}, updated_at = UTC_TIMESTAMP(3)
         WHERE id = ${id} AND status = 'PUBLISHING' AND claim_token = ${claimToken}`;
      return toInt(n) === 1;
    },

    /** Operator action: put a FAILED event back in the queue with a fresh attempt budget. */
    async retryFailed(prisma, id) {
      const n = await prisma.$executeRaw`
        UPDATE outbox_events
           SET status = 'PENDING', attempt_count = 0, available_at = UTC_TIMESTAMP(3), last_error = NULL,
               updated_at = UTC_TIMESTAMP(3)
         WHERE id = ${id} AND status = 'FAILED'`;
      return toInt(n) === 1;
    },

    /** Counts and publication lag (age of the oldest event not yet published), from the DB clock. */
    async stats(prisma) {
      const byStatus = await prisma.$queryRaw`SELECT status, COUNT(*) AS n FROM outbox_events GROUP BY status`;
      const lag = await prisma.$queryRaw`
        SELECT TIMESTAMPDIFF(MICROSECOND, MIN(created_at), UTC_TIMESTAMP(3)) AS lag_us
          FROM outbox_events WHERE status IN ('PENDING', 'PUBLISHING')`;
      const counts = { PENDING: 0, PUBLISHING: 0, PUBLISHED: 0, FAILED: 0 };
      for (const r of byStatus) counts[r.status] = toInt(r.n);
      const lagUs = lag[0]?.lag_us;
      return { counts, oldestUnpublishedLagMs: lagUs === null || lagUs === undefined ? 0 : Math.round(toInt(lagUs) / 1000) };
    },
  };
}
