# Valkey, BullMQ and Rate Limiting

## Local environment findings (this machine)
| Option | Status |
|---|---|
| Native Valkey / Redis on `PATH` | not installed |
| Laragon Redis | `C:\laragon\bin\redis\redis-x64-5.0.14.1`, **Redis 5.0.14** (not Valkey). BullMQ 6.9 minimum is 5.0.0 (works), recommended is 6.2+ |
| WSL2 | only the `docker-desktop` distro, stopped; no Linux distro |
| Docker Desktop | installed, engine **not running** |
Nothing was installed or started as a service. For the Phase 02 tests a **disposable Laragon Redis process** was started on port 6390 (no persistence, loopback only, temp dir) and stopped afterwards. Results from it prove protocol/BullMQ compatibility, **not** Valkey-specific behaviour.

## Current local setup (Phase 02.1, verified)
Docker container `khodny-maak-valkey` (`valkey/valkey:8.1.11`, `127.0.0.1:6380 -> 6379`, `maxmemory-policy noeviction`, `appendonly yes`). `backend/.env` has `VALKEY_URL` and `TEST_VALKEY_URL` pointing at it. The Laragon Redis 5 server is **no longer used**. The real test suite shares this server and isolates itself by a unique key/queue prefix per test file and deletes only keys under its own prefix (no `FLUSH*` anywhere; asserted in review). Other containers on the machine are not touched.

## Recommended local setup (pick one; Valkey 8.x)
**A. Docker (optional, if you already use Docker Desktop)**
```powershell
# start Docker Desktop first
docker run -d --name khodny-valkey -p 127.0.0.1:6379:6379 -v khodny-valkey-data:/data valkey/valkey:8 `
  valkey-server --appendonly yes --maxmemory-policy noeviction --requirepass "<choose-a-password>"
```
**B. WSL2 (no Docker)**
```powershell
wsl --install -d Ubuntu            # once, reboot if asked
wsl -d Ubuntu
# inside Ubuntu (valkey is packaged in recent Ubuntu/Debian; otherwise use the official release tarball)
sudo apt update && sudo apt install -y valkey
sudo sed -i 's/^# *maxmemory-policy.*/maxmemory-policy noeviction/; s/^appendonly no/appendonly yes/' /etc/valkey/valkey.conf
sudo service valkey-server start   # reachable from Windows at 127.0.0.1:6379 with WSL2 localhost forwarding
```
**C. Laragon Redis 5 (development only, below the recommended 6.2)**
```powershell
& "C:\laragon\bin\redis\redis-x64-5.0.14.1\redis-server.exe" --port 6379 --bind 127.0.0.1 --maxmemory-policy noeviction --appendonly yes --dir "$env:LOCALAPPDATA\khodny-redis"
```
Then in `backend/.env`: `VALKEY_URL=redis://:<password>@127.0.0.1:6379` (omit the password part only for a loopback-only dev server) and optionally `TEST_VALKEY_URL=redis://127.0.0.1:6380` for a **separate disposable** instance used by `npm run test:real`.

## Configuration
| Variable | Purpose |
|---|---|
| `VALKEY_URL` | one server for both roles (dev) |
| `VALKEY_CACHE_URL` / `VALKEY_QUEUE_URL` | separate servers (production). Default to `VALKEY_URL` |
| `rediss://` | enables TLS (SNI = host); `VALKEY_TLS_REJECT_UNAUTHORIZED=true` by default |
| `VALKEY_REQUIRED` | readiness requires Valkey (default **true in production**, false elsewhere) |
| `VALKEY_CONNECT_TIMEOUT_MS`, `VALKEY_COMMAND_TIMEOUT_MS` | bounds |
| `VALKEY_KEY_PREFIX`, `QUEUE_PREFIX` | key namespaces (tests use unique ones) |
| `TEST_VALKEY_URL` | disposable server for `npm run test:real` only |
Credentials live only in the URL (userinfo, URL-encoded). Logs strip `//user:pass@` and never print URLs.

## Logical clients (`src/infrastructure/valkey/valkey.js`)
| Client | Used by | Behaviour |
|---|---|---|
| `cache` | rate limiter, future cache | **fail fast**: no offline queue, 1 retry, command timeout 1.5 s. `ready('cache')` waits for the first connection, but rejects immediately while reconnecting, so outages become controlled errors in milliseconds |
| `queue` | API-side BullMQ producers, outbox publisher, readiness | bounded retries (3), command timeout >= 3 s |
| `worker` | BullMQ workers | `maxRetriesPerRequest = null` (BullMQ requirement for blocking commands) |
Connections are lazy, named `khodny:<process>:<role>:<pid>`, reconnect with capped exponential backoff (200 ms ... 5 s, never gives up), and are closed on shutdown (`QUIT`, then hard disconnect after 2 s).

## Server requirements
- **Queue server**: `maxmemory-policy noeviction` (jobs must never be evicted; the app warns at worker start if it is not set), persistence on (`appendonly yes`, `appendfsync everysec`; add RDB snapshots), memory headroom alarms, no shared use with disposable cache data in production.
- **Cache server**: may use `allkeys-lru`; losing it only resets rate-limit counters.
- Both: bind to a private interface, `requirepass`/ACL users, TLS when traffic leaves the host. Valkey outage never loses business data: events remain in MySQL outbox.

## Distributed rate limiting
`src/middlewares/rate-limit.middleware.js` + `valkey/rate-limit.store.js`. Atomic fixed window via one Lua script (`INCR` + `PEXPIRE`), key `<prefix>:rl:<policy>:<client ip>`, window expiry set by the first hit, so keys self-clean. Counters are shared by every API instance (verified with two app instances on one Valkey).
- **Client IP / trusted proxy**: `req.ip`. `TRUST_PROXY=false` (default) uses the socket address and ignores `X-Forwarded-For`; behind Nginx set a hop count (`1`) or the proxy addresses (`loopback,10.0.0.0/8`). Blanket `true` is **rejected** by env validation because it lets any client spoof its IP. Nginx must overwrite (not append to) `X-Forwarded-For` with `$remote_addr`.
- **Failure policy** (`RATE_LIMIT_FAIL_MODE`, per-policy `failMode`): `closed` (default; mandatory for login/OTP/QR/financial policies) answers `503 RATE_LIMIT_UNAVAILABLE`; `open` allows and warns (only for harmless reads). `/health` and `/readiness` are mounted before the limiter and always work.
- **Store selection** (`RATE_LIMIT_STORE`): `auto` = Valkey when a cache endpoint exists, else process-local memory (development only; rejected in production).
- Future auth policies create extra limiters: `createRateLimiter({ name: 'auth.login', limit: 5, windowMs: 60_000, keyGenerator: ..., failMode: 'closed' })`.

## BullMQ (`src/infrastructure/queue`)
- `queues.js`: catalogue (`domain-events` only) and default job options: `attempts=5`, exponential backoff from 2 s, completed jobs kept 24 h / 5000, failed kept 14 d / 10000 (all env-configurable). Failed jobs are **kept** for inspection/replay.
- `queue.factory.js`: single place that applies prefix, options and logging (`completed`, `failed` with attempt/max, `stalled`, `error`).
- `queue.registry.js`: owns every Queue/Worker/QueueEvents of a process; producers and workers get different connections; `close()` waits for in-flight jobs, then closes producers.
- Concurrency: `WORKER_CONCURRENCY` (default 5). Jobs are at-least-once (stalled jobs re-run), so processors must be idempotent.
- Extension: add a name to `QUEUE_NAMES`, register a processor in `workers/runtime.js`. No business queue exists yet.
