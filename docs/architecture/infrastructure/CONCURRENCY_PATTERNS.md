# Concurrency and Transaction Patterns (future integration contracts)

**Contracts only. No domain module is implemented in Phase 02.** Table/column names follow ERD V3 delta and are subject to its approval. General rules: one interactive Prisma transaction per business operation (`prisma.$transaction(async (tx) => ...)`), `tx` passed through public service methods, lock rows in a fixed order (trip_service -> booking -> wallet) to avoid deadlocks, retry on MySQL deadlock (error 1213/`P2034`) up to 3 times, no external calls inside the transaction, publish events with `bus.publish(tx, ...)` as the last step.

## 1. Atomic seat reservation (allocated at final booking confirmation)
```sql
-- inside the confirmation transaction
UPDATE trip_seat_capacity
   SET allocated_seats = allocated_seats + :n
 WHERE trip_service_id = :ts AND allocated_seats + :n <= total_seats;   -- affected rows must be 1, else "sold out"
INSERT INTO capacity_allocations (booking_id /* UNIQUE */, trip_service_id, seat_count, status) VALUES (...);
```
The conditional UPDATE is the lock and the check in one statement. The unique `booking_id` makes a retried confirmation fail instead of allocating twice.

## 2. Atomic weight + parcel reservation
Same pattern on `trip_cargo_capacity`, **both limits in one statement**:
`UPDATE ... SET allocated_weight_kg = allocated_weight_kg + :w, allocated_parcels = allocated_parcels + :p WHERE trip_service_id = :ts AND allocated_weight_kg + :w <= max_weight_kg AND allocated_parcels + :p <= max_parcels`. 0 rows => reject. Never read-then-write.

## 3. Wallet balance and ledger consistency
```
tx: SELECT id, balance FROM captain_wallets WHERE id = :w FOR UPDATE;
    INSERT wallet_ledger_entries (wallet_id, entry_type, amount_delta, balance_after = balance + delta, operation_key UNIQUE, source_type, source_id);
    UPDATE captain_wallets SET balance = balance + :delta, version = version + 1 WHERE id = :w;
```
Ledger is append-only (app DB role without UPDATE/DELETE); a duplicate `operation_key` aborts the transaction (idempotent). Corrections are compensating rows referencing `reversal_of_id`. `balance` must always equal the sum of deltas (nightly reconciliation job).

## 4. Full debt settlement
Invoice amount = debt at issue (`max(0, -balance)`); payment must equal the invoice amount (no partials, R-17). On verified payment, in one transaction: lock invoice, assert `status = OPEN` and amount match, mark paid, insert one ledger credit with `operation_key = 'debt-settlement:<invoice_id>'`, update balance. Debt that grows while the invoice is pending stays as new debt (DEC-B3: decision pending). Subscription purchases never touch the wallet.

## 5. Unique per-booking commission assessment
`booking_commissions.booking_id` UNIQUE + `operation_key = 'commission:<booking_id>'`. Created in the same transaction that completes the ride/shipment (the delivery QR consumption for shipments), together with the ledger debit (pattern 3) and the outbox events. A retry hits the unique key and becomes a no-op read.

## 6. Subscription eligibility checks
At **publication**: lock the captain's subscription row, compute eligibility with the boundary rule (DEC-B1 pending), insert `trip_commission_assessments` (+ acknowledgement when commission applies) in the publish transaction. At booking/completion read the stored snapshot, never re-evaluate against "now". Prevent overlapping subscriptions with a captain-row lock when activating one.

## 7. Payment webhook deduplication (provider pending, DEC-B9)
Verify signature first (no DB). Then `INSERT payment_events (provider, provider_event_id UNIQUE)`; duplicate key => 200 and stop. Process in a transaction: lock invoice, check amount/currency, mark paid, ledger credit with `operation_key = 'payment:<provider>:<event id>'`, outbox event. The webhook route is **not** behind the idempotency-key middleware (providers do not send our header); the provider event id is its idempotency key.

## 8. Atomic QR delivery verification
```
tx: SELECT ... FROM shipments WHERE id = :s FOR UPDATE;  -- status must allow delivery, captain must be the assigned one
    UPDATE delivery_challenges SET status='CONSUMED', consumed_at=NOW(3), consumed_by_captain_id=:c
     WHERE token_hash = :sha256(token) AND shipment_id = :s AND status='ACTIVE' AND expires_at > UTC_TIMESTAMP(3);  -- 0 rows => replay/expired/invalid
    UPDATE shipments SET status='DELIVERED', delivered_at=...;  -- + commission assessment (pattern 5) + outbox events
    INSERT delivery_attempts (...result='SUCCESS')           -- failures are inserted outside/after the rolled-back tx
```
Generation uses `crypto.randomBytes(32)`, only the SHA-256 hash is stored, one ACTIVE challenge per shipment (generated-column unique index). Rate-limit verification with a **fail-closed** limiter keyed by captain and shipment. Never log or place the token in events or idempotency responses. No admin path, no offline path.

## 9. Transactional outbox insertion
`await bus.publish(tx, { type, aggregate, payload })` inside the same `tx` as the business change, after the writes that must be visible to consumers. Do not publish from outside a transaction and never call the queue directly from a service.
