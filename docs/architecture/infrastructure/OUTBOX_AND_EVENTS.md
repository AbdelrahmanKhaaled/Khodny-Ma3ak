# Transactional Outbox, Event Bus and Delivery Guarantees

## Why
MySQL and Valkey cannot commit atomically together. Writing the event to MySQL **in the same transaction** as the business change guarantees "no change without event, no event without change". A separate publisher moves committed events to the queue.

## Flow
```
service tx:  business writes + outbox INSERT (PENDING)      -- one MySQL transaction (bus.publish(tx, event))
publisher :  claim batch (SKIP LOCKED, lease) -> queue.add(jobId = event id) -> mark PUBLISHED
worker    :  BullMQ job -> bus.dispatch -> for each consumer: tx { INSERT processed_events; handler writes } 
```
Code: `infrastructure/events/{event.registry,event-bus,outbox.repository,outbox.publisher,processed-event.repository}.js`, wiring in `workers/runtime.js`.

## Outbox state machine
```
            insert                claim (lease)             markPublished (claim token)
(business tx) ──> PENDING ───────────────> PUBLISHING ───────────────────────────────> PUBLISHED
                    ^  ^                      │   │
                    │  └── markFailed ────────┘   │ lease expires (publisher died)
                    │   (attempts left,            ├─ attempts left  -> claimed again, attempt_count + 1
                    │    available_at = now+backoff)└─ attempts used up -> FAILED
                    └──────── retryFailed (operator) ──────────────────── FAILED
```
- Claim: two statements in one short transaction, `SELECT ... WHERE status='PENDING' AND available_at <= now ORDER BY available_at, created_at LIMIT n FOR UPDATE SKIP LOCKED` (index order, no filesort) and, if the batch is not full, the same for `PUBLISHING` rows whose lease expired and attempts remain; then `UPDATE` to `PUBLISHING` with a fresh `claim_token`, `lease_expires_at = DB now + OUTBOX_LEASE_MS`, `attempt_count + 1`, in one short transaction. Concurrent publishers never block on or receive the same row (SKIP LOCKED can make one claim fewer than `limit` in a round; the next poll gets the rest).
- Every later transition is conditional on `claim_token`, so a publisher that lost its lease cannot overwrite the new owner's state.
- Retry: `available_at = now + min(OUTBOX_BACKOFF_MAX_MS, OUTBOX_BACKOFF_BASE_MS * 2^(attempt-1))` with +-20% jitter; at most `OUTBOX_MAX_ATTEMPTS` (default 10), then `FAILED` (kept, logged at error level, needs an operator: fix cause, `retryFailed(id)`).
- `last_error` is sanitised (URLs, credentials, `password=`/`token:` values removed, 500 chars).
- Observability: each cycle logs `outboxLagMs` (age of the oldest unpublished event, DB clock) and counts per status; per event: `eventId`, `eventType`, `correlationId`, `attempt`.
- **No pruning**: no code deletes outbox rows. Retention is a pending decision (MIGRATION_PROPOSAL.md).
- Time: all lease/retry comparisons use `UTC_TIMESTAMP(3)` of the database, not publisher clocks.

## Delivery guarantees (honest version)
**At-least-once, never exactly-once.** Failure windows and what covers them:
| Failure | Outcome |
|---|---|
| Business tx rolls back | event never exists (same transaction) |
| Valkey down / `queue.add` throws | event stays in MySQL, retried with backoff, bounded by max attempts, then FAILED (visible, not lost) |
| Publisher dies after `queue.add`, before `markPublished` | lease expires, another publisher re-adds the **same jobId**: BullMQ ignores the duplicate while the job exists; if it was already removed, the consumer's `processed_events` marker stops a second effect |
| Two publishers race | SKIP LOCKED + claim token |
| Worker dies mid-job | BullMQ marks the job stalled and re-runs it; same deduplication |
| Consumer throws | job retries (exponential, `QUEUE_JOB_ATTEMPTS`); consumers already finished are skipped via their marker; after exhaustion the job stays in BullMQ's failed set (kept 14 d) |
| Valkey loses queue data (misconfigured eviction, no persistence) | outbox rows already `PUBLISHED` are not re-sent automatically; this is why the queue server needs `noeviction` + persistence, and why `PUBLISHED` rows are kept (a replay tool can re-publish a time range; not built yet) |
Ordering: events of one aggregate are published roughly in creation order but **delivery order is not guaranteed** (retries, concurrency). Consumers must tolerate reordering (use state checks/versions in their own tables).

## Event contracts (`event.registry.js`)
Envelope: `id` (uuid), `type` (`module.event_name`), `version` (int), `aggregate {type, id}`, `occurredAt` (ISO), optional `correlationId`/`causationId`, `payload`. A module registers contracts at bootstrap with a Zod payload schema; a payload change is a **new version** (old ones stay registered). Validation runs at publish (before the outbox insert) and at dispatch. Payloads containing key names like `password`, `token`, `secret`, `authorization`, `otp`, `qr*`, `credential`, `card number`, `storage key` are rejected, so credentials, QR tokens and private documents cannot enter the outbox. Put ids, not data: consumers load what they need through public services.
Phase 02 registers **no** business events.

## Consumers and deduplication
`bus.subscribe({ consumer: 'module.action', type, handler, mode })`.
- `transactional` (default, MySQL side effects): marker `INSERT (event_id, consumer)` and the handler's writes share **one transaction** (`handler(envelope, { tx })`). Crash/exception => both roll back, the retry re-runs. Concurrent duplicate deliveries serialise on the unique index; the loser sees a duplicate and skips.
- `external` (push, SMS, payment provider): cannot be atomic with MySQL. Order is check marker -> side effect -> insert marker. A crash between the last two repeats the effect, so **the provider call must carry `idempotencyKey = "<eventId>:<consumer>"` and the provider must deduplicate on it**; where a provider cannot, accept possible duplicates or design the effect as "ensure state" instead of "do action".
- Unknown/invalid events fail the job as `UnrecoverableError` (no pointless retries, kept in failed set).
Module boundaries: a consumer is owned by the module that reacts; it may use its own repository and other modules' **public service interfaces** only. The bus never exposes another module's repository.
