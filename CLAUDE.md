# CLAUDE.md — Khodny Maak (خدني معاك)

Monorepo: `dashboard/` (Arabic-first RTL admin console on mock data), `backend/` (Express + MySQL + Prisma modular monolith, Phase 01 foundation), `docs/`, `references/` (confidential).

## Commands
```bash
# dashboard/
npm ci
npm run dev            # Vite on :5173
npm run typecheck      # tsc -b (strict)
npm run lint
npm test               # vitest (src/**/*.test.ts)
npm run build          # typecheck + production build -> dist/
npm run test:e2e       # Playwright functional tests (dev server on :5179)
npm run test:screens   # screenshots at 5 viewports -> ../docs/screenshots/

# backend/
npm ci
npm run dev:api        # API on :4000   (npm run dev:worker for the worker process)
npm run check:syntax && npm run lint && npm test      # mocked unit + integration, no services needed
npm run test:real      # REAL MySQL (*_test) + disposable Valkey (TEST_VALKEY_URL); BLOCKED tests are skipped, not passed
npm run prisma:validate
npm run db:check       # read-only SELECT 1 on DATABASE_URL (needs backend/.env)
```
Dashboard demo login: `admin@khodnymaak.com` / `Demo@12345` (simulated auth, not production security).

## Sources of truth
- **Approved backend rules: `docs/architecture/BUSINESS_RULES.md`. It supersedes the SRS, ERD V2 and the dashboard's older rules wherever they conflict.** Pending items: `docs/architecture/OPEN_DECISIONS.md` (never invent answers).
- Historical business: `references/requirements/Khodny_Maak_SRS_Arabic.pdf` (summarised in `docs/PROJECT_ANALYSIS.md`, `docs/BUSINESS_DECISIONS.md`).
- Data model: ERD V2 in `references/database/` plus the V3 proposal `docs/architecture/ERD_V3_REVIEW.md` and `ERD_V3_DELTA.dbml`. Do not run domain migrations until V3 is approved.
- Visual: Figma PDF exports in `references/figma/`; tokens in `dashboard/src/theme/tokens.ts`.
- `references/` is confidential: never import from it, copy it into `public/` or any backend path, or commit it. It is git-ignored and denied to Vite and the backend.

## Repo-wide rules
- Do not deploy, commit or push without explicit approval.
- Never commit `.env` files, credentials, private documents or `backend/storage/private/*`. Only `.env.example` is allowed.
- Never assume the MySQL root password is empty. Use the dedicated `khodny_maak_dev` / `khodny_maak_test` databases; never run destructive database commands (`migrate reset`, DROP) or touch Laragon/Apache config.
- Claim a check passed only after running it.

## Backend rules (`backend/`)
- Plain JavaScript ES Modules, no TypeScript. Express 5, Prisma 7 (MariaDB driver adapter), Zod, Pino.
- Modular monolith: each `src/modules/<name>` owns routes/controller/service/repository/validation/swagger and exposes only `index.js`. Never import another module's repository; use its public service or domain events. Controllers thin, services own rules, repositories own DB access.
- Atomic cross-module work shares one transaction context. No external calls inside DB transactions. Side effects go through the transactional outbox.
- Money and capacity: ledger is append-only (compensating entries), operations idempotent via unique business keys, capacity changed only by atomic conditional updates at final booking confirmation.
- Secrets via environment only; log redaction must stay intact; delivery QR tokens are stored as hashes only and never logged. No admin delivery bypass.
- Add module files only when the module is actually implemented (no empty stubs). Keep `/health` (liveness) separate from `/readiness` (MySQL + required Valkey).
- Infrastructure (Phase 02, see `docs/architecture/infrastructure/`): events only via `bus.publish(tx, ...)` inside the business transaction (never call queues directly from services); consumers must be idempotent (`processed_events`; external effects need provider idempotency keys); mutations use `idempotent()` with the actor from `req.auth` only; rate-limit policies for sensitive routes use `failMode: 'closed'`; no payload/response may contain tokens, passwords, QR secrets or document keys (guard rejects them); `TRUST_PROXY` is never `true`.
- Schema: migrations `..._infrastructure`, `..._identity_access` and `20261223160704_captains_verification` are **applied to dev** (36 tables, 6 CHECK constraints, seeded, no accounts). CHECK constraints are hand-appended to migration SQL (Prisma cannot model them; tests assert them). The Phase 04 block at the end of `prisma/schema.prisma` (terms, trips, capacity, price versions, assessments, acknowledgements) is a **proposal** (`prisma/proposals/004_trips_pricing_terms.sql`, 10 tables). **Never run `prisma migrate dev` (even `--create-only` leaves a migration that `deploy` would apply) against dev until `docs/architecture/infrastructure/PHASE04_MIGRATION_PROPOSAL.md` is approved.** Do not re-seed dev for the two Phase 04 permissions before that. Use `migrate deploy` (never `reset`).
- Phase 04 (`docs/architecture/trips/`): trip owner always from `req.auth`; money/quantities are BigInt fixed-point from decimal STRINGS (`modules/trips/money.js`), never floats; price versions, assessments, acknowledgements, acceptances are immutable (insert-only); remaining full price is recomputed from the baseline (half-up, 2 dp), never by subtraction; capacity changes only via conditional UPDATEs (`capacity.js`, Phase 05 callers) and never below allocations; publication re-evaluates eligibility + financial facts inside the transaction (share locks users -> captain -> vehicle -> compatibility, then trip) and compares with the assessment; the financial policy port defaults to `disabled` (publication fails closed) and the `test` adapter is refused outside NODE_ENV=test; no cancellation/start/complete (DEC-B5, DEC-08), no admin bypass, no legal content seeded (DEC-B10). Real-service tests: `npm run test:real` with `TEST_VALKEY_URL` set in the shell (the user keeps it out of `.env`); the harness applies official migrations + pending proposals to the `*_test` DB only.
- Phase 03b (`docs/architecture/captains/`): captain identity always from `req.auth` (captain app); documents are AES-256-GCM encrypted under random keys in `PRIVATE_STORAGE_DIR`, validated by allow-list + file signature, downloaded only by the owner or `verification.documents.view`, every access audited; never put file bytes, filenames, plates, notes or names in logs, audit metadata or events. **No requirement policy or compatibility row is seeded** (DEC-12/B8/B12/20): verification and eligibility fail closed without them. Verification decisions need `expectedVersion`, never on your own account, and run in READ COMMITTED idempotent transactions with subject-then-request row locks. VERIFIED is terminal until DEC-B15. File writes are not atomic with MySQL: compensate on failure, report orphans with `scripts/storage-orphans.mjs` (manual, dry-run default). No retention/deletion jobs; no malware scanner exists (`scan_status` = NOT_SCANNED).
- Identity/auth (Phase 03, `docs/architecture/identity/`): phone OTP is the only mobile sign-in; no account/session before verification; OTP parameters are DEC-06 proposals (config only); `SMS_PROVIDER` is `disabled` in production (no paid provider, no bypass codes; `console`=dev, `memory`=test only). Never store or log OTPs, passwords, access/refresh/registration tokens, raw IPs; auth endpoints are not idempotency-wrapped. RBAC is deny-by-default from the DB; keep the escalation safeguards (no self role/status change, actor must hold every permission it grants/revokes, last SUPER_ADMIN protected). No admin-creation endpoint and no seeded accounts (`scripts/create-admin.mjs` only). Captain documents/services/vehicles are Phase 03b.
- Time: MySQL here runs in a local zone; the app connection forces session UTC (`timezone: 'Z'`) and raw SQL uses `UTC_TIMESTAMP(3)`. Never rely on `NOW()`/defaults without that.
- Windows note: never put `PowerShell` backtick-v/backtick-n sequences inside generated JS; prefer the Write/Edit tools for source files with template literals.
- Update OpenAPI fragments and tests with every endpoint.

## Dashboard rules (`dashboard/`)
The dashboard runs on mock data and still reflects the **historical SRS** (for example "subscriptions only, no commissions", "delivery code"). Do not change that behaviour casually. Realignment to `BUSINESS_RULES.md` is a planned phase (see `docs/architecture/ROADMAP.md`).
- Exactly three services: local shipping, international shipping, passenger rides. Trips are independent entities.
- Trip status is independent of booking/shipment status. Price agreement and final confirmation are separate.
- Rides have no receiver and no delivery code; rides require a registered vehicle; public transport is shipping only.
- Tracking is per shipment, free and consented, ends after delivery; no continuous captain tracking, no simulated movement; maps labelled illustrative/MOCK.
- Never display or store delivery codes/OTPs. No admin "mark delivered" bypass.
- Conversations: metadata only; content only when report-linked, with `support.conversations`, audited.
- Pending SRS decisions (DEC-xx) are shown disabled with `PendingDecisionBadge`; proposed admin features carry `ProposedBadge`.

Code conventions:
- Data access only through `services` (contracts in `src/services/contracts`). Mutations through `useAction`. Derive statistics from the mock DB.
- List pages: `useListQuery` + `usePaged` + `DataTable` + `FilterBar` + `ExportButton`.
- Gate UI with `useCan()` / `Can` / `RequirePerm`, using `Permission` keys from `src/types/domain.ts`.
- Strings in `src/i18n/ar.ts` or inline Arabic; wrap IDs, emails, phones in `Ltr`/`IdText`.
- MUI via theme or `sx`; Tailwind logical utilities only (`ms/me/ps/pe/start/end`); colours from tokens.
- MUI 9 RTL: Drawer `anchor="right"` renders on the physical left; use `slotProps`, not `InputProps`.
- Charts in `components/charts/Charts.tsx` (one axis, fixed series order, legend for 2+ series, table toggle).
- Dialog mutations pass `error={mutation.error}`. Respect reduced motion.
- Mock DB: `src/mocks/seed.ts` -> `src/mocks/db.ts`, persisted in `localStorage["khodny-admin-db-v3"]` (bump the key when the seed shape changes). Error simulation: `localStorage["khodny-simulate-errors"]="1"`.
- Add no real integrations (GPS, payment, OTP/SMS, push) to the dashboard.
- Screenshots must be produced by `npm run test:screens`.
