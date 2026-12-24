# Backend Architecture

## Style: modular monolith, event-ready
One deployable Node.js process (plus a separate worker process later), one MySQL database, strict module boundaries. The relational database is the source of truth for business and financial data; Valkey, queues and sockets are accelerators, never the record of truth.

```
Khodny_ma3ak/
  dashboard/   React admin app (independent, mock mode)
  backend/     Express API (this architecture)
  docs/        shared documentation (docs/architecture = backend/shared)
  references/  confidential client material (git-ignored, never served or bundled)
```

## Module contract
Each of the 27 directories in `backend/src/modules/` will own:

| File | Responsibility |
|---|---|
| `module.routes.js` | HTTP wiring only |
| `module.controller.js` | Thin: parse validated input, call service, shape response |
| `module.service.js` | Business rules, transactions, authorization decisions |
| `module.repository.js` | The only place that touches the module's tables |
| `module.validation.js` | Zod schemas |
| `module.swagger.js` | OpenAPI fragment merged in `config/swagger.js` |
| `index.js` | **Public interface**: the only import other modules may use |

Rules:
1. A module never imports another module's repository or internal files, only its `index.js` (public service interface) or reacts to its domain events.
2. Cross-module operations that must be atomic receive a **transaction context** (`tx`) as an argument and pass it through public service methods. Repositories accept an optional `tx` (Prisma transaction client) and default to the shared client.
3. Side effects (notifications, analytics, push, realtime) are triggered from **domain events** written to the transactional outbox in the same DB transaction, never inline inside financial or booking transactions.
4. No external call (payment provider, SMS, push, maps) inside a DB transaction.
5. Controllers do not contain business rules. Services do not know about `req`/`res`.

Module files are created when a module is implemented, not before (no empty stubs). `backend/src/modules/README.md` documents the scaffolding.

## Foundation delivered in Phase 01
| Concern | Where |
|---|---|
| App vs server split, DI of `env`, `logger`, `db` | `src/app.js`, `src/server.js` |
| Env validation (Zod, frozen, secret-safe errors) | `src/config/env.js` |
| Structured logging + redaction | `src/config/logger.js` (Pino) |
| Helmet, CORS allowlist, body limit, rate limit | `src/app.js`, `src/config/cors.js`, `src/middlewares/*` |
| Request IDs | `request-context.middleware.js` |
| Error envelope, 404 | `error.middleware.js`, `utils/ApiError.js`, `utils/ApiResponse.js` |
| Private path protection | `private-paths.middleware.js` (no static serving at all) |
| DB lifecycle (lazy Prisma 7 + MariaDB adapter) | `src/infrastructure/database/prisma.js` |
| Health / readiness | `src/system.routes.js` |
| OpenAPI | `src/config/swagger.js` -> `/api/docs`, `/api/docs.json` (off in production by default) |
| Fail-closed guards for auth, permissions, idempotency | `src/middlewares/*` |

## Response envelope
Success `{ success: true, message, data, meta?, requestId }`. Failure `{ success: false, message, error: { code, details? }, requestId }`. 5xx bodies are always generic.

## Delivered in Phase 02 (infrastructure, no business modules)
Details in `docs/architecture/infrastructure/`.
| Concern | Where | Doc |
|---|---|---|
| Valkey manager: `cache` (fail-fast), `queue`, `worker` clients, TLS-ready, named connections, backoff reconnect | `infrastructure/valkey/valkey.js` | VALKEY_AND_QUEUES |
| Distributed rate limiter (Lua, shared across instances), fail-closed policy, trusted-proxy rules | `middlewares/rate-limit.middleware.js`, `valkey/rate-limit.store.js` | VALKEY_AND_QUEUES |
| BullMQ factory/registry/catalogue, retries, retention, graceful close | `infrastructure/queue/*` | VALKEY_AND_QUEUES |
| Transactional outbox repository + leased publisher (at-least-once) | `infrastructure/events/outbox.*` | OUTBOX_AND_EVENTS |
| Versioned event contracts, event bus, consumer deduplication | `infrastructure/events/event.registry.js`, `event-bus.js`, `processed-event.repository.js` | OUTBOX_AND_EVENTS |
| Idempotency service + `idempotent()` HTTP adapter | `infrastructure/idempotency/*`, `middlewares/idempotency.middleware.js` | IDEMPOTENCY |
| Independent API and worker processes, fail-fast startup, graceful shutdown | `src/server.js`, `src/worker.js`, `src/workers/runtime.js` | WORKERS_AND_RECOVERY |
| Readiness: MySQL + required Valkey cache/queue, bounded checks, state-only output | `src/system.routes.js` | this file |
| Infra schema (3 tables): **applied to dev in Phase 03** as migration `20261223125404_infrastructure` | `prisma/migrations/`, `prisma/proposals/001_infrastructure.sql` (historical) | MIGRATION_PROPOSAL |
| Reusable transaction patterns for future modules | docs only | CONCURRENCY_PATTERNS |

Request path: `requestId -> logger -> helmet -> cors -> private-path block -> /health,/readiness -> rate limiter -> body parsers -> routers -> 404 -> error handler`. Health endpoints sit before the limiter on purpose.
Readiness response: `{ status: ready|degraded, checks: { database, cache, queue } }` with each `up|down|disabled`; a failing **required** dependency gives `503 NOT_READY` listing check names and states only (never URLs or error text).

## Delivered in Phase 03 (identity, auth, RBAC, master data, audit)
Details in `docs/architecture/identity/` (AUTHENTICATION, RBAC, API_ENDPOINTS) and `infrastructure/IDENTITY_MIGRATION_PROPOSAL.md`.
| Module | Owns tables | Public interface (index.js) |
|---|---|---|
| `auth` | `otp_challenges`, `user_devices`, `user_sessions`, `refresh_tokens` | `createAuthModule` (flows + session service: `verifyAccessToken`, `revokeAllForUser`), routers, swagger |
| `users` | `users`, `customer_profiles`, `captain_profiles`, `admin_profiles` | `createUsersService` (registration, `/me`, admin account management, admin credential helpers), events |
| `access-control` | `roles`, `permissions`, `role_permissions`, `user_roles` | `createAccessControlService` (permissions per user, guarded assign/revoke), catalogue, events |
| `master-data` | `countries`, `governorates`, `cities`, `services`, `transport_methods`, `shipment_categories`, `vehicle_types` | `createMasterDataService`, public + admin routers, events |
| `audit` | `audit_logs` (append-only) | `createAuditService` (`record`, `recordBestEffort`, `list`), `auditContext`, `redactMetadata` |
Composition root: `src/bootstrap/api.js` wires the modules by injecting **public services** (users <-> auth through late-bound references; nobody imports another module's repository). `src/workers/modules.js` registers the same event contracts in the worker (no consumers yet).
Patterns used: admin mutations run inside `idempotent()` with **business write + audit row + outbox event + idempotency completion in one transaction**; auth endpoints are deliberately not idempotency-wrapped (credentials are never stored for replay); locking reads (`SELECT ... FOR UPDATE`) for OTP challenges, refresh tokens, registrations by phone, role holders and status changes; Prisma `P2002/P2003/P2025/P2021` mapped to controlled 409/404/503 responses.

## Delivered in Phase 03b (captains, vehicles, documents, verification)
| Module | Owns tables | Public interface |
|---|---|---|
| `captains` | `captain_services`, `captain_transport_methods`, `transport_method_services` | selections, onboarding progress, compatibility; `createEligibilityService` (reason codes) |
| `vehicles` | `vehicles` | captain-owned CRUD (archive, no delete), lock/status setters for verification |
| `documents` | `document_types`, `documents`, `document_versions` | encrypted upload/versions/download, reviewer download, current versions per subject |
| `verification` | `document_requirement_policies`, `document_requirements`, `verification_requests`, `verification_review_items`, `verification_review_notes`, `verification_status_history` | requirement evaluator, submission, review decisions, policies, captain admin view |
| infrastructure `storage` | private object store + AES-256-GCM cipher | `createLocalPrivateStorage`, `createDocumentCipher` |
`users` still owns `captain_profiles` (verification status is set only through `users.setCaptainVerificationStatus` inside verification decisions). Cross-module calls use injected public services; documents/verification and captains/verification are late-bound in `bootstrap/api.js`.
Pattern additions: lock order **subject (captain/vehicle) -> verification request -> document**; idempotent transactions run at **READ COMMITTED** (post-lock reads must be current); file writes happen before the DB commit with compensation on failure and a manual orphan report.

## Delivered in Phase 04 (trips, capacity, pricing, publication, terms; schema is a proposal)
| Module | Owns tables | Public interface |
|---|---|---|
| `trips` | `trips`, `trip_services`, `trip_seat_capacity`, `trip_cargo_capacity`, `trip_service_price_versions`, `trip_status_history`, `trip_commission_assessments`, `trip_commission_acknowledgements` | drafts, assessment, publish, reschedule, offer revisions, admin inspection; `createCapacityPrimitives` (Phase 05 confirmation); financial **publication policy port** (`disabled` default, `test` adapter for tests only) |
| `terms` | `terms_documents`, `user_terms_acceptances` | versioned metadata, activation, explicit acceptance, active COMMISSION terms lookup |
`trips` uses the public services of `users` (captain + share locks), `captains` (compatibility share locks), `vehicles` (share lock), `master-data`, the eligibility service and `terms`.
Pattern additions:
- **Global lock order:** users -> captain_profiles -> vehicles -> transport_method_services (all SHARE for publication) -> trips (UPDATE) -> trip_services -> capacity rows -> price versions / assessments.
- **Assess-then-apply:** an immutable assessment is recorded; the apply step re-evaluates inside its transaction and refuses on any difference (`ASSESSMENT_STALE`).
- **Exact decimals:** BigInt fixed-point from strings (`money.js`).
- **Database invariants:** CHECK constraints appended to migration SQL.

## Still planned (not built)
- **Realtime** (Socket.IO, Valkey adapter) for chat and shipment tracking, behind the same auth.
- **Push** via Firebase FCM; **SMS** only where still needed for sign-in (delivery uses QR, not SMS). Consumers must use provider idempotency keys (`<eventId>:<consumer>`).
- **Payments** port in `infrastructure/payments`; provider unchosen (DEC-B9).
- Business events, consumers and queues, added by modules through `workers/modules.js` and `QUEUE_NAMES`.
- Retention/pruning jobs (policy pending, DEC-B13) and an outbox replay tool.

## Concurrency and money
Atomic transactions; capacity changes via conditional `UPDATE ... WHERE allocated + n <= max` and wallet changes via row lock plus unique `operation_key`. Ledger is append-only; corrections are compensating entries (see BUSINESS_RULES).

## Security posture
Secrets only via environment; no credentials in code; tokens (QR, sessions) stored hashed; logs redact auth headers and token-like fields; private documents live in `backend/storage/private` (git-ignored, never served; access through authorized, audited endpoints only).
