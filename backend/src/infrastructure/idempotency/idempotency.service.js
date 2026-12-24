import { createHash, randomUUID } from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';
import { findSensitivePaths } from '../../utils/sensitive.js';

/**
 * Identifier rules. The columns use utf8mb4_unicode_ci, which is case-insensitive, accent-insensitive and
 * PAD SPACE ('a' = 'A' = 'a '). To make uniqueness predictable we only accept ASCII without spaces and
 * lower-case the client key before storing it, so the database comparison and ours always agree.
 */
export const KEY_PATTERN = /^[A-Za-z0-9._:-]{16,160}$/;
const ACTOR_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const OPERATION_PATTERN = /^[a-z][a-z0-9_.-]{0,99}$/;
const MAX_RESPONSE_BYTES = 64 * 1024;
const isUnique = (err) => err?.code === 'P2002';

/** Deterministic JSON: object keys sorted recursively, undefined dropped. */
export function canonicalize(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(',')}}`;
}

/** SHA-256 over the canonical request description. Never include credentials or the actor id here. */
export function fingerprintRequest({ method, operation, params, query, body }) {
  return createHash('sha256').update(canonicalize({ method: String(method).toUpperCase(), operation, params, query, body })).digest('hex');
}

/**
 * Idempotency service (infrastructure, reusable by every module).
 *
 * Scope: (actorId, operation, key) is UNIQUE in the database. actorId must come from the
 * authenticated session on the server, never from client input.
 *
 * Lifecycle (docs/architecture/infrastructure/IDEMPOTENCY.md):
 *   acquire  -> insert IN_PROGRESS with lock lease           (new key)
 *   replay   -> COMPLETED + same fingerprint                 (stored response returned)
 *   conflict -> same key, different fingerprint              (422 IDEMPOTENCY_KEY_REUSED)
 *   busy     -> IN_PROGRESS with a live lease                (409 IDEMPOTENCY_IN_PROGRESS)
 *   takeover -> IN_PROGRESS with an expired lease            (crashed/abandoned: new lock token)
 *   complete -> in the SAME transaction as the business write: IN_PROGRESS -> COMPLETED, conditional on
 *               the lock token, so a stale worker that lost its lease rolls back instead of committing.
 *   release  -> handler threw: business tx already rolled back, row deleted so the client can retry.
 *
 * The unique constraints on the business tables remain the final guard against duplicate bookings
 * or financial postings; this layer prevents duplicate execution and replays the first response.
 */
export function createIdempotencyService({ prisma, env, logger, now = () => new Date() }) {
  const ttlMs = env.IDEMPOTENCY_TTL_HOURS * 3600_000;
  const lockMs = env.IDEMPOTENCY_LOCK_MS;

  async function acquire(scope, fingerprint) {
    for (let i = 0; i < 4; i += 1) {
      const t = now();
      const lockToken = randomUUID();
      try {
        const row = await prisma.idempotencyKey.create({
          data: {
            ...scope,
            requestFingerprint: fingerprint,
            lockToken,
            lockedUntil: new Date(t.getTime() + lockMs),
            expiresAt: new Date(t.getTime() + ttlMs),
          },
        });
        return { kind: 'acquired', id: row.id, lockToken };
      } catch (err) {
        if (!isUnique(err)) throw err;
      }

      const existing = await prisma.idempotencyKey.findUnique({ where: { actorId_operation_requestKey: scope } });
      if (!existing) continue; // released between our insert and read: retry
      if (existing.requestFingerprint !== fingerprint) {
        logger.warn({ operation: scope.operation, actorId: scope.actorId }, 'idempotency key reused with different request');
        throw new ApiError(422, 'Idempotency-Key was already used with a different request', { code: 'IDEMPOTENCY_KEY_REUSED' });
      }
      if (existing.expiresAt <= t) {
        await prisma.idempotencyKey.deleteMany({ where: { id: existing.id, expiresAt: { lte: t } } });
        continue;
      }
      if (existing.status === 'COMPLETED') {
        return { kind: 'replay', status: existing.responseStatus, body: existing.responseBody };
      }
      if (existing.lockedUntil && existing.lockedUntil > t) {
        const retryAfter = Math.max(1, Math.ceil((existing.lockedUntil.getTime() - t.getTime()) / 1000));
        logger.info({ operation: scope.operation, actorId: scope.actorId }, 'idempotent request already in progress');
        throw new ApiError(409, 'A request with this Idempotency-Key is still being processed', { code: 'IDEMPOTENCY_IN_PROGRESS', details: [{ retryAfterSeconds: retryAfter }] });
      }
      // Abandoned operation: take over with a fresh lock, conditional on the old token.
      const taken = await prisma.idempotencyKey.updateMany({
        where: { id: existing.id, status: 'IN_PROGRESS', lockToken: existing.lockToken, lockedUntil: { lte: t } },
        data: { lockToken, lockedUntil: new Date(t.getTime() + lockMs), attemptCount: { increment: 1 } },
      });
      if (taken.count === 1) {
        logger.warn({ operation: scope.operation, actorId: scope.actorId, attempt: existing.attemptCount + 1 }, 'recovered abandoned idempotent operation');
        return { kind: 'acquired', id: existing.id, lockToken };
      }
    }
    throw new ApiError(409, 'Could not acquire idempotency lock, retry', { code: 'IDEMPOTENCY_IN_PROGRESS' });
  }

  function assertStorable(result) {
    if (!result || !Number.isInteger(result.status) || result.status < 200 || result.status > 299) {
      throw new Error('idempotent handler must return { status: 2xx, body }');
    }
    const sensitive = findSensitivePaths(result.body);
    if (sensitive.length) throw new Error(`idempotent response contains sensitive fields: ${sensitive.join(', ')}`);
    if (Buffer.byteLength(JSON.stringify(result.body ?? null)) > MAX_RESPONSE_BYTES) throw new Error('idempotent response too large to store');
  }

  return {
    /**
     * run(tx) performs the mutation with the given Prisma transaction client and returns { status, body }.
     * Everything it writes and the completion record commit atomically.
     */
    async execute({ actorId, operation, key, fingerprint, run }) {
      if (typeof actorId !== 'string' || !actorId) throw new Error('idempotency requires an authenticated actorId');
      if (!ACTOR_PATTERN.test(actorId)) throw new Error('idempotency actorId must be a server-issued id (ASCII letters, digits, -; max 64)');
      if (typeof operation !== 'string' || !OPERATION_PATTERN.test(operation)) throw new Error('idempotency operation must be lower-case ASCII (a-z0-9_.-), max 100');
      if (typeof key !== 'string' || !KEY_PATTERN.test(key)) throw ApiError.badRequest('Idempotency-Key must be 16-160 characters: letters, digits, . _ : -');
      const scope = { actorId: actorId.toLowerCase(), operation, requestKey: key.toLowerCase() };

      const acquired = await acquire(scope, fingerprint);
      if (acquired.kind === 'replay') return { replayed: true, status: acquired.status, body: acquired.body };

      try {
        const result = await prisma.$transaction(
          async (tx) => {
            const out = await run(tx);
            assertStorable(out);
            const done = await tx.idempotencyKey.updateMany({
              where: { id: acquired.id, lockToken: acquired.lockToken, status: 'IN_PROGRESS' },
              data: { status: 'COMPLETED', responseStatus: out.status, responseBody: out.body ?? null, completedAt: now(), lockToken: null, lockedUntil: null },
            });
            if (done.count !== 1) throw new ApiError(409, 'Idempotency lock was lost; request rolled back', { code: 'IDEMPOTENCY_LOCK_LOST' });
            return out;
          },
          // The transaction must end (commit or roll back) BEFORE the lock lease can be taken over, so the
          // original and a recovering attempt can never both be live: timeout < lease with a safety margin.
          // READ COMMITTED: handlers lock rows (SELECT ... FOR UPDATE) and then read them. Under InnoDB's default
          // REPEATABLE READ those later plain reads would see the snapshot taken at the first read of the
          // transaction, i.e. possibly data from BEFORE the concurrent writer that held the lock committed
          // (found in Phase 03b: two reviewers could both pass the version check). Uniqueness and row locks
          // remain the hard guarantees.
          { maxWait: 2000, timeout: Math.max(1000, lockMs - Math.min(5000, Math.floor(lockMs / 3))), isolationLevel: 'ReadCommitted' },
        );
        return { replayed: false, status: result.status, body: result.body };
      } catch (err) {
        // Business transaction rolled back: free the key so the client can retry safely.
        if (!(err instanceof ApiError && err.code === 'IDEMPOTENCY_LOCK_LOST')) {
          await prisma.idempotencyKey
            .deleteMany({ where: { id: acquired.id, lockToken: acquired.lockToken, status: 'IN_PROGRESS' } })
            .catch((e) => logger.warn({ reason: e.message }, 'failed to release idempotency key'));
        }
        throw err;
      }
    },

    /** Retention helper. NOT scheduled in Phase 02 (retention policy pending); callable by a future job. */
    async deleteExpired(limit = 1000) {
      const rows = await prisma.idempotencyKey.findMany({ where: { expiresAt: { lte: now() } }, select: { id: true }, take: limit });
      if (!rows.length) return 0;
      const res = await prisma.idempotencyKey.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
      return res.count;
    },
  };
}
