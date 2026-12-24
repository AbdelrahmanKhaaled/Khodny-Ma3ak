// REAL-service test helpers. These tests need local MySQL (*_test database) and Valkey/Redis.
// Missing services => tests are reported as skipped with a "BLOCKED:" reason, never as passed.
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rm, rmdir } from 'node:fs/promises';
import { config } from 'dotenv';
import { parseEnv } from '../../src/config/env.js';
import { createLogger } from '../../src/config/logger.js';
import { createDatabase } from '../../src/infrastructure/database/prisma.js';
import { createValkey } from '../../src/infrastructure/valkey/valkey.js';
import { assertDisposable, emptyTestTables } from '../../scripts/lib/test-db.mjs';

config({ quiet: true });

export const HAS_DB = Boolean(process.env.TEST_DATABASE_URL) && process.env.TEST_SCHEMA_READY !== undefined;
export const HAS_VALKEY = Boolean(process.env.TEST_VALKEY_URL);
export const blockedDb = HAS_DB ? false : 'BLOCKED: real MySQL test schema not available (run npm run test:real)';
export const blockedValkey = HAS_VALKEY ? false : 'BLOCKED: TEST_VALKEY_URL not set';
export const blockedAny = blockedDb || blockedValkey;

export const uniq = () => randomBytes(4).toString('hex');

export function realEnv(overrides = {}) {
  const ns = `t${uniq()}`;
  return parseEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: undefined,
    TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
    VALKEY_URL: process.env.TEST_VALKEY_URL,
    QUEUE_PREFIX: ns,
    VALKEY_KEY_PREFIX: ns,
    QUEUE_BACKOFF_MS: '50',
    QUEUE_JOB_ATTEMPTS: '3',
    OUTBOX_POLL_INTERVAL_MS: '100',
    OUTBOX_BACKOFF_BASE_MS: '50',
    OUTBOX_BACKOFF_MAX_MS: '200',
    OUTBOX_LEASE_MS: '1000',
    VALKEY_CONNECT_TIMEOUT_MS: '1500',
    ...overrides,
  });
}

export const silentLogger = () => createLogger({ LOG_LEVEL: 'silent', isProduction: false, isTest: true });

export async function openDb(env) {
  assertDisposable(process.env.TEST_DATABASE_URL);
  const db = createDatabase(env, silentLogger());
  const prisma = await db.getClient();
  return { db, prisma };
}

export async function cleanTables(prisma) {
  assertDisposable(process.env.TEST_DATABASE_URL);
  await emptyTestTables(prisma);
}

export function openValkey(env, processName = 'test') {
  return createValkey(env, silentLogger(), { processName });
}

/** Per-run random auth secrets and document key (never real values); private storage in a per-run temp dir. */
export const TEST_STORAGE_ROOT = join(tmpdir(), `khodny-test-storage-${randomBytes(4).toString('hex')}`);
export const TEST_AUTH = {
  AUTH_JWT_SECRET: randomBytes(48).toString('base64'),
  AUTH_HMAC_SECRET: randomBytes(48).toString('base64'),
  DOCUMENT_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  PRIVATE_STORAGE_DIR: TEST_STORAGE_ROOT,
};

/** Random, syntactically valid Egyptian mobile number (synthetic test data, not a real person). */
export const randomPhone = () => `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
export const toE164 = (national) => `+20${national.slice(1)}`;

/**
 * Full API (all Phase 03 modules) on the REAL test DB and REAL Valkey (unique key prefix), memory SMS adapter.
 * `storeOverride` lets a test inject a failing rate-limit store (outage simulation); `publicationPolicy` injects
 * the deterministic TEST-ONLY financial policy adapter (Phase 04).
 */
export async function buildRealApi(overrides = {}, { storeOverride, smsOverride, storageOverride, publicationPolicy } = {}) {
  const { buildTestApp } = await import('../helpers.js');
  const { buildApi } = await import('../../src/bootstrap/api.js');
  const { createValkeyRateLimitStore } = await import('../../src/infrastructure/valkey/rate-limit.store.js');
  const { createSmsSender } = await import('../../src/infrastructure/sms/sms.js');
  const base = { ...TEST_AUTH, SMS_PROVIDER: 'memory', ARGON2_MEMORY_KIB: '19456', ARGON2_TIME_COST: '2', RATE_LIMIT_MAX: '100000', AUTH_RATE_LIMIT_MAX: '100000', ...overrides };
  const env = realEnv(base);
  const logger = silentLogger();
  const { db, prisma } = await openDb(env);
  const valkey = openValkey(env, 'api-test');
  const rateLimitStore = storeOverride ?? createValkeyRateLimitStore(() => valkey.ready('cache'));
  const sms = smsOverride ?? createSmsSender(env, logger);
  const { createLocalPrivateStorage } = await import('../../src/infrastructure/storage/private-storage.js');
  const storageDir = join(TEST_STORAGE_ROOT, env.VALKEY_KEY_PREFIX);
  const storage = storageOverride ?? createLocalPrivateStorage({ rootDir: storageDir });
  const api = buildApi({ env, logger, prisma, rateLimitStore, sms, storage, publicationPolicy });
  const envOverrides = Object.fromEntries(Object.entries({ ...base, VALKEY_KEY_PREFIX: env.VALKEY_KEY_PREFIX }).map(([k, v]) => [k, String(v)]));
  const { app } = buildTestApp({ envOverrides, rateLimitStore, mountRoutes: api.mountRoutes });
  return {
    app, api, env, prisma, valkey, sms, storage, storageDir, s: api.services,
    async close() {
      await rm(storageDir, { recursive: true, force: true }); // this app's own temp storage only
      await rmdir(TEST_STORAGE_ROOT).catch(() => {}); // per-run root, removed only when empty
      await deleteByPrefix(valkey, env);
      await valkey.close();
      await db.disconnect();
    },
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function waitFor(fn, { timeoutMs = 8000, everyMs = 50 } = {}) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor timed out');
    await sleep(everyMs);
  }
}

/** Remove every key created under this test's prefix (never touches other keys). */
export async function deleteByPrefix(valkey, env) {
  const c = valkey.client('queue');
  for (const prefix of new Set([env.QUEUE_PREFIX, env.VALKEY_KEY_PREFIX])) {
    let cursor = '0';
    do {
      const [next, keys] = await c.scan(cursor, 'MATCH', `${prefix}:*`, 'COUNT', 200);
      cursor = next;
      if (keys.length) await c.del(...keys);
    } while (cursor !== '0');
  }
}
