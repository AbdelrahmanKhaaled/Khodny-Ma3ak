# Authentication, Sessions and Account Security (Phase 03)

Code: `backend/src/modules/auth` (flows, sessions, tokens, crypto), `modules/users` (identity, profiles, status), `infrastructure/sms` (SMS port). Requirements: SRS FR-AUTH-001..006, NFR-SEC-01..03, approved rules R-01..R-03.

## Identity model
- **One identity per person** (`users`, keyed by normalised phone `phone_e164`, unique). A person can hold a **customer** and a **captain** profile at the same time (R-02); the second profile is added to the same `users` row.
- **Admins** are users with an `admin_profiles` row (email + Argon2id hash); they usually have no phone. The admin console and its roles are a proposed capability (DEC-18).
- Account status: `ACTIVE | SUSPENDED | DEACTIVATED`. Anything but ACTIVE blocks sign-in, refresh and every authenticated request, and revokes all sessions at the moment it is set.
- Captain verification status starts at `NEW` (FR-AUTH-008 "new account awaiting verification"). Transitions, documents, services and vehicles are **Phase 03b** (DEC-12 pending).

## Mobile sign-in / sign-up (phone OTP is the only method, FR-AUTH-001/002)
```
POST /auth/otp/request {phone, app}          -> {challengeId, expiresAt, codeLength, resendAfterSeconds}
POST /auth/otp/verify  {challengeId, code, app, device}
     profile for this app exists  -> AUTHENTICATED  {accessToken, refreshToken, session, user}
     no profile for this app      -> REGISTRATION_REQUIRED {registrationToken (15 min, single-use)}
POST /auth/register/customer {registrationToken, fullName, email?, device}   -> 201 AUTHENTICATED
POST /auth/register/captain  {registrationToken, fullName, device}           -> 201 AUTHENTICATED
```
Guarantees:
- **No account and no session before successful verification** (FR-AUTH-002).
- Same response whether or not the phone is registered (no enumeration from `/otp/request`).
- Phone normalised to E.164 with libphonenumber: national, international and Arabic-Indic digits; must be valid, mobile-capable, and in `PHONE_ALLOWED_REGIONS` (default `EG`). Invalid numbers are refused before any code is generated or sent.
- OTP: `crypto.randomInt` digits; stored only as `HMAC-SHA256(AUTH_HMAC_SECRET, "otp", challengeId:code)`; compared in constant time; **single-use** (`VERIFIED` + `consumed_at`); a new request **supersedes** the previous pending code; attempts are counted and committed even when verification fails; the challenge locks at `OTP_MAX_ATTEMPTS`; expiry `OTP_TTL_SECONDS`.
- Resend control in Valkey (keys are HMACs of the phone, never raw numbers): cooldown `OTP_RESEND_INTERVAL_SECONDS` (429 `OTP_RESEND_TOO_SOON` + `Retry-After`) and `OTP_MAX_SENDS_PER_WINDOW` per `OTP_SEND_WINDOW_SECONDS` (429 `OTP_SEND_LIMIT`). **Fails closed**: if Valkey is down, OTP requests answer 503.
- Concurrency: verification row-locks the challenge (`SELECT ... FOR UPDATE`), so parallel submissions of one correct code produce exactly one success (`OTP_ALREADY_USED` for the rest). Registration locks the challenge and the account by phone (current reads), so one token creates exactly one profile.
- **DEC-06 is pending**: code length, lifetime, attempts and resend values are configurable *proposed* defaults (6 digits, 300 s, 5 attempts, 60 s, 5 per hour), not approved policy.
- **SMS provider is pending**: `SMS_PROVIDER=disabled` (default; the only value allowed in production until a provider is approved) answers 503 `OTP_DELIVERY_UNAVAILABLE` and stores nothing. `console` (development only) prints the code to the local log; `memory` (tests only) keeps it in memory. Env validation and the adapter factory both refuse these outside their environment. There is no fixed or bypass code.
- Customer email is optional (DEC-17 pending). No identity document is requested from customers (FR-AUTH-004).

## Admin sign-in
`POST /auth/admin/login {email, password, device?}`. Email lower-cased (NFKC). Unknown email and wrong password return the same 401 `INVALID_CREDENTIALS`, and a dummy Argon2id verification equalises timing. After `ADMIN_MAX_FAILED_LOGINS` consecutive failures the account locks for `ADMIN_LOCKOUT_MINUTES` (429 `TOO_MANY_ATTEMPTS`, even with the right password). A per-email Valkey limiter (fail closed) bounds attempts independently of the DB counter. Hashes are upgraded on the next successful login when parameters change (`needsRehash`).
Password change (`POST /me/password`, admin app): current password required, 12-128 chars, must differ from the old one and not contain the email name; **revokes all sessions**.
There is **no admin-creation endpoint**. Operators bootstrap admins with `scripts/create-admin.mjs` (password from a shell variable, never from git or `.env`).

### Argon2id parameters
`type=argon2id, m=65536 KiB (64 MiB), t=3, p=1` by default (`ARGON2_MEMORY_KIB`, `ARGON2_TIME_COST`, `ARGON2_PARALLELISM`); env validation enforces at least the OWASP minimum `m=19 MiB, t=2, p=1`. About 230 ms per hash on the development machine. Hashes are PHC strings (`$argon2id$v=19$m=...,t=...,p=...$salt$hash`).

## Tokens and sessions
| Item | Format | Lifetime | Storage |
|---|---|---|---|
| Access token | JWT HS256 (`AUTH_JWT_SECRET`), claims `iss`, `aud=khodny:access`, `sub`=user, `sid`=session, `app`, `jti` | `ACCESS_TOKEN_TTL_SECONDS` (15 min) | not stored; verified per request **against the session and the account** |
| Registration token | JWT, `aud=khodny:registration`, `sub`=challenge | `REGISTRATION_TOKEN_TTL_SECONDS` (15 min) | single-use through `otp_challenges.consumed_at` |
| Refresh token | 256-bit random, base64url, opaque | session lifetime | only `HMAC("refresh", token)` in `refresh_tokens` |
| Session | `user_sessions` row bound to a device and an app | mobile `MOBILE_SESSION_TTL_DAYS` (30), admin `ADMIN_SESSION_TTL_HOURS` (12), absolute | revocable |

- **Device-bound sessions** (NFR-SEC-02): mobile sessions require `{deviceKey, platform}`; signing in again on the same device and app revokes that device's previous session. `DELETE /me/devices/:id` revokes the device and its sessions.
- **Rotation and reuse detection**: every `/auth/refresh` marks the presented token `ROTATED` and issues a new one in one row-locked transaction. Presenting a rotated token:
  - within `REFRESH_REUSE_GRACE_SECONDS` (10 s): `409 REFRESH_CONFLICT`, nothing revoked (two parallel requests from one client);
  - later: `401 REFRESH_TOKEN_REUSED`, the **whole session (token family) is revoked**, and the event is audited.
- Logout revokes the session and its refresh tokens; `logout-all` revokes every session of the account. Revocation is **immediate** for access tokens too, because every request checks the session.
- Ownership: `/me/sessions/:id` and `/me/devices/:id` act only on the caller's objects; another user's id answers 404 and is untouched.

## Request authorisation
`requireAuth(verifier)` sets `req.auth = { userId, sessionId, app, permissions }`: signature, issuer, audience, expiry; session exists, matches user and app, not revoked or expired; account ACTIVE; profile for the app exists; admin permissions loaded from the database. `requireApp(...)` restricts routes to an app (403 `WRONG_APP`). Identity is never read from headers or bodies.

## Rate limiting on auth
`/api/v1/auth/*` has its own per-IP limiter (`AUTH_RATE_LIMIT_MAX` per `AUTH_RATE_LIMIT_WINDOW_MS`, failMode **closed**) on top of the global limiter, plus the OTP and admin per-identity limits above. Auth responses carry `Cache-Control: no-store`.

## What is never stored or logged
OTP values, passwords, refresh and access tokens, registration tokens, raw IP addresses (stored as HMAC), raw phone numbers in audit metadata (masked) or Valkey keys (HMAC). Pino redacts `authorization`, `*.password`, `*.token`, `*.refreshToken`, `*.registrationToken`, `*.otp`, `req.body`. Audit metadata is redacted again before insert.
Auth endpoints are **not** wrapped by the generic idempotency layer, because their responses are credentials; single-use challenges and tokens provide the protection instead.

## Environment variables
| Variable | Default | Notes |
|---|---|---|
| `AUTH_JWT_SECRET`, `AUTH_HMAC_SECRET` | (none) | required by the API and in production, at least 32 chars, must differ, never committed |
| `AUTH_JWT_ISSUER` | `khodny-maak` | |
| `ACCESS_TOKEN_TTL_SECONDS` | 900 | 60-3600 |
| `MOBILE_SESSION_TTL_DAYS` / `ADMIN_SESSION_TTL_HOURS` | 30 / 12 | |
| `REFRESH_REUSE_GRACE_SECONDS` | 10 | 0-60 |
| `REGISTRATION_TOKEN_TTL_SECONDS` | 900 | |
| `AUTH_RATE_LIMIT_MAX` / `AUTH_RATE_LIMIT_WINDOW_MS` | 20 / 60000 | per IP, fail closed |
| `OTP_LENGTH`, `OTP_TTL_SECONDS`, `OTP_MAX_ATTEMPTS`, `OTP_RESEND_INTERVAL_SECONDS`, `OTP_MAX_SENDS_PER_WINDOW`, `OTP_SEND_WINDOW_SECONDS` | 6, 300, 5, 60, 5, 3600 | DEC-06 proposed values |
| `SMS_PROVIDER` | `disabled` | `console` dev only, `memory` test only |
| `PHONE_DEFAULT_REGION` / `PHONE_ALLOWED_REGIONS` | `EG` / `EG` | |
| `ARGON2_MEMORY_KIB`, `ARGON2_TIME_COST`, `ARGON2_PARALLELISM` | 65536, 3, 1 | OWASP minimum enforced |
| `ADMIN_MAX_FAILED_LOGINS` / `ADMIN_LOCKOUT_MINUTES` | 5 / 15 | |

## Error codes (auth)
`INVALID_PHONE`, `OTP_DELIVERY_UNAVAILABLE`, `OTP_DELIVERY_FAILED`, `OTP_RESEND_TOO_SOON`, `OTP_SEND_LIMIT`, `OTP_INVALID` (details: `attemptsLeft`), `OTP_EXPIRED`, `OTP_LOCKED`, `OTP_ALREADY_USED`, `REGISTRATION_TOKEN_INVALID`, `PROFILE_EXISTS`, `CONCURRENT_REGISTRATION`, `INVALID_CREDENTIALS`, `TOO_MANY_ATTEMPTS`, `ACCOUNT_SUSPENDED`, `ACCOUNT_DEACTIVATED`, `UNAUTHORIZED`, `TOKEN_EXPIRED`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `REFRESH_TOKEN_INVALID`, `REFRESH_CONFLICT`, `REFRESH_TOKEN_REUSED`, `WRONG_APP`, `RATE_LIMITED`, `RATE_LIMIT_UNAVAILABLE`, `SCHEMA_NOT_MIGRATED`.
