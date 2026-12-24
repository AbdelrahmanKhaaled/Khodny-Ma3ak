# RBAC (Phase 03)

Code: `backend/src/modules/access-control` (catalogue, service, routes), `middlewares/permissions.middleware.js` (`requirePermission`), `middlewares/auth.middleware.js` (`requireApp`).

## Model
- `roles` and `permissions` with codes; `role_permissions` (many-to-many); `user_roles` (many-to-many, with `assigned_by`, `assigned_at`).
- **Deny by default**: an admin's permissions are exactly the union of their roles' permissions, loaded from the database on every request. An admin without roles can sign in but cannot use any admin endpoint.
- Mobile users (customer, captain) do not hold roles. Their access is decided by the session app (`requireApp('customer'|'captain')`) and **ownership** (`/me/*` acts only on `req.auth.userId`). Booking-level data access (NFR-SEC-03) will apply the same ownership pattern when those modules exist.

## Seeds (deterministic, idempotent)
`prisma/seed-data.js` (run by `prisma/seed.js` / `npx prisma db seed`): 38 permissions (34 + 2 narrow Phase 03b + 2 narrow Phase 04 permissions), 6 system roles, the three approved services and the two SRS-confirmed transport methods. Permissions and roles are upserted by code; links missing from a system role are added and unexpected links on a system role are removed, reported and audited (custom roles are only reported). The seed never creates users or passwords.
The permission keys mirror the dashboard's `Permission` type (reference only, dashboard unchanged) **minus `packages.*`** (no customer packages, R-10). The six roles mirror the dashboard's demo roles and are a **proposed** admin capability (DEC-18); they can be re-mapped without a migration.

## Phase 03b permission additions (narrow by design)
- `verification.documents.view`: download private identity/vehicle documents. Granted to SUPER_ADMIN and VERIFICATION_SPECIALIST only (OPERATIONS_MANAGER can see the queue and metadata but never document content).
- `verification.configure`: document types and requirement policies. SUPER_ADMIN only.
The seed now **removes** unexpected permissions from system roles (reported + audited) instead of retaining them.

## Phase 04 permission additions (narrow by design)
- `trips.view` is now **enforced** (admin trip list/detail). Existing grants unchanged (SA, OPS, VER, SUP, RPT).
- `trips.assessments.view`: commission assessments and captain acknowledgements (financial internals). SUPER_ADMIN only.
- `terms.manage`: create and activate versioned terms metadata (no legal content). SUPER_ADMIN only.
- There is **no** admin permission to publish, cancel, reschedule or bypass trip eligibility: no such endpoint exists.
- The development database still holds the 36 Phase 03b permissions: the two new codes are added by the seed when the Phase 04 migration is approved and applied.

## Role-assignment safeguards (privilege escalation prevention)
1. Only admin accounts can hold roles (`NOT_AN_ADMIN`).
2. Nobody changes their own roles (`SELF_ROLE_CHANGE`).
3. The actor must already hold **every** permission of the role being assigned or revoked (`PRIVILEGE_ESCALATION`).
4. The last **active** `SUPER_ADMIN` cannot be revoked, suspended or deactivated (`LAST_SUPER_ADMIN`; suspended holders do not count; holder and user rows are locked first, so concurrent removals serialise).
5. Account status changes need the manage permission of **every** profile of the target, never apply to yourself (`SELF_STATUS_CHANGE`), and for admin targets the actor must hold every permission the target holds.
6. Account detail: viewers see only the profile sections they have view permission for; an account with no visible profile answers 404.
All role and status mutations are idempotent (`Idempotency-Key`), audited in the same transaction, and emit `access.role_assigned|revoked` / `identity.user_status_changed` outbox events.

## Permission matrix
SA = SUPER_ADMIN, OPS = OPERATIONS_MANAGER, VER = VERIFICATION_SPECIALIST, SUP = CUSTOMER_SUPPORT, SUB = SUBSCRIPTION_MANAGER, RPT = REPORTS_VIEWER. "seeded only" = no endpoint uses it yet.

| Permission | Enforced | SA | OPS | VER | SUP | SUB | RPT |
|---|---|---|---|---|---|---|---|
| `overview.view` | seeded only | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `customers.view` | yes | ✔ | ✔ |  | ✔ | ✔ | ✔ |
| `customers.manage` | yes | ✔ | ✔ |  |  |  |  |
| `captains.view` | yes | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `captains.manage` | yes | ✔ | ✔ |  |  |  |  |
| `verification.view` | yes | ✔ | ✔ | ✔ |  |  |  |
| `verification.review` | yes | ✔ |  | ✔ |  |  |  |
| `verification.documents.view` | yes | ✔ |  | ✔ |  |  |  |
| `verification.configure` | yes | ✔ |  |  |  |  |  |
| `trips.view` | yes | ✔ | ✔ | ✔ | ✔ |  | ✔ |
| `trips.assessments.view` | yes | ✔ |  |  |  |  |  |
| `terms.manage` | yes | ✔ |  |  |  |  |  |
| `shipments.view` | seeded only | ✔ | ✔ |  | ✔ |  | ✔ |
| `shipments.receiver` | seeded only | ✔ | ✔ |  |  |  |  |
| `rides.view` | seeded only | ✔ | ✔ |  | ✔ |  | ✔ |
| `negotiations.view` | seeded only | ✔ | ✔ |  | ✔ |  |  |
| `subscriptions.view` | seeded only | ✔ | ✔ |  |  | ✔ | ✔ |
| `subscriptions.manage` | seeded only | ✔ |  |  |  | ✔ |  |
| `tracking.view` | seeded only | ✔ | ✔ |  | ✔ |  |  |
| `delivery.view` | seeded only | ✔ | ✔ |  | ✔ |  |  |
| `delivery.review` | seeded only | ✔ | ✔ |  | ✔ |  |  |
| `reports.view` | seeded only | ✔ | ✔ | ✔ | ✔ |  | ✔ |
| `reports.manage` | seeded only | ✔ | ✔ |  | ✔ |  |  |
| `ratings.view` | seeded only | ✔ | ✔ |  | ✔ |  | ✔ |
| `ratings.moderate` | seeded only | ✔ | ✔ |  |  |  |  |
| `notifications.view` | seeded only | ✔ | ✔ |  | ✔ | ✔ |  |
| `notifications.send` | seeded only | ✔ | ✔ |  |  |  |  |
| `support.view` | seeded only | ✔ | ✔ |  | ✔ |  |  |
| `support.conversations` | seeded only | ✔ | ✔ |  | ✔ |  |  |
| `masterdata.view` | yes | ✔ | ✔ |  |  |  |  |
| `masterdata.manage` | yes | ✔ |  |  |  |  |  |
| `analytics.view` | seeded only | ✔ | ✔ |  |  | ✔ | ✔ |
| `analytics.export` | seeded only | ✔ | ✔ |  |  |  | ✔ |
| `admins.view` | yes | ✔ |  |  |  |  |  |
| `admins.manage` | yes | ✔ |  |  |  |  |  |
| `settings.view` | seeded only | ✔ |  |  |  |  |  |
| `settings.manage` | seeded only | ✔ |  |  |  |  |  |
| `audit.view` | yes | ✔ | ✔ |  |  |  |  |

## Endpoint to permission map
| Endpoint | Requirement |
|---|---|
| `GET /admin/users?type=customer|captain|admin` | `customers.view` / `captains.view` / `admins.view` by type |
| `GET /admin/users/:id` | view permission of at least one profile of the account |
| `PATCH /admin/users/:id/status` | manage permission of every profile (+ superset rule for admin targets) |
| `GET /admin/roles`, `GET /admin/permissions` | `admins.view` |
| `PUT/DELETE /admin/users/:userId/roles/:roleCode` | `admins.manage` + safeguards 1-4 |
| `GET /admin/master-data/...` | `masterdata.view` |
| `POST/PATCH /admin/master-data/...` | `masterdata.manage` |
| `GET /admin/audit-logs` | `audit.view` |
| `GET /admin/verification/requests*`, `GET /admin/captains/:userId*`, policy/document-type lists | `verification.view` |
| verification decisions (start-review, items, notes, request-completion, approve) | `verification.review` + never own account |
| `GET /admin/verification/document-versions/:id/content` | `verification.documents.view` (SA, VER only) |
| document types / requirement policies (create, activate) | `verification.configure` (SA only) |
| `GET/PUT /admin/compatibility` | `masterdata.view` / `masterdata.manage` |
| `GET /admin/trips`, `GET /admin/trips/:id` | `trips.view` (assessments embedded only with `trips.assessments.view`) |
| `GET /admin/trips/:id/assessments` | `trips.assessments.view` (SA only) |
| `GET/POST /admin/terms`, `POST /admin/terms/:id/activate` | `terms.manage` (SA only) |
| `/captain/trips*` | captain-app session; ownership from the session (other captains' trips answer 404) |
| `/terms/*` | customer- or captain-app session; kinds limited per app |
| every `/admin/*` route | admin-app session (`requireApp('admin')`) |
