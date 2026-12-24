# Production Compatibility Checklist (Linux, no Docker required)

## Runtime
- [ ] Node.js **22.18+ or 24.11+ LTS** (`engines` in `backend/package.json`; Prisma 7.10 requires `^22.18 || ^24.11 || >=26`). Developed on 24.21.0.
- [ ] MySQL 8.0 (dev is 8.0.30), `utf8mb4`, InnoDB, dedicated DB user with least privilege. Migrations run with a separate privileged user; the app user has no `UPDATE`/`DELETE` on `wallet_ledger_entries`.
- [ ] Valkey (when introduced) bound to localhost or a private network, with auth.
- [ ] Process manager: **PM2** with two apps, `backend/src/server.js` (cluster only after the rate-limit store moves to Valkey) and `backend/src/worker.js`.
- [ ] **Nginx** reverse proxy with TLS; set `TRUST_PROXY=true` only behind it; forward `X-Request-Id`.

## Environment
- [ ] `NODE_ENV=production`, `DATABASE_URL` set (env validation fails fast otherwise), explicit `CORS_ALLOWED_ORIGINS` (no `*`), `SWAGGER_ENABLED` left off or protected.
- [ ] Secrets only from the process environment or a secret manager; `.env` never deployed from Git.
- [ ] `npm ci --omit=dev` then `npx prisma generate`; `npx prisma migrate deploy` (never `migrate dev` or `reset`). Prisma CLI is a devDependency, so run generate/migrate in the build or deploy step.

## Valkey, queues and workers (Phase 02)
- [ ] Valkey 8.x (or Redis >= 6.2) on Linux, private network, `requirepass`/ACL, TLS (`rediss://`) when not on loopback.
- [ ] **Queue server**: `maxmemory-policy noeviction`, `appendonly yes` + `appendfsync everysec` (+ RDB), memory alarms. Prefer a separate instance from the cache server (`VALKEY_QUEUE_URL` vs `VALKEY_CACHE_URL`); the cache may use `allkeys-lru`.
- [ ] `VALKEY_REQUIRED=true` (default in production), `RATE_LIMIT_STORE` not `memory` (enforced), `RATE_LIMIT_FAIL_MODE=closed`.
- [ ] `TRUST_PROXY` set to the real hop count/addresses; Nginx sets `X-Forwarded-For $remote_addr` (overwrite, not append). Blanket `true` is rejected.
- [ ] API and worker are **separate PM2 apps** (`start:api`, `start:worker`); worker restarts on exit with backoff; >= 1 worker running at all times (outbox lag alarm on `outboxLagMs`).
- [ ] Alerts: outbox rows in `FAILED`, BullMQ failed-set growth, stalled jobs, readiness 503, Valkey memory.
- [ ] Infrastructure migration (`outbox_events`, `processed_events`, `idempotency_keys`) approved and applied with `prisma migrate deploy`; retention policy approved before any pruning job exists.
- [x] SIGTERM/SIGINT exit code 0 verified on Linux (node:24 container) for API and worker; re-verify on the production OS image.
- [ ] MySQL session time zone: the app sets UTC per connection (`timezone: 'Z'`); other clients writing to these tables must also use UTC or explicit values.
- [ ] Valkey 8.x used in verification (8.1.11); keep staging on the same major version.

## Identity and authentication (Phase 03)
- [ ] `AUTH_JWT_SECRET` and `AUTH_HMAC_SECRET`: distinct, >= 48 random bytes each, from a secret manager; rotation plan (rotating the JWT secret signs everyone out within 15 min; rotating the HMAC secret invalidates refresh tokens and pending OTPs).
- [ ] `SMS_PROVIDER=disabled` until a provider is approved and its adapter reviewed (env validation refuses `console`/`memory` in production).
- [ ] OTP parameters (DEC-06) approved and set explicitly; `PHONE_ALLOWED_REGIONS` decided.
- [ ] Argon2id parameters benchmarked on the production CPU (target 0.2-0.5 s); keep at or above OWASP minimum.
- [ ] Identity migration approved and applied with `prisma migrate deploy`; `prisma db seed` run; first admin created with `scripts/create-admin.mjs` from an operator shell (password not stored anywhere); no other bootstrap path.
- [ ] App DB user has no `UPDATE`/`DELETE` on `audit_logs` (append-only enforced at the database too).
- [ ] TLS everywhere (refresh tokens are bearer credentials); `TRUST_PROXY` correct so per-IP auth limits see real client IPs.
- [ ] Alerts on `auth.refresh_reuse_detected`, `auth.admin_locked`, spikes of `auth.otp_verify_failed` / `OTP_SEND_LIMIT`.
- [ ] Retention for `otp_challenges`, `user_sessions`, `refresh_tokens`, `audit_logs` decided (DEC-B13); nothing is pruned automatically.

## Captains, documents, verification (Phase 03b)
- [x] Phase 03b migration applied to **development** with `migrate deploy` (2026-12-23). Production: apply the committed migration with `migrate deploy` only.
- [ ] Requirement policies approved (DEC-12/B8/B12) and activated by a SUPER_ADMIN; compatibility matrix approved (DEC-20). Until then verification/eligibility fail closed (expected).
- [ ] `DOCUMENT_ENCRYPTION_KEY` (32 random bytes) from a secret manager, backed up separately from the data (losing it makes every document unreadable); key-rotation procedure (new key id + keyring for old ids) documented before first rotation.
- [ ] `PRIVATE_STORAGE_DIR` on encrypted, backed-up storage outside every web root, owned by the service user (`0700`); or an S3-compatible private bucket adapter (no public ACLs/URLs) with server-side encryption.
- [ ] Nginx: `client_max_body_size` >= `DOCUMENT_MAX_BYTES` only on the upload route; never serve the storage directory.
- [ ] Malware scanning integrated and approval blocked on `INFECTED` (DEC-B16) before real identity documents are accepted; until then reviewers open files in a sandboxed viewer.
- [ ] Periodic manual run of `scripts/storage-orphans.mjs` (dry run) with alerting on orphans/missing files; deletion only with `--delete` after review.
- [ ] Access to `verification.documents.view` limited to named reviewers; monitor `document.accessed` audit volume per reviewer.
- [ ] App DB role without `UPDATE`/`DELETE` on `verification_status_history` and `audit_logs`.

## Trips, pricing, publication (Phase 04)
- [ ] Phase 04 migration (`PHASE04_MIGRATION_PROPOSAL.md`) approved, created with `--create-only` + CHECK block (byte-identical to the proposal), applied with `migrate deploy`, seed run (adds `trips.assessments.view`, `terms.manage`).
- [ ] Financial publication policy provider implemented and tested (Phase 07: debt limit, commission rules, subscriptions) and wired in `buildApi`. Until then **every publication fails closed** (`FINANCIAL_POLICY_UNAVAILABLE`) by design; the `test` adapter is refused outside NODE_ENV=test.
- [ ] DEC-B1 (boundary basis) and DEC-B2 (rate snapshot timing) decided and reflected in the provider; DEC-B17..B21 decided.
- [ ] `SUPPORTED_CURRENCIES` / `DEFAULT_CURRENCY` confirmed (DEC-B11; every supported currency must have 2 minor-unit decimals).
- [ ] Terms content approved (DEC-B10); CUSTOMER/CAPTAIN/COMMISSION versions created and activated by a SUPER_ADMIN; decide which flows require acceptance.
- [ ] Admin roles reviewed for `trips.view` / `trips.assessments.view` (SA only today).
- [ ] Load test of concurrent publication and capacity allocation against production-like MySQL (lock waits, deadlock rate).

## Security and data
- [ ] `references/` absent from the server, build artifacts and the Nginx root; Nginx does not serve `backend/storage`.
- [ ] Private documents in `backend/storage/private` (or object storage) with restricted OS permissions, outside any web root.
- [ ] Logs to stdout/PM2 with rotation; redaction verified; no PII in logs.
- [ ] Rate limits, body limits and Helmet headers confirmed behind Nginx.
- [ ] MySQL backups and a restore drill, including ledger tables.

## Operations
- [ ] Liveness: `GET /api/v1/health`. Readiness: `GET /api/v1/readiness` (503 when the DB is down).
- [ ] Graceful shutdown: SIGTERM drains HTTP then closes the DB pool (`SHUTDOWN_TIMEOUT_MS`).
- [ ] Store UTC; present Africa/Cairo in clients.

## Planned PM2 layout (illustrative, added in Phase 09)
```js
module.exports = { apps: [
  { name: 'khodny-api',    cwd: 'backend', script: 'src/server.js', env: { NODE_ENV: 'production' } },
  { name: 'khodny-worker', cwd: 'backend', script: 'src/worker.js', env: { NODE_ENV: 'production' } },
]};
```
