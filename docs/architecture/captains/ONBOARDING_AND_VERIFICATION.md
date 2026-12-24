# Captain Onboarding, Vehicles, Verification and Eligibility (Phase 03b)

Code: `backend/src/modules/{captains,vehicles,documents,verification}`. Requirements: SRS FR-AUTH-006..009, FR-TRV-001..004, NFR-SEC-05; approved rules (one identity, rides need a registered vehicle, public transport is shipping only, reviewer permissions + no self-approval). Schema: `infrastructure/PHASE03B_MIGRATION_PROPOSAL.md` (**applied to development** as `20261223160704_captains_verification`, with database-level ownership FKs and CHECK constraints added in the Phase 04 closure review).

## Identity
No second identity or auth system: a captain is the existing `users` row with a `captain_profiles` row (created at registration, Phase 03). Every captain endpoint resolves the captain from `req.auth.userId` (captain-app session); client-supplied user/captain ids are never trusted. Customer and captain profiles of one person keep sharing the same user.

## Onboarding (resumable)
| Step | Endpoint | Rule |
|---|---|---|
| Personal data | `PATCH /me/captain-profile` (Phase 03) | full name (FR-AUTH-006 lists no further mandatory fields; none invented) |
| Services | `PUT /captain/services {codes}` | active service codes; replaced as a set; rows are kept with status REMOVED when deselected |
| Transport methods | `PUT /captain/transport-methods {codes}` | active codes |
| Vehicle | `/captain/vehicles` | **required only when PASSENGER_RIDE is selected** (FR-AUTH-009); shipping-only captains skip it |
| Documents | `POST /captain/documents` | per the ACTIVE requirement policy (see below) |
| Submit | `POST /captain/verification/submit {subject:'CAPTAIN'}` | all steps complete |
`GET /captain/onboarding` returns each step, `canSubmit` and stable blockers: `PROFILE_INCOMPLETE`, `SERVICES_NOT_SELECTED`, `TRANSPORT_METHODS_NOT_SELECTED`, `VEHICLE_REQUIRED`, `DOCUMENT_POLICY_MISSING`, `DOCUMENTS_INCOMPLETE`, `VERIFICATION_ALREADY_OPEN`, `STATUS_<status>`. Every step saves immediately, so onboarding can be resumed at any time. Selections are frozen while the captain is UNDER_REVIEW (`VERIFICATION_IN_PROGRESS`).

## Vehicles
Captain-owned (`vehicles.captain_id`), type from the existing `vehicle_types` master data, fields from FR-AUTH-009: plate, model, seats (1-60), optional cargo capacity (kg, 3 decimals). Plates are normalised for duplicate detection (NFKC, Arabic-Indic digits to ASCII, separators removed, upper-case; Arabic letters kept): unique **per captain**; global uniqueness is open (DEC-B14). Operational status `ACTIVE | ARCHIVED` (no hard delete) is separate from `verification_status`. Updates require `expectedVersion` (`STALE_VERSION`). **Fail closed:** reviewed fields cannot change while the vehicle is `UNDER_REVIEW` or `VERIFIED` (`VEHICLE_LOCKED`; the re-verification policy is DEC-B15). Another captain's vehicle id answers 404. `transport_methods.requires_vehicle` is respected (see eligibility); no transport/service compatibility is hard-coded.

## Configurable document requirements
- `document_types`: catalogue with allowed slots (e.g. NATIONAL_ID FRONT/BACK). Seeded: only the SRS-named NATIONAL_ID and PASSPORT (FR-AUTH-007). Admins with `verification.configure` add others.
- `document_requirement_policies`: versioned per subject (CAPTAIN / VEHICLE), `DRAFT -> ACTIVE -> RETIRED`, one ACTIVE per subject. Creating a policy never edits an existing one.
- `document_requirements`: lines of a policy: document type, `group_code` (members of a group are **alternatives**, e.g. national ID OR passport), `is_required`, `requires_expiry`, optional `required_slots`, optional scope `service_id`, `transport_method_id`, `vehicle_type_id` (NULL = any).
- **No requirement policy is seeded.** Which documents are mandatory is DEC-12 / DEC-B8 / DEC-B12. Without an ACTIVE policy, submission, approval and eligibility **fail closed** (`DOCUMENT_POLICY_MISSING`). Missing requirements are never treated as "verified". Test fixtures create their own policies.

## Verification
Status values (existing enum, used for captains and vehicles): `NEW`, `UNDER_REVIEW`, `NEEDS_COMPLETION`, `VERIFIED`.
```
NEW ───────────── submit ─────────────┐
NEEDS_COMPLETION ─ submit (resubmit) ─┴─> UNDER_REVIEW ── approve ──────────────> VERIFIED
                                          UNDER_REVIEW ── request completion ───> NEEDS_COMPLETION
VERIFIED ─> (no transition: re-verification / revocation policy pending, DEC-B15)
```
No rejection state and no irreversible rules (not approved). Transitions are manual (SRS: "managed administratively"); their acceptance rules are the configured policy.

Request lifecycle (`verification_requests.status`): `SUBMITTED -> IN_REVIEW -> APPROVED | NEEDS_COMPLETION`. One open (SUBMITTED/IN_REVIEW) request per subject, enforced by the unique `open_key`. Separate requests for the captain and for each vehicle.

| Step | Who | Effect |
|---|---|---|
| submit | captain | requires onboarding complete (captain), ACTIVE policy, documents complete for submission (present, no NEEDS_CORRECTION, expiry present/valid when required); request SUBMITTED; subject UNDER_REVIEW |
| start-review | reviewer | SUBMITTED -> IN_REVIEW, reviewer recorded |
| item decision | reviewer | ACCEPTED or NEEDS_CORRECTION (+ captain-visible note) on the **exact current document version**; document version `review_status` updated |
| note | reviewer | INTERNAL or CAPTAIN-visible |
| request completion | reviewer | IN_REVIEW -> NEEDS_COMPLETION (message to captain); subject NEEDS_COMPLETION; documents unfrozen for correction |
| approve | reviewer | requires: same ACTIVE policy as at submission (`POLICY_CHANGED` otherwise), no NEEDS_CORRECTION items (`CORRECTIONS_PENDING`), every required group accepted on the current versions in THIS request (`REQUIREMENTS_NOT_MET`); subject VERIFIED |

Guarantees:
- **Document-level outcomes are separate** from the overall status (`document_versions.review_status`, `verification_review_items`).
- **Exact versions**: review items reference `document_version_id`; documents are frozen while a request is open (`DOCUMENT_UNDER_REVIEW`); accepted documents of a VERIFIED subject cannot be replaced (`DOCUMENT_LOCKED`).
- **Stale approvals prevented**: every decision carries `expectedVersion` (request version, incremented on every change) -> `STALE_REVIEW`; policy changes during review are detected.
- **Concurrency**: subject row lock, then request row lock; idempotent transactions run at READ COMMITTED so post-lock reads are current. Tested: concurrent start-review and concurrent decisions -> exactly one winner; 5 concurrent submissions -> one request.
- **Self-review prevented** (`SELF_REVIEW`): a reviewer can never act on a request whose captain is their own user.
- **History**: `verification_status_history` (from/to, actor, request, reason, time) for every captain and vehicle change; plus audit rows and outbox events, all in the same transaction as the decision and the idempotency completion.

## Review permissions
`verification.view` (queue, details, captain view, eligibility; OPS + VER + SA) · `verification.review` (decisions; VER + SA) · `verification.documents.view` (document content; VER + SA) · `verification.configure` (types + policies; SA). Operations managers see metadata but not document content; customer support has no verification access.

## Eligibility (`GET /captain/eligibility`, `GET /admin/captains/:userId/eligibility`)
`?service=CODE&transportMethod=CODE&vehicleId=` -> `{ eligible, reasons[], evaluatedAt, context }`. Fail closed. Checks, in order (all reasons are reported):
1. account ACTIVE (`ACCOUNT_NOT_ACTIVE`); captain profile (`NOT_A_CAPTAIN`); captain VERIFIED (`CAPTAIN_NOT_VERIFIED`)
2. service known/active/selected (`SERVICE_UNKNOWN`, `SERVICE_INACTIVE`, `SERVICE_NOT_SELECTED`)
3. transport method given/known/active/selected (`TRANSPORT_METHOD_REQUIRED|UNKNOWN|INACTIVE|NOT_SELECTED`)
4. configured compatibility (`COMPATIBILITY_NOT_CONFIGURED`; matrix has **no defaults**, DEC-20) and the approved rule "rides need a vehicle transport" (`RIDES_REQUIRE_VEHICLE_TRANSPORT`)
5. vehicle when `requires_vehicle` or the service is PASSENGER_RIDE: given, own, active, type active, VERIFIED, vehicle documents valid (`VEHICLE_REQUIRED|NOT_FOUND|INACTIVE|TYPE_INACTIVE|NOT_VERIFIED`, document codes with `subject: VEHICLE`)
6. captain documents valid now (`DOCUMENT_POLICY_MISSING`, `DOCUMENT_MISSING`, `DOCUMENT_NOT_ACCEPTED`, `DOCUMENT_EXPIRED`, `DOCUMENT_EXPIRY_MISSING`)
Not evaluated (later phases): trip publication, debt limit, subscriptions, commissions, any financial rule.

## Events (outbox, v1, contracts registered in API + worker, no consumers)
`captain.selections_changed`, `captain.compatibility_changed`, `vehicle.registered|updated|archived`, `document.version_uploaded`, `document.type_changed`, `verification.submitted|review_started|item_reviewed|completion_requested|approved`, `verification.subject_status_changed`, `verification.policy_activated`. Payloads: ids, codes and states only (no names, plates, notes, filenames or file data).
