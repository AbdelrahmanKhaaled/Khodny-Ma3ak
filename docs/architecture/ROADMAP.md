# Backend Implementation Roadmap

| Phase | Scope | Gate |
|---|---|---|
| **01 (done)** | Monorepo restructure, backend foundation, docs, ERD V3 proposal | Phase 01 report |
| **02 (done)** | Valkey infrastructure, distributed rate limiting, BullMQ, transactional outbox, event bus + consumer dedup, idempotency service, worker lifecycle, readiness, infra schema **proposal** (not applied) | Phase 02 report |
| **02.1 (done)** | Final infrastructure verification against real Valkey 8.1.11 + MySQL test DB: crash-recovery tests, UTC session fix, claim-query improvement, Linux signal verification, migration drift review | Phase 02.1 report |
| **03 (done)** | Infrastructure migration **applied to dev**; identity/access/master-data/audit schema **proposal** (test DB only); phone-OTP auth, admin auth (Argon2id), sessions with refresh rotation + reuse detection, devices, account status, DB-backed RBAC with escalation safeguards, master data, append-only audit, OpenAPI | Phase 03 report |
| 03 gate | Approve `IDENTITY_MIGRATION_PROPOSAL.md`, apply to dev, seed, bootstrap first admin; SMS provider decision (DEC-06/B9-style) before mobile sign-in works outside dev/test; retention policy (DEC-B13) | client approvals |
| **03b (done)** | Phase 03 security fixes + identity migration **applied to dev** + seeds; captain onboarding, vehicles, encrypted private documents, configurable requirement policies, verification workflow, eligibility service; Phase 03b schema **proposal** (test DB only) | Phase 03b report |
| 03b gate | ~~Approve `PHASE03B_MIGRATION_PROPOSAL.md`~~ (applied to dev in Phase 04 after the closure review); approve requirement policies (DEC-12/B8/B12) and compatibility (DEC-20); decide DEC-B14/B15/B16 | client approvals |
| 03b (original plan) | Captains, vehicles, verification (reviewer permission, no self-approval), documents + private storage, terms + acceptances | DEC-B8 for required documents |
| **04 (done)** | Phase 03b closure (DB ownership/consistency constraints) + 03b migration **applied to dev**; trips (drafts, publication, reschedule), separate seat/cargo capacity with Phase 05 allocation primitives, immutable price versions with proportional remaining price, publication assessment + commission acknowledgement on a fail-closed financial policy port, terms metadata + acceptances; Phase 04 schema **proposal** (test DB only) | Phase 04 report |
| 04 gate | Approve `PHASE04_MIGRATION_PROPOSAL.md`; decide DEC-B17..B21; DEC-B1/B2 before real commission assessments; Phase 07 financial provider before any production publication | client approvals |
| 05 | Search, requests, negotiations, booking confirmation, atomic capacity allocation | DEC-B5 for cancellation edges |
| 06 | Shipments and rides execution, QR delivery challenges and attempts, outbox events | DEC-B4, DEC-B7 |
| 07 | Wallets, commissions, debt gate, ledger, invoices, subscriptions | DEC-B2, DEC-B3, DEC-B9 |
| 08 | Chat, notifications (FCM), tracking, reports, ratings, analytics, dashboard `api` adapters, realign dashboard docs and mocks to the approved rules | DEC-B6 |
| 09 | Worker (outbox relay, BullMQ), Valkey, hardening, load test, PM2/Nginx deployment | Production checklist |

Each phase ends with unit and integration tests, updated OpenAPI, and an implementation report.
