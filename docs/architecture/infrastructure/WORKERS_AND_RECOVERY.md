# Worker Execution and Failure Recovery

## Processes
| Process | Entry | Scripts | Responsibility |
|---|---|---|---|
| API | `src/server.js` | `npm run dev:api` / `npm run start:api` (aliases `dev`, `start`) | HTTP, rate limiting, readiness. Does **not** run the outbox publisher or consumers |
| Worker | `src/worker.js` | `npm run dev:worker` / `npm run start:worker` (alias `worker`) | outbox publisher + BullMQ consumers (`domain-events`) |
They share code and configuration but run independently: the API starts and serves `/health` with the worker stopped (and vice-versa). Run more than one worker only after reading the notes below; multiple publishers are safe (SKIP LOCKED + leases), consumers are safe (deduplicated).

Production: `NODE_ENV=production npm run start:api` and `... start:worker` under separate PM2 apps (see PRODUCTION_CHECKLIST). Nothing here launches or configures PM2.

## Worker startup (fail fast)
1. validate env (exit 1 with variable names only);
2. `SELECT 1` on MySQL, `PING` on the queue Valkey (bounded by `VALKEY_CONNECT_TIMEOUT_MS`), queue-server `maxmemory-policy` audit (warning only);
3. register contracts/consumers from `workers/modules.js` (empty in Phase 02), start the BullMQ worker, start the outbox publisher;
4. log `worker ready`. Any failure logs `worker failed to start` and exits 1 so the supervisor restarts with backoff.

## Graceful shutdown (SIGTERM / SIGINT)
Worker: stop the publisher timer and **wait for the cycle in progress** -> `worker.close()` waits for in-flight jobs -> close queues -> close Valkey -> disconnect MySQL, bounded by `SHUTDOWN_TIMEOUT_MS` (then exit 1). API: stop accepting, drain HTTP, close Valkey and MySQL. `unhandledRejection`/`uncaughtException` trigger the same path with exit code 1.
Verification status (Phase 02.1):
- **Linux signals verified**: in a disposable `node:24-slim` container (own container, removed afterwards) against the real Valkey 8.1.11 and Laragon MySQL, `server.js` and `worker.js` each started, logged ready, and exited with **code 0** after both `SIGTERM` and `SIGINT`, logging `shutdown started` / `shutdown complete`.
- Component-level drain is covered by real tests (queue `close()` waits for the running job, publisher `stop()` waits for the cycle, `runtime.stop()` idempotent).
- **Not verified**: draining an in-flight HTTP request or job through a *process* signal (only the component path is tested), and `SIGKILL` (cannot be handled; covered by the crash tests below).
- Windows cannot deliver POSIX signals to a child (`kill()` is a hard kill), which is exactly what the crash-recovery tests use to simulate crashes.

Crash/interruption tests (real child processes hard-killed): idempotent request killed inside the transaction, killed after commit before the response, and a publisher killed while holding claims; see IDEMPOTENCY.md and the matrix below.

Valkey outage/reconnect (verified live: container stopped and started while API and worker ran): `/readiness` 503 with `cache`/`queue` `down`, rate-limited routes `503 RATE_LIMIT_UNAVAILABLE`, `/health` 200; both processes stayed alive and reconnected on their own; `/readiness` returned to 200, rate limiting resumed, and an outbox event created during the outage was delivered afterwards. No connection URL appeared in logs.

## Failure recovery matrix
| Situation | Behaviour | Operator action |
|---|---|---|
| Valkey down (API) | `/readiness` 503 (if `VALKEY_REQUIRED`), API routes `503 RATE_LIMIT_UNAVAILABLE` (fail-closed), `/health` 200 | restore Valkey; no data lost |
| Valkey down (worker) | BullMQ/ioredis reconnect with backoff; publisher cycles fail and the events stay PENDING with backoff, bounded attempts | after long outages check for FAILED outbox rows |
| MySQL down | readiness 503; publisher cycles log errors and retry next poll; claimed rows return after lease expiry | restore MySQL |
| Worker crashes | outbox leases expire (`OUTBOX_LEASE_MS`, default 30 s) and another worker reclaims; BullMQ stalled jobs re-run | restart (PM2 does) |
| Poison event (invalid / unknown contract) | job fails `Unrecoverable`, kept in failed set | fix contract or discard job |
| Consumer bug | retries `QUEUE_JOB_ATTEMPTS` then failed set (14 d) | deploy fix, replay the failed job (BullMQ `retry`) — marker prevents double effects of consumers that already succeeded |
| Outbox row FAILED | logged at error level | fix cause, `outbox.retryFailed(id)` |
| Duplicate delivery | consumer marker skips | none |

## Log fields
`eventId`, `eventType`, `jobId`, `correlationId`, `attempt`, `maxAttempts`, `outboxLagMs`, status counts, `publisherId`; idempotency conflicts log `operation` + `actorId` (never keys or bodies). Request correlation ids come from `X-Request-Id`/generated ids and are copied into `outbox_events.correlation_id` when a service passes `req.id`.
