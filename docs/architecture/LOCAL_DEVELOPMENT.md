# Local Development (Windows, Laragon, PowerShell)

Prerequisites: Node.js 22.18+ or 24.11+ (verified here with 24.21.0), npm 10+, Laragon MySQL 8.0.30 running on port 3306. Docker is **not** required. Do not start a second MySQL instance and do not edit Laragon or Apache settings.

Set once per PowerShell session (adjust to your clone location):
```powershell
$repo = "F:\Abdo Khaled projects\Qeema_Node_Projects\Khodny_ma3ak"
```

## 1. Dependencies
```powershell
Set-Location "$repo\dashboard"; npm ci
Set-Location "$repo\backend";   npm ci
```

## 2. Create the dedicated databases (once)
The MySQL root password is **not** assumed empty. Use the Laragon MySQL client with your own credentials, or the bundled binary:
```powershell
& "C:\laragon\bin\mysql\mysql-8.0.30-winx64\bin\mysql.exe" -u root -p
```
Then, preferably with a dedicated user instead of root:
```sql
CREATE DATABASE IF NOT EXISTS khodny_maak_dev  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS khodny_maak_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'khodny_dev'@'localhost' IDENTIFIED BY '<choose-a-strong-password>';
GRANT ALL PRIVILEGES ON khodny_maak_dev.*  TO 'khodny_dev'@'localhost';
GRANT ALL PRIVILEGES ON khodny_maak_test.* TO 'khodny_dev'@'localhost';
FLUSH PRIVILEGES;
```
`prisma migrate dev` also needs a shadow database; when migrations start (Phase 02) grant privileges on `khodny_maak_dev_shadow` too.

## 3. Backend environment
```powershell
Set-Location "$repo\backend"
Copy-Item .env.example .env       # .env is git-ignored
notepad .env                      # replace CHANGE_ME_* (URL-encode special characters in the password)
npm run prisma:generate
npm run db:check                  # read-only SELECT 1 against DATABASE_URL
npm run dev                       # http://localhost:4000
```
Smoke test:
```powershell
Invoke-RestMethod http://localhost:4000/api/v1/health
Invoke-RestMethod http://localhost:4000/api/v1/readiness   # 503 until the database is reachable
Start-Process http://localhost:4000/api/docs
```

## 3a. Phase 03 auth configuration (required by the API process)
`backend/.env` needs two different random secrets (the API refuses to start without them; the worker does not need them):
```powershell
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); "AUTH_JWT_SECRET=$([Convert]::ToBase64String($b))"
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); "AUTH_HMAC_SECRET=$([Convert]::ToBase64String($b))"
```
Paste both lines into `backend/.env` (never commit). To try mobile sign-in locally set `SMS_PROVIDER=console` (development only: the code is printed to the API log). Note that the identity tables are **not** on the development database until the identity migration is approved; until then those endpoints answer `503 SCHEMA_NOT_MIGRATED`. The full flow runs in `npm run test:real` against the test database.

Migration state: `npx prisma migrate status` must report the infrastructure migration as applied and the schema up to date. Do **not** run `prisma migrate dev` (it would generate and apply the identity proposal).

## 3a-bis. Phase 03b: document encryption and private storage
The API also needs `DOCUMENT_ENCRYPTION_KEY` (32 random bytes, base64) in `backend/.env`:
```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); "DOCUMENT_ENCRYPTION_KEY=$([Convert]::ToBase64String($b))"
```
Documents are stored encrypted under `backend/storage/private` (git-ignored) unless `PRIVATE_STORAGE_DIR` is set. Development migration state: infrastructure + identity migrations **applied** and seeded (no accounts). Create a first admin manually when needed:
```powershell
$env:ADMIN_BOOTSTRAP_PASSWORD = '<strong password you choose>'
node scripts/create-admin.mjs --email you@example.com --name "Your Name" --role SUPER_ADMIN
Remove-Item Env:ADMIN_BOOTSTRAP_PASSWORD
```
The Phase 03b tables are a proposal (test DB only), so captain/vehicle/document/verification endpoints answer `503 SCHEMA_NOT_MIGRATED` on development. Orphan report: `node scripts/storage-orphans.mjs` (dry run).

## 3b. Shadow database (needed only when migrations start)
`prisma.config.js` reads `SHADOW_DATABASE_URL` (a separate, disposable `khodny_maak_shadow` database, never the dev one). `migrate dev` creates and drops tables in it. Grant your dev user privileges on it:
```sql
CREATE DATABASE IF NOT EXISTS khodny_maak_shadow CHARACTER SET utf8mb4;
GRANT ALL PRIVILEGES ON khodny_maak_shadow.* TO 'khodny_dev'@'localhost';
```
The infrastructure migration is applied to `khodny_maak_dev` (Phase 03). The identity migration is a proposal (`docs/architecture/infrastructure/IDENTITY_MIGRATION_PROPOSAL.md`).

## 3c. Valkey (optional for plain API development, required for the worker)
Not installed by this repo. Install options (Docker, WSL2, Laragon Redis 5 for dev only) and the exact commands are in `docs/architecture/infrastructure/VALKEY_AND_QUEUES.md`. Then set `VALKEY_URL` in `backend/.env` and run API and worker in two terminals:
```powershell
Set-Location "$repo\backend"; npm run dev:api
Set-Location "$repo\backend"; npm run dev:worker     # fails fast with a clear log line if MySQL or Valkey is unreachable
```
Without `VALKEY_URL` the API still starts (process-local rate limiting, readiness shows `cache`/`queue` as `disabled`); the worker needs it.

## 3d. Real-service tests (`npm run test:real`)
Uses `TEST_DATABASE_URL` (name must end with `_test`, host local) and a **disposable** `TEST_VALKEY_URL`. The runner creates the *proposed* infrastructure tables in the empty test database, runs `tests/real`, then drops only those tables. It refuses to start if the test database holds other tables. Tests that lack a service are reported **skipped with `BLOCKED:`**, never passed.
Current setup: Valkey 8.1.11 in Docker (`khodny-maak-valkey`, port 6380) with `TEST_VALKEY_URL` in `backend/.env`. The suite namespaces everything it creates (unique prefix) and deletes only its own keys, so it can share a development Valkey; never point it at a production server.
```powershell
docker run -d --name khodny-maak-valkey -p 127.0.0.1:6380:6379 valkey/valkey:8.1.11 valkey-server --appendonly yes --maxmemory-policy noeviction   # once
docker exec khodny-maak-valkey valkey-cli ping                                                                                              # PONG
Set-Location "$repo\backend"; npm run test:real      # 45+ real tests: MySQL *_test + Valkey, incl. hard-killed child processes
```
Linux signal check (own temporary container, no repo changes): mount `backend` read-only in `node:24-slim`, start `node src/server.js` / `node src/worker.js`, send `kill -TERM` / `kill -INT`, expect exit code 0 and `shutdown complete` (see WORKERS_AND_RECOVERY.md).

## 4. Dashboard (independent, mock mode)
```powershell
Set-Location "$repo\dashboard"
npm run dev          # http://localhost:5173, no backend needed
```
The dashboard does not call the backend in Phase 01. Demo login is in the root `CLAUDE.md`.

## 5. Checks
```powershell
Set-Location "$repo\dashboard"; npm run typecheck; npm run lint; npm test; npm run build; npm run test:e2e
Set-Location "$repo\backend";   npm run check:syntax; npm run lint; npm test; npm run prisma:validate; npm run db:check
# optional, needs a disposable Valkey (see 3d): npm run test:real
```

## Safety
Never run `prisma migrate reset`, `db push --force-reset`, or any DROP against a database you did not create for this project. Domain migrations are not run in Phase 01.
