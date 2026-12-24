# Idempotency Foundation

Code: `src/infrastructure/idempotency/idempotency.service.js` (core), `src/middlewares/idempotency.middleware.js` (`idempotent()` HTTP adapter), table `idempotency_keys`.

**Not mounted on any route in Phase 02.** Public mutations wait for authentication; the real-service tests use a test-only fixture route with a fake session.

## Contract for a mutating endpoint
1. Client sends `Idempotency-Key: <16-160 chars: letters digits . _ : ->` (generate a UUID per user intent; reuse it only to retry the same request).
2. The **actor comes from the server-side session** (`req.auth.userId`). The adapter never reads an actor from headers or body; missing session = 401.
3. Fingerprint = SHA-256 of canonical JSON (sorted keys) of `{ method, operation, params, query, body }`. Credentials and the actor id are never part of it and never stored.
4. Scope = unique `(actor_id, operation, request_key)` in MySQL.
5. The handler writes **only through the `tx` it receives**; the completion record is written in that same transaction.

## Lifecycle
```
new key ──insert IN_PROGRESS (lock lease)──> run(tx) + mark COMPLETED (same tx) ──> response stored
same key, COMPLETED, same fingerprint  -> replay stored response (header Idempotency-Replayed: true)
same key, different fingerprint        -> 422 IDEMPOTENCY_KEY_REUSED (nothing executes)
same key, IN_PROGRESS, lease live       -> 409 IDEMPOTENCY_IN_PROGRESS + Retry-After
same key, IN_PROGRESS, lease expired    -> takeover (new lock token, attempt_count + 1): crashed/abandoned operation recovered
handler throws                          -> business tx rolled back, key row deleted, client may retry
stale owner (lost lease) tries to commit-> completion UPDATE matches 0 rows (token mismatch) -> its tx rolls back (409 IDEMPOTENCY_LOCK_LOST)
expired record (expires_at passed)      -> treated as a new key
```
Why a takeover is safe: a business transaction that committed also committed `COMPLETED` (same transaction), so an `IN_PROGRESS` row with an expired lease means the effects were not committed. The lock must be longer than the longest handler (`IDEMPOTENCY_LOCK_MS`, default 30 s, also the interactive-transaction timeout), otherwise two executions can overlap; the loser is rolled back by the token check and the **business unique constraints remain the final guard** against duplicate bookings, commissions or ledger entries.

### Crash analysis (verified with hard-killed child processes, real MySQL)
| Crash point | State left behind | Retry outcome |
|---|---|---|
| before the key row is inserted | nothing | runs normally |
| **inside** the business transaction (killed while `tx` is open) | MySQL rolls back the whole transaction when the connection drops: no business row, no completion; `IN_PROGRESS` row with a lease remains | `409 IN_PROGRESS` until the lease expires, then takeover; effect applied exactly once |
| **after commit, before the HTTP response** | business write **and** `COMPLETED` + stored response are in the same committed transaction | replay of the stored response; the mutation does **not** run again |
| two live executors (lease expired while the first is slow) | the transaction timeout is shorter than the lease (`lock - min(5 s, lock/3)`), so the first ends before takeover; if it still races, the completion `UPDATE ... WHERE lock_token = <mine>` fails for the stale one and it rolls back | at most one commit; unique business constraints remain the last guard |
There is no window in which the business change is committed without the completion record, because they are one transaction; the `IN_PROGRESS` insert is deliberately a separate, earlier commit (it must be visible to concurrent duplicates).

## Identifier normalisation and collation (Phase 03 review)
The columns use `utf8mb4_unicode_ci`: case-insensitive, accent-insensitive and PAD SPACE (`'a' = 'A' = 'a '`). To keep the database's notion of "same key" identical to ours:
- `Idempotency-Key`: ASCII only `[A-Za-z0-9._:-]`, 16-160 chars, **lower-cased** before storage, so `ABC...` and `abc...` are the same key (replay), and Unicode/fullwidth/space-containing keys are refused (400). (HTTP clients cannot send non-Latin-1 header bytes anyway; the service still rejects them.)
- `actorId`: server-issued id, ASCII `[A-Za-z0-9-]`, max 64, lower-cased.
- `operation`: code constant, lower-case `[a-z0-9_.-]`, max 100.
- Request bodies are fingerprinted byte-exactly (after canonical key ordering): NFC and NFD spellings of the same text are **different** requests, so a reused key gives 422 instead of a silent replay.
Regression tests: `tests/unit/identity.test.js` (identifier rules) and `tests/real/rbac-masterdata.real.test.js` (mixed-case replay, NFC/NFD conflict).

## Where it is mounted (Phase 03)
`PATCH /admin/users/:id/status`, `PUT|DELETE /admin/users/:userId/roles/:roleCode`, `POST|PATCH /admin/master-data/...`. Each handler writes the business change, its audit row and its outbox event through the same `tx` that completes the idempotency record. Not mounted on `/auth/*` (responses are credentials).

## Isolation level (Phase 03b finding)
The business transaction started by `execute()` runs at **READ COMMITTED**. Handlers typically lock a row (`SELECT ... FOR UPDATE`) and then read related rows with ordinary queries; under InnoDB's default REPEATABLE READ those reads use the snapshot taken at the first read of the transaction and can miss changes committed by the transaction that held the lock. This let two reviewers both pass the same `expectedVersion` check in a test; with READ COMMITTED exactly one wins (regression test). Uniqueness constraints and row locks remain the hard guarantees. Binary uploads fingerprint the SHA-256 of the body (`fingerprintBody` option) instead of the bytes.

## Safe response storage
Only `{ message, data }` of a 2xx result is stored (JSON, <= 64 KB). A response containing key names such as `password`, `token`, `authorization`, `otp`, `qr*`, `secret`, `credential`, `card number` is **refused and the transaction rolled back** (programming error caught in tests, nothing sensitive persisted). Error responses are not stored.

## Operations and retention
`IDEMPOTENCY_TTL_HOURS` (default 48) sets `expires_at`; `deleteExpired()` exists but is **not scheduled** (retention policy pending, see MIGRATION_PROPOSAL.md). Financial operations (wallet debit/credit, commission, payment webhooks) additionally use their own **business operation keys** with unique constraints (`wallet_ledger_entries.operation_key`, `booking_commissions.operation_key`, `payment_events (provider, provider_event_id)`), independent of this table.
Keys are compared case-insensitively (lower-cased; MySQL collation is case-insensitive).
