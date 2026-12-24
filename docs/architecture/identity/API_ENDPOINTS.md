# API Endpoint Inventory (after Phase 04)

Base path `/api/v1`. Envelope: success `{ success, message, data, meta?, requestId }`; error `{ success:false, message, error:{ code, details? }, requestId }`. Lists accept `page` (default 1) and `pageSize` (max 100) and return `meta { page, pageSize, total, totalPages }`. OpenAPI: `/api/docs` (UI) and `/api/docs.json` (28 paths), off by default in production.
Auth column: **-** public, **M** any authenticated session, **C**/**K**/**A** customer/captain/admin session. **Idem** = `Idempotency-Key` required.

| Method | Path | Auth | Permission | Idem | Notes |
|---|---|---|---|---|---|
| GET | `/health` | - | | | liveness |
| GET | `/readiness` | - | | | database, cache, queue |
| POST | `/auth/otp/request` | - | | | FR-AUTH-001; 503 until SMS provider approved |
| POST | `/auth/otp/verify` | - | | | FR-AUTH-002; AUTHENTICATED or REGISTRATION_REQUIRED |
| POST | `/auth/register/customer` | - (registration token) | | | FR-AUTH-004 |
| POST | `/auth/register/captain` | - (registration token) | | | FR-AUTH-006 personal data |
| POST | `/auth/admin/login` | - | | | email + password |
| POST | `/auth/refresh` | - (refresh token) | | | rotation + reuse detection |
| POST | `/auth/logout` | M | | | current session |
| POST | `/auth/logout-all` | M | | | all sessions |
| GET | `/me` | M | | | own account (+ roles/permissions for admins) |
| PATCH | `/me/customer-profile` | C | | | fullName, email (nullable) |
| PATCH | `/me/captain-profile` | K | | | fullName |
| GET | `/me/sessions` | M | | | own active sessions |
| DELETE | `/me/sessions/:id` | M | | | own only (404 otherwise) |
| GET | `/me/devices` | M | | | own devices |
| DELETE | `/me/devices/:id` | M | | | revokes the device's sessions |
| POST | `/me/password` | A | | | revokes all sessions |
| GET | `/master-data/:resource` | - | | | active items only |
| GET | `/admin/users` | A | by type | | `type` required |
| GET | `/admin/users/:id` | A | profile view perms | | sections filtered |
| PATCH | `/admin/users/:id/status` | A | profile manage perms | yes | revokes sessions when not ACTIVE |
| GET | `/admin/roles` | A | `admins.view` | | |
| GET | `/admin/permissions` | A | `admins.view` | | |
| PUT | `/admin/users/:userId/roles/:roleCode` | A | `admins.manage` | yes | escalation safeguards |
| DELETE | `/admin/users/:userId/roles/:roleCode` | A | `admins.manage` | yes | last SUPER_ADMIN protected |
| GET | `/admin/master-data/:resource` | A | `masterdata.view` | | includes inactive; `isActive` filter |
| GET | `/admin/master-data/:resource/:id` | A | `masterdata.view` | | |
| POST | `/admin/master-data/:resource` | A | `masterdata.manage` | yes | 405 for services |
| PATCH | `/admin/master-data/:resource/:id` | A | `masterdata.manage` | yes | deactivate with `isActive:false` |
| GET | `/admin/audit-logs` | A | `audit.view` | | read only |

## Phase 03b endpoints (captain app = K; schema is a proposal, so they answer `503 SCHEMA_NOT_MIGRATED` on development until approved)
| Method | Path | Auth | Permission | Idem | Notes |
|---|---|---|---|---|---|
| GET | `/captain/onboarding` | K | | | resumable progress + blockers |
| GET | `/captain/selections` | K | | | |
| PUT | `/captain/services` | K | | yes | frozen while UNDER_REVIEW |
| PUT | `/captain/transport-methods` | K | | yes | frozen while UNDER_REVIEW |
| GET | `/captain/eligibility` | K | | | `service`, `transportMethod`, `vehicleId`; reason codes |
| GET/POST | `/captain/vehicles` | K | | POST | |
| GET/PATCH | `/captain/vehicles/:id` | K | | PATCH | `expectedVersion`; `VEHICLE_LOCKED` |
| POST | `/captain/vehicles/:id/archive` | K | | yes | no hard delete |
| GET | `/captain/document-types` | K | | | |
| GET/POST | `/captain/documents` | K | | POST | raw binary upload; fail-closed upload limiter |
| GET | `/captain/documents/:id` | K | | | version history |
| GET | `/captain/documents/:id/versions/:versionId/content` | K | | | own only; audited |
| GET | `/captain/verification` | K | | | statuses, notes, corrections |
| POST | `/captain/verification/submit` | K | | yes | CAPTAIN or VEHICLE |
| GET | `/admin/verification/requests` | A | `verification.view` | | queue, filters, pagination |
| GET | `/admin/verification/requests/:id` | A | `verification.view` | | full detail + approval check |
| POST | `/admin/verification/requests/:id/start-review` | A | `verification.review` | yes | `expectedVersion` |
| PUT | `/admin/verification/requests/:id/items/:versionId` | A | `verification.review` | yes | per exact version |
| POST | `/admin/verification/requests/:id/notes` | A | `verification.review` | yes | INTERNAL / CAPTAIN |
| POST | `/admin/verification/requests/:id/request-completion` | A | `verification.review` | yes | |
| POST | `/admin/verification/requests/:id/approve` | A | `verification.review` | yes | |
| GET | `/admin/verification/document-versions/:versionId/content` | A | `verification.documents.view` | | audited access log |
| GET | `/admin/verification/document-types` | A | `verification.view` | | |
| POST / PATCH | `/admin/verification/document-types[/:id]` | A | `verification.configure` | yes | |
| GET | `/admin/verification/policies` | A | `verification.view` | | |
| POST | `/admin/verification/policies` | A | `verification.configure` | yes | creates DRAFT |
| POST | `/admin/verification/policies/:id/activate` | A | `verification.configure` | yes | retires previous |
| GET | `/admin/captains/:userId` | A | `verification.view` | | profile, vehicles, documents, history |
| GET | `/admin/captains/:userId/eligibility` | A | `verification.view` | | |
| GET | `/admin/compatibility` | A | `masterdata.view` | | DEC-20 matrix |
| PUT | `/admin/compatibility/:transportMethodCode/:serviceCode` | A | `masterdata.manage` | yes | no defaults |
Details: `docs/architecture/captains/ONBOARDING_AND_VERIFICATION.md`, `DOCUMENT_STORAGE.md`. Phase 03b error codes: `NOT_A_CAPTAIN`, `VERIFICATION_IN_PROGRESS`, `VEHICLE_PLATE_DUPLICATE`, `VEHICLE_LOCKED`, `VEHICLE_ARCHIVED`, `STALE_VERSION`, `FILE_EMPTY`, `FILE_TOO_SMALL`, `FILE_TOO_LARGE`/`PAYLOAD_TOO_LARGE` (413), `FILE_TYPE_NOT_ALLOWED`, `FILE_SIGNATURE_MISMATCH` (415), `DOCUMENT_EXPIRED`, `DOCUMENT_UNDER_REVIEW`, `DOCUMENT_LOCKED`, `DOCUMENT_UNAVAILABLE`, `DOCUMENT_INTEGRITY_FAILED`, `DOCUMENT_POLICY_MISSING`, `DOCUMENTS_INCOMPLETE`, `ONBOARDING_INCOMPLETE`, `VERIFICATION_ALREADY_OPEN`, `VERIFICATION_NOT_ALLOWED`, `INVALID_REQUEST_STATE`, `STALE_REVIEW`, `SELF_REVIEW`, `CORRECTIONS_PENDING`, `REQUIREMENTS_NOT_MET`, `POLICY_CHANGED`, `POLICY_NOT_DRAFT`, `RIDES_REQUIRE_VEHICLE`, `CONCURRENT_MODIFICATION`.

## Phase 04 endpoints (trips, pricing, publication, terms)
Schema: **proposal** (`infrastructure/PHASE04_MIGRATION_PROPOSAL.md`). On a database without the Phase 04 tables these routes answer 503 `SCHEMA_NOT_MIGRATED`. Decimals travel as strings. Timestamps need an offset and are stored in UTC.

| Method | Path | App | Permission | Idempotent | Notes |
|---|---|---|---|---|---|
| GET | `/captain/trips?status&page&pageSize` | C | own | | paged |
| POST | `/captain/trips` | C | own | yes | creates DRAFT (structural validation, 422 codes) |
| GET | `/captain/trips/:id` | C | own (404 otherwise) | | price history, current + latest assessment |
| PATCH | `/captain/trips/:id` | C | own | yes | DRAFT only, `expectedVersion` |
| POST | `/captain/trips/:id/assessments` | C | own | yes | `purpose` PUBLICATION (DRAFT) or RESCHEDULE (+ new schedule, PUBLISHED); immutable record |
| POST | `/captain/trips/:id/publish` | C | own | yes | `expectedVersion`, `assessmentId`, `acknowledgeCommission` |
| POST | `/captain/trips/:id/reschedule` | C | own | yes | same body; R-35 |
| POST | `/captain/trips/:id/services/:serviceCode/revisions` | C | own | yes | new price version, optional capacity change |
| GET | `/admin/trips?status&captainId&serviceCode&originCityId&destinationCityId&departureFrom&departureTo&reference&page&pageSize` | A | `trips.view` | | search by reference prefix |
| GET | `/admin/trips/:id` | A | `trips.view` | | assessments only with `trips.assessments.view` |
| GET | `/admin/trips/:id/assessments` | A | `trips.assessments.view` | | SA only |
| GET | `/terms/current?kind` | Cu/C | own app kinds | | 404 `TERMS_NOT_AVAILABLE` until content exists |
| GET | `/terms/acceptances` | Cu/C | own | | |
| POST | `/terms/:id/accept` | Cu/C | own app kinds | yes | immutable; repeat returns the existing record (200) |
| GET / POST | `/admin/terms` | A | `terms.manage` | POST yes | DRAFT metadata (`contentRef`, optional `contentSha256`) |
| POST | `/admin/terms/:id/activate` | A | `terms.manage` | yes | retires previous ACTIVE |

**Error codes (Phase 04)** (details: `trips/TRIPS_AND_PUBLICATION.md`, `trips/PRICING_AND_CAPACITY.md`):
- **Validation (422):** `SCHEDULE_INVALID`, `SCHEDULE_IN_PAST`, `SCHEDULE_UNCHANGED`, `ROUTE_INVALID`, `ROUTE_SCOPE_MISMATCH`, `CAPACITY_SHARING_UNRESOLVED`, `CAPACITY_KIND_MISMATCH`, `CARGO_LIMITS_REQUIRED`, `CAPACITY_EXCEEDS_VEHICLE`, `PRICING_MISSING`, `CURRENCY_NOT_SUPPORTED`, `RIDES_REQUIRE_VEHICLE`, `VEHICLE_REQUIRED`, `VEHICLE_NOT_APPLICABLE`, `VEHICLE_INACTIVE`.
- **Conflict (409):** `STALE_VERSION`, `TRIP_NOT_EDITABLE`, `TRIP_NOT_DRAFT`, `TRIP_NOT_PUBLISHED`, `ASSESSMENT_STALE`, `ASSESSMENT_SUPERSEDED`, `ASSESSMENT_PURPOSE_MISMATCH`, `PUBLICATION_BLOCKED`, `COMMISSION_ACKNOWLEDGEMENT_REQUIRED`, `ACKNOWLEDGEMENT_ALREADY_USED`, `RESCHEDULE_BLOCKED_BY_ALLOCATIONS`, `CAPACITY_BELOW_ALLOCATED`, `NO_REMAINING_CAPACITY`, `INSUFFICIENT_CAPACITY` (Phase 05 primitives), `TERMS_NOT_ACTIVE`, `TERMS_NOT_DRAFT`.
- **Not found (404):** `ASSESSMENT_NOT_FOUND`, `SERVICE_NOT_ON_TRIP`, `TERMS_NOT_AVAILABLE`.
- **Forbidden (403):** `TERMS_KIND_NOT_ALLOWED`.

**Publication blockers** (inside an assessment):
- **Schedule and route:** `SCHEDULE_IN_PAST`, `SCHEDULE_INVALID`, `CITY_INACTIVE`, `COUNTRY_INACTIVE`.
- **Offer:** `NO_SERVICES`, `PRICING_MISSING`, `NO_REMAINING_CAPACITY`, `CAPACITY_EXCEEDS_VEHICLE`.
- **Financial:** `FINANCIAL_POLICY_UNAVAILABLE`, `DEBT_LIMIT_REACHED`.
- **Eligibility:** every Phase 03b eligibility reason code, attributed to the `services` it blocks.

## Master data resources
`countries` (`isoCode` ISO-3166 alpha-2, immutable), `governorates` (`countryId`, `code` unique per country), `cities` (`countryId`, optional `governorateId` of the same country, `code` unique per country), `services` (exactly LOCAL_SHIPPING, INTERNATIONAL_SHIPPING, PASSENGER_RIDE; names and sort order editable; no create, no deactivate), `transport-methods` (`code`, `requiresVehicle` fixed at creation; seeded PRIVATE_VEHICLE, PUBLIC_TRANSPORT), `shipment-categories`, `vehicle-types` (`code`). Codes are `UPPER_SNAKE_CASE` and immutable. No DELETE: deactivate instead (FKs are RESTRICT). Public lists hide inactive items and children of inactive parents.
Not modelled on purpose: service compatibility per transport method (DEC-20), a platform "restricted category" flag (DEC-13), locations, discovery banners.

## Domain events published (outbox, contracts registered in API and worker; no consumers yet)
| Type | v | Payload |
|---|---|---|
| `identity.user_registered` | 1 | `userId`, `profile` (customer/captain), `newIdentity` |
| `identity.user_status_changed` | 1 | `userId`, `from`, `to` |
| `access.role_assigned` / `access.role_revoked` | 1 | `userId`, `roleCode` |
| `masterdata.item_changed` | 1 | `resource`, `itemId`, `change` |
| `trip.draft_created` / `trip.draft_updated` | 1 | `tripId`, `captainId`, `version` |
| `trip.assessed` | 1 | `tripId`, `assessmentId`, `purpose`, `tripVersion`, `publishable` |
| `trip.published` | 1 | `tripId`, `captainId`, `version`, `assessmentId`, `departureAt`, `arrivalAt`, `commissionExempt`, `serviceCodes` |
| `trip.rescheduled` | 1 | as published, without `serviceCodes` |
| `trip.offer_revised` | 1 | `tripId`, `serviceCode`, `priceVersion`, `version`, `capacityChanged` |
| `terms.activated` / `terms.accepted` | 1 | `termsDocumentId`, `kind`, `version` (+ `userId` for accepted) |

Payloads never contain phones, emails, names, tokens, prices or subscription references.

## General error codes
`VALIDATION_ERROR` (422), `ROUTE_NOT_FOUND`, `NOT_FOUND` (404), `FORBIDDEN`, `WRONG_APP`, `PRIVILEGE_ESCALATION`, `SELF_ROLE_CHANGE`, `SELF_STATUS_CHANGE` (403), `CONFLICT`, `MASTERDATA_DUPLICATE`, `NOT_AN_ADMIN`, `LAST_SUPER_ADMIN`, `IDEMPOTENCY_IN_PROGRESS`, `REFERENCE_CONFLICT` (409), `MASTERDATA_FIXED_SET` (405), `IDEMPOTENCY_KEY_REUSED` (422), `RATE_LIMITED` (429), `RATE_LIMIT_UNAVAILABLE`, `SCHEMA_NOT_MIGRATED`, `NOT_READY` (503). Auth-specific codes: see AUTHENTICATION.md.
