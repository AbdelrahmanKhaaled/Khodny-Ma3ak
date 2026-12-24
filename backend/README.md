# Khodny Maak Backend

Modular monolith on Node.js (ES Modules, plain JavaScript), Express 5, MySQL 8, Prisma 7 (+ Prisma Migrate), Zod, Pino, Helmet, CORS, OpenAPI, plus the Phase 02 infrastructure: Valkey (ioredis), BullMQ, transactional outbox, event bus, idempotency.

Phase 03 adds identity, phone-OTP and admin authentication, sessions/devices, database-backed RBAC, master data and an append-only audit log (`src/modules/{auth,users,access-control,master-data,audit}`). The infrastructure migration (`outbox_events`, `processed_events`, `idempotency_keys`) is **applied to the development database**; the identity/access/master-data/audit tables are a **proposal** (`prisma/proposals/002_identity_access.sql`) applied only to the test database until approved. No trips, bookings, wallets or payments yet.
Docs: [Authentication](../docs/architecture/identity/AUTHENTICATION.md) · [RBAC matrix](../docs/architecture/identity/RBAC.md) · [Endpoints](../docs/architecture/identity/API_ENDPOINTS.md) · [Identity migration proposal](../docs/architecture/infrastructure/IDENTITY_MIGRATION_PROPOSAL.md).
Phase 03b adds captain onboarding, vehicles, encrypted private documents, configurable requirement policies, the verification workflow and the eligibility service (`src/modules/{captains,vehicles,documents,verification}`); the identity migration is now **applied to development**, the Phase 03b schema is a **proposal** (`prisma/proposals/003_captains_verification.sql`). Docs: [Onboarding & verification](../docs/architecture/captains/ONBOARDING_AND_VERIFICATION.md) · [Document storage](../docs/architecture/captains/DOCUMENT_STORAGE.md) · [Phase 03b migration proposal](../docs/architecture/infrastructure/PHASE03B_MIGRATION_PROPOSAL.md). Orphan report: `node scripts/storage-orphans.mjs`.
Seed reference data: `npx prisma db seed` (refuses if the identity tables are absent). Bootstrap an admin: `scripts/create-admin.mjs` (password from `ADMIN_BOOTSTRAP_PASSWORD` in the shell; no default accounts).

## Requirements
Node.js `^22.18.0 || ^24.11.0` (developed on 24.21.0), MySQL 8.0.x, Valkey 8 / Redis >= 6.2 for the worker (BullMQ minimum is 5.0). See the [production checklist](../docs/architecture/PRODUCTION_CHECKLIST.md).

## Scripts
| Script | Purpose |
|---|---|
| `npm run dev:api` / `start:api` (`dev`, `start`) | API process (port 4000) |
| `npm run dev:worker` / `start:worker` (`worker`) | Worker process: outbox publisher + BullMQ consumers |
| `npm run check:syntax` / `lint` | `node --check` all files / ESLint |
| `npm test` | **Mocked** unit + integration tests (`node:test`, supertest). No MySQL/Valkey needed |
| `npm run test:real` | **Real** MySQL (`TEST_DATABASE_URL`, `*_test`) + disposable Valkey (`TEST_VALKEY_URL`). Creates/drops the proposed infra tables in the test DB only |
| `npm run prisma:validate` / `prisma:generate` | Schema validation / client generation |
| `npm run db:check` | Read-only `SELECT 1` against `DATABASE_URL` (refuses production) |

## Configuration
Copy `.env.example` to `.env` (git-ignored). Everything is validated at startup by `src/config/env.js` (names only in errors, never values). Production requires `DATABASE_URL` and Valkey; development runs without Valkey (memory rate limiting, `cache`/`queue` reported `disabled`).

## Endpoints
| Route | Behaviour |
|---|---|
| `GET /api/v1/health` | Liveness. No dependencies. Not rate limited |
| `GET /api/v1/readiness` | `200` when MySQL and (if `VALKEY_REQUIRED`) Valkey cache + queue answer within `READINESS_TIMEOUT_MS`: `{ status: ready, checks: { database, cache, queue } }` (`up`/`down`/`disabled`; `degraded` if an optional one is down). Otherwise `503 NOT_READY` listing check names/states only |
| `GET /api/docs`, `/api/docs.json` | OpenAPI (off by default in production; 72 paths after Phase 04) |
| `/api/v1/captain/trips*`, `/api/v1/admin/trips*`, `/api/v1/terms*`, `/api/v1/admin/terms*` | Phase 04 (schema **proposal**: 503 `SCHEMA_NOT_MIGRATED` on a database without the Phase 04 tables). See `docs/architecture/trips/` |

## Layout (see [ARCHITECTURE.md](../docs/architecture/ARCHITECTURE.md))
```
src/app.js, server.js, worker.js      app factory, API entry, worker entry
src/config/                           env, logger, cors, swagger
src/middlewares/                      auth/permission guards (fail-closed), rate limit, idempotency adapter, validation, errors
src/infrastructure/
  database/   Prisma 7 + MariaDB adapter, lazy client
  valkey/     connection manager (cache|queue|worker), rate-limit stores
  queue/      BullMQ factory, registry, queue catalogue
  events/     event registry, bus, outbox repository + publisher, processed-event repository
  idempotency/ service (fingerprint, leases, replay)
  (storage, sms, push, maps, payments: reserved)
src/workers/  runtime.js (wiring), modules.js (extension point, empty)
src/modules/  27 documented placeholders (README), no code yet
prisma/       schema.prisma (3 proposed infra models), proposals/001_infrastructure.sql, migrations/ (empty)
tests/        unit + integration (mocked), real (real services), helpers
```

## Documentation
[Valkey and queues](../docs/architecture/infrastructure/VALKEY_AND_QUEUES.md) · [Outbox and events](../docs/architecture/infrastructure/OUTBOX_AND_EVENTS.md) · [Idempotency](../docs/architecture/infrastructure/IDEMPOTENCY.md) · [Workers and recovery](../docs/architecture/infrastructure/WORKERS_AND_RECOVERY.md) · [Migration proposal](../docs/architecture/infrastructure/MIGRATION_PROPOSAL.md) · [Concurrency patterns](../docs/architecture/infrastructure/CONCURRENCY_PATTERNS.md) · [Business rules](../docs/architecture/BUSINESS_RULES.md) · [Open decisions](../docs/architecture/OPEN_DECISIONS.md) · [Trips and publication](../docs/architecture/trips/TRIPS_AND_PUBLICATION.md) · [Pricing and capacity](../docs/architecture/trips/PRICING_AND_CAPACITY.md) · [Phase 04 migration proposal](../docs/architecture/infrastructure/PHASE04_MIGRATION_PROPOSAL.md)

## Prisma notes
Prisma 7: connection URL and `SHADOW_DATABASE_URL` live in `prisma.config.js`; runtime uses the MariaDB driver adapter (works with MySQL 8). CLI and client are pinned to the same version (7.10.1). Applied to dev: infrastructure, identity_access, captains_verification (36 tables). Do not run `migrate dev` or apply `prisma/proposals/004_*` until the Phase 04 proposal is approved; never `migrate reset`. CHECK constraints are appended by hand to migration SQL (Prisma does not model them).
