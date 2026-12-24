// MOCKED / pure-logic tests: no MySQL, no Valkey. Real-service equivalents live in tests/real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
const PROD_AUTH = { AUTH_JWT_SECRET: 'j'.repeat(40), AUTH_HMAC_SECRET: 'h'.repeat(40), DOCUMENT_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
import { parseEnv } from '../../src/config/env.js';
import { buildConnectionOptions } from '../../src/infrastructure/valkey/valkey.js';
import { createMemoryRateLimitStore } from '../../src/infrastructure/valkey/rate-limit.store.js';
import { createRateLimiter } from '../../src/middlewares/rate-limit.middleware.js';
import { defaultJobOptions } from '../../src/infrastructure/queue/queues.js';
import { createEventRegistry, EventValidationError } from '../../src/infrastructure/events/event.registry.js';
import { createEventBus } from '../../src/infrastructure/events/event-bus.js';
import { computeBackoffMs, rowToEnvelope, createOutboxPublisher } from '../../src/infrastructure/events/outbox.publisher.js';
import { canonicalize, fingerprintRequest, createIdempotencyService } from '../../src/infrastructure/idempotency/idempotency.service.js';
import { idempotent } from '../../src/middlewares/idempotency.middleware.js';
import { findSensitivePaths, sanitizeError } from '../../src/utils/sensitive.js';
import { testEnv } from '../helpers.js';

const silent = { warn() {}, info() {}, error() {}, debug() {}, child() { return silent; } };

test('valkey options: roles differ, TLS and auth derived from the URL, connections are named', () => {
  const env = parseEnv({ VALKEY_CACHE_URL: 'rediss://user:p%40ss@cache.internal:6380/2', VALKEY_QUEUE_URL: 'redis://queue.internal:6379' });
  const cache = buildConnectionOptions(env, 'cache', { processName: 'api' });
  assert.equal(cache.host, 'cache.internal');
  assert.equal(cache.port, 6380);
  assert.equal(cache.password, 'p@ss');
  assert.equal(cache.username, 'user');
  assert.equal(cache.db, 2);
  assert.equal(cache.tls.rejectUnauthorized, true);
  assert.equal(cache.enableOfflineQueue, false, 'cache fails fast');
  assert.match(cache.connectionName, /^khodny:api:cache:\d+$/);
  const queue = buildConnectionOptions(env, 'queue');
  assert.equal(queue.tls, undefined);
  assert.equal(buildConnectionOptions(env, 'worker').maxRetriesPerRequest, null, 'BullMQ worker requirement');
  assert.notEqual(queue.host, cache.host, 'separate cache/queue endpoints supported');
  assert.equal(buildConnectionOptions(parseEnv({}), 'cache'), null);
  assert.equal(cache.retryStrategy(1), 200);
  assert.equal(cache.retryStrategy(50), 5000, 'reconnect delay is capped');
});

test('env: Valkey URLs, prod requirements, trust proxy rules', () => {
  assert.throws(() => parseEnv({ VALKEY_URL: 'http://x' }), /redis/);
  assert.throws(() => parseEnv({ NODE_ENV: 'production', ...PROD_AUTH, DATABASE_URL: 'mysql://u:p@h/d' }), /VALKEY_URL/);
  assert.throws(() => parseEnv({ NODE_ENV: 'production', ...PROD_AUTH, DATABASE_URL: 'mysql://u:p@h/d', VALKEY_URL: 'redis://h', RATE_LIMIT_STORE: 'memory' }), /process-local/);
  assert.equal(parseEnv({ NODE_ENV: 'production', ...PROD_AUTH, DATABASE_URL: 'mysql://u:p@h/d', VALKEY_URL: 'redis://h' }).VALKEY_REQUIRED, true);
  assert.equal(parseEnv({ VALKEY_URL: 'redis://h' }).VALKEY_QUEUE_URL, 'redis://h');
  assert.throws(() => parseEnv({ TRUST_PROXY: 'true' }), /not "true"/);
  assert.equal(parseEnv({ TRUST_PROXY: '1' }).TRUST_PROXY, 1);
  assert.deepEqual(parseEnv({ TRUST_PROXY: 'loopback, 10.0.0.0/8' }).TRUST_PROXY, ['loopback', '10.0.0.0/8']);
  assert.throws(() => parseEnv({ TRUST_PROXY: 'not-an-ip' }), /invalid proxy/);
  assert.throws(() => parseEnv({ DATABASE_URL: 'mysql://u:p@h/d', SHADOW_DATABASE_URL: 'mysql://u:p@h/d' }), /different database/);
});

test('queue defaults: bounded attempts, exponential backoff, bounded retention', () => {
  const o = defaultJobOptions(testEnv());
  assert.equal(o.attempts, 5);
  assert.deepEqual(o.backoff, { type: 'exponential', delay: 2000 });
  assert.ok(o.removeOnComplete.age > 0 && o.removeOnFail.age > o.removeOnComplete.age);
});

test('memory rate store counts per key and resets after the window', async () => {
  const s = createMemoryRateLimitStore();
  assert.equal((await s.hit('k', 30)).count, 1);
  assert.equal((await s.hit('k', 30)).count, 2);
  assert.equal((await s.hit('other', 30)).count, 1);
  await new Promise((r) => setTimeout(r, 45));
  assert.equal((await s.hit('k', 30)).count, 1);
});

const runLimiter = (mw, req = { ip: '1.2.3.4', id: 'r1' }) => new Promise((resolve) => {
  const headers = {};
  const res = { setHeader: (k, v) => { headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b, headers }); }, req };
  mw(req, res, (err) => resolve({ next: true, err, headers }));
});

test('rate limiter: fail-closed on store error, fail-open only when configured, 429 over limit', async () => {
  const env = testEnv();
  const broken = { hit: async () => { throw new Error('ECONNREFUSED'); } };
  const closed = await runLimiter(createRateLimiter({ store: broken, env, logger: silent }));
  assert.equal(closed.err.statusCode, 503);
  assert.equal(closed.err.code, 'RATE_LIMIT_UNAVAILABLE');
  const open = await runLimiter(createRateLimiter({ store: broken, env, logger: silent, failMode: 'open' }));
  assert.equal(open.next, true);
  assert.equal(open.err, undefined);
  const lim = createRateLimiter({ store: createMemoryRateLimitStore(), env, logger: silent, limit: 1 });
  assert.equal((await runLimiter(lim)).next, true);
  const over = await runLimiter(lim);
  assert.equal(over.status, 429);
  assert.ok(over.headers['Retry-After']);
});

test('event registry: versioned contracts, envelope and payload validation, sensitive payloads refused', () => {
  const r = createEventRegistry();
  r.define({ type: 'x.created', version: 1, payload: z.object({ ref: z.string() }) });
  const base = { id: crypto.randomUUID(), type: 'x.created', version: 1, aggregate: { type: 'x', id: '1' }, occurredAt: new Date().toISOString(), payload: { ref: 'a' } };
  assert.equal(r.validate(base).payload.ref, 'a');
  assert.throws(() => r.validate({ ...base, version: 2 }), /unknown event contract/);
  assert.throws(() => r.validate({ ...base, payload: {} }), EventValidationError);
  assert.throws(() => r.validate({ ...base, id: 'nope' }), /envelope/);
  assert.throws(() => r.validate({ ...base, type: 'BadType' }), /envelope/);
  assert.throws(() => r.define({ type: 'x.created', version: 1, payload: z.object({}) }), /already defined/);
  r.define({ type: 'x.created', version: 2, payload: z.object({ ref: z.string(), extra: z.number() }) });
  assert.equal(r.validate({ ...base, version: 2, payload: { ref: 'a', extra: 1 } }).version, 2);
  r.define({ type: 'x.leaky', version: 1, payload: z.object({ password: z.string() }) });
  assert.throws(() => r.validate({ ...base, type: 'x.leaky', payload: { password: 'p' } }), /sensitive/);
});

test('event bus: publish inserts through the CALLER transaction; dispatch is per-consumer deduplicated (fake repos)', async () => {
  const r = createEventRegistry();
  r.define({ type: 'x.created', version: 1, payload: z.object({ ref: z.string() }) });
  const inserted = [];
  const tx = { marker: 'tx' };
  const outbox = { insert: async (t, e) => { inserted.push([t, e]); } };
  const seen = new Set();
  const processed = {
    runOnce: async (_p, key, fn) => { const k = `${key.eventId}|${key.consumer}`; if (seen.has(k)) return { status: 'duplicate' }; seen.add(k); return { status: 'processed', result: await fn({ tx: 1 }) }; },
    runExternal: async () => ({ status: 'processed' }),
  };
  const bus = createEventBus({ registry: r, outbox, processed, prisma: {}, logger: silent });
  const env1 = await bus.publish(tx, { type: 'x.created', aggregate: { type: 'x', id: '1' }, payload: { ref: 'a' } });
  assert.equal(inserted[0][0], tx);
  assert.equal(inserted[0][1].id, env1.id);
  await assert.rejects(bus.publish(tx, { type: 'x.created', aggregate: { type: 'x', id: '1' }, payload: {} }), EventValidationError);
  assert.equal(inserted.length, 1, 'invalid events are never inserted');
  let calls = 0;
  bus.subscribe({ consumer: 'mod.one', type: 'x.created', handler: async () => { calls += 1; } });
  assert.throws(() => bus.subscribe({ consumer: 'BAD', type: 'x.created', handler() {} }), /invalid consumer/);
  assert.throws(() => bus.subscribe({ consumer: 'mod.one', type: 'x.created', handler() {} }), /already subscribed/);
  await bus.dispatch(env1);
  await bus.dispatch(env1);
  assert.equal(calls, 1);
  await assert.rejects(bus.dispatch({ ...env1, payload: {} }), (e) => e.name === 'UnrecoverableError');
});

test('outbox backoff grows exponentially with jitter and is capped', () => {
  const s = { baseMs: 1000, maxMs: 10_000 };
  assert.equal(computeBackoffMs(1, s, () => 0.5), 1000);
  assert.equal(computeBackoffMs(3, s, () => 0.5), 4000);
  assert.equal(computeBackoffMs(20, s, () => 0.5), 10_000);
  assert.ok(computeBackoffMs(2, s, () => 0) >= 1600 && computeBackoffMs(2, s, () => 1) <= 2400);
});

test('outbox publisher (fake repo): success marks published, queue failure marks failed with retry delay, deterministic jobId', async () => {
  const row = { id: crypto.randomUUID(), eventType: 'x.created', eventVersion: 1, aggregateType: 'x', aggregateId: '1', correlationId: null, causationId: null, payload: { a: 1 }, occurredAt: new Date(), attemptCount: 2 };
  const calls = [];
  const repo = {
    failExhausted: async () => 0,
    claimBatch: async () => [{ row, claimToken: 'tok' }],
    markPublished: async (...a) => { calls.push(['published', a[1], a[2]]); return true; },
    markFailed: async (_p, id, token, err, opts) => { calls.push(['failed', id, token, err.message, opts.retryDelayMs > 0]); return true; },
    stats: async () => ({ counts: { PENDING: 0, PUBLISHING: 0, PUBLISHED: 0, FAILED: 0 }, oldestUnpublishedLagMs: 0 }),
  };
  const added = [];
  const queue = { add: async (name, data, opts) => { added.push([name, data.id, opts.jobId]); } };
  const env = testEnv();
  await createOutboxPublisher({ prisma: {}, repository: repo, getQueue: () => queue, env, logger: silent }).publishOnce();
  assert.deepEqual(added[0], ['x.created', row.id, row.id]);
  assert.deepEqual(calls[0], ['published', row.id, 'tok']);
  assert.equal(rowToEnvelope(row).aggregate.id, '1');
  await createOutboxPublisher({ prisma: {}, repository: repo, getQueue: () => ({ add: async () => { throw new Error('valkey down'); } }), env, logger: silent }).publishOnce();
  assert.deepEqual(calls[1], ['failed', row.id, 'tok', 'valkey down', true]);
});

test('outbox publisher stop() waits for the running cycle (graceful shutdown)', async () => {
  let finished = false;
  const repo = {
    failExhausted: async () => 0,
    claimBatch: async () => { await new Promise((r) => setTimeout(r, 150)); finished = true; return []; },
    stats: async () => ({ counts: { PENDING: 0, PUBLISHING: 0, PUBLISHED: 0, FAILED: 0 }, oldestUnpublishedLagMs: 0 }),
  };
  const pub = createOutboxPublisher({ prisma: {}, repository: repo, getQueue: () => ({}), env: testEnv({ OUTBOX_POLL_INTERVAL_MS: '60000' }), logger: silent });
  pub.start();
  await new Promise((r) => setTimeout(r, 20));
  await pub.stop();
  assert.equal(finished, true);
});

test('idempotency fingerprint is canonical: key order irrelevant, any difference changes it, secrets never stored', () => {
  assert.equal(canonicalize({ b: 1, a: { d: 1, c: [2, { z: 1, y: 2 }] } }), canonicalize({ a: { c: [2, { y: 2, z: 1 }], d: 1 }, b: 1 }));
  const f = (body) => fingerprintRequest({ method: 'post', operation: 'op', body });
  assert.equal(f({ a: 1, b: 2 }), f({ b: 2, a: 1 }));
  assert.notEqual(f({ a: 1 }), f({ a: 2 }));
  assert.notEqual(fingerprintRequest({ method: 'POST', operation: 'a', body: {} }), fingerprintRequest({ method: 'POST', operation: 'b', body: {} }));
  assert.match(f({}), /^[0-9a-f]{64}$/);
});

test('idempotency service validates inputs before touching the database', async () => {
  const svc = createIdempotencyService({ prisma: {}, env: testEnv(), logger: silent });
  await assert.rejects(svc.execute({ actorId: '', operation: 'o', key: 'k'.repeat(20), fingerprint: 'f', run() {} }), /authenticated actorId/);
  await assert.rejects(svc.execute({ actorId: 'a', operation: 'o', key: 'short', fingerprint: 'f', run() {} }), (e) => e.statusCode === 400);
});

test('idempotent() middleware: refuses without server-side auth even if the client sends an actor, mocked service', async () => {
  const mw = idempotent({ service: { execute: async () => { throw new Error('must not be called'); } }, operation: 'o', handler: async () => ({}) });
  const call = (req) => new Promise((resolve) => mw({ get: (h) => req.headers[h], params: {}, query: {}, body: {}, method: 'POST', ...req }, { setHeader() {} }, resolve));
  const err1 = await call({ headers: { 'idempotency-key': 'k'.repeat(20), 'x-user-id': 'admin' } });
  assert.equal(err1.statusCode, 401);
  const err2 = await call({ headers: {}, auth: { userId: 'u1' } });
  assert.equal(err2.statusCode, 400);
});

test('sensitive helpers: key scan and error sanitising', () => {
  assert.deepEqual(findSensitivePaths({ a: { password: 1, ok: 2 }, list: [{ qrToken: 'x' }], authorization: 'y' }).sort(), ['a.password', 'authorization', 'list.0.qrToken']);
  assert.deepEqual(findSensitivePaths({ bookingId: 'x', amount: 5, status: 'ok' }), []);
  const s = sanitizeError(new Error('failed redis://:pw@10.0.0.1:6379 password=hunter2 token: abc'));
  assert.ok(!/pw@|10\.0\.0\.1|hunter2|abc/.test(s), s);
});
