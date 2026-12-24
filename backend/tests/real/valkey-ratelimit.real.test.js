// REAL Valkey/Redis tests: connection lifecycle, distributed rate limiting, dependency failure.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { buildTestApp } from '../helpers.js';
import { createValkeyRateLimitStore } from '../../src/infrastructure/valkey/rate-limit.store.js';
import { createValkey } from '../../src/infrastructure/valkey/valkey.js';
import { parseEnv } from '../../src/config/env.js';
import { blockedValkey, realEnv, openValkey, deleteByPrefix, silentLogger, sleep } from './helpers.js';

describe('Valkey (real)', { skip: blockedValkey }, () => {
  const env = realEnv();
  const managers = [];
  const mk = (name) => { const m = openValkey(env, name); managers.push(m); return m; };
  after(async () => {
    const cleaner = openValkey(env, 'cleanup');
    await deleteByPrefix(cleaner, env);
    await cleaner.close();
    await Promise.all(managers.map((m) => m.close().catch(() => {})));
  });

  test('connection lifecycle: connects lazily, pings, closes, and refuses use after close', async () => {
    const v = mk('lifecycle');
    assert.equal(await v.ping('cache'), 'up');
    assert.equal(await v.ping('queue'), 'up');
    await v.close();
    assert.throws(() => v.client('cache'), /closed/);
    await assert.rejects(() => v.ready('cache'), /closed/);
  });

  test('connections carry names for CLIENT LIST', async () => {
    const v = mk('named');
    await v.ping('cache');
    const list = await (await v.ready('cache')).client('LIST');
    assert.match(list, /name=khodny:named:cache:\d+/);
  });

  test('unreachable server: ping fails fast within the bound, no hang', async () => {
    const dead = createValkey(parseEnv({ NODE_ENV: 'test', VALKEY_URL: 'redis://127.0.0.1:1', VALKEY_CONNECT_TIMEOUT_MS: '300' }), silentLogger());
    const t0 = Date.now();
    await assert.rejects(dead.ping('cache', 500));
    assert.ok(Date.now() - t0 < 2000);
    await dead.close();
  });

  test('rate-limit store is atomic: 60 concurrent hits yield counts 1..60 exactly once', async () => {
    const v = mk('rl-atomic');
    const store = createValkeyRateLimitStore(() => v.ready('cache'));
    const key = `${env.VALKEY_KEY_PREFIX}:rl:atomic:ip`;
    const res = await Promise.all(Array.from({ length: 60 }, () => store.hit(key, 5000)));
    assert.deepEqual(res.map((r) => r.count).sort((a, b) => a - b), Array.from({ length: 60 }, (_, i) => i + 1));
  });

  test('limits are shared across two API instances and expire with the window', async () => {
    const e = realEnv({ RATE_LIMIT_MAX: '3', RATE_LIMIT_WINDOW_MS: '1500' });
    const v1 = mk('api-1');
    const v2 = mk('api-2');
    const a1 = buildTestApp({ envOverrides: { RATE_LIMIT_MAX: '3', RATE_LIMIT_WINDOW_MS: '1500' }, rateLimitStore: createValkeyRateLimitStore(() => v1.ready('cache')) }).app;
    const a2 = buildTestApp({ envOverrides: { RATE_LIMIT_MAX: '3', RATE_LIMIT_WINDOW_MS: '1500' }, rateLimitStore: createValkeyRateLimitStore(() => v2.ready('cache')) }).app;
    void e;
    const codes = [];
    for (const app of [a1, a2, a1, a2, a1]) codes.push((await request(app).get('/api/v1/nope')).status);
    assert.deepEqual(codes, [404, 404, 404, 429, 429], 'the 4th request (on the OTHER instance) must be limited');
    const limited = await request(a2).get('/api/v1/nope');
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers['retry-after']) >= 1);
    await sleep(1700);
    assert.equal((await request(a1).get('/api/v1/nope')).status, 404, 'window expired');
  });

  test('Valkey outage: fail-closed policy returns controlled 503, health stays 200', async () => {
    const dead = createValkey(parseEnv({ NODE_ENV: 'test', VALKEY_URL: 'redis://127.0.0.1:1', VALKEY_COMMAND_TIMEOUT_MS: '300' }), silentLogger());
    const store = createValkeyRateLimitStore(() => dead.ready('cache'));
    const { app } = buildTestApp({ rateLimitStore: store });
    const limited = await request(app).get('/api/v1/nope');
    assert.equal(limited.status, 503);
    assert.equal(limited.body.error.code, 'RATE_LIMIT_UNAVAILABLE');
    assert.equal((await request(app).get('/api/v1/health')).status, 200);
    const open = buildTestApp({ envOverrides: { RATE_LIMIT_FAIL_MODE: 'open' }, rateLimitStore: store }).app;
    assert.equal((await request(open).get('/api/v1/nope')).status, 404, 'fail-open policy lets the request through');
    await dead.close();
  });

  test('readiness reflects real Valkey state without leaking details', async () => {
    const up = mk('ready-up');
    const ok = buildTestApp({ envOverrides: { VALKEY_URL: process.env.TEST_VALKEY_URL, VALKEY_REQUIRED: 'true' }, valkey: up });
    const r = await request(ok.app).get('/api/v1/readiness');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data.checks, { database: 'up', cache: 'up', queue: 'up' });
    const deadMgr = createValkey(parseEnv({ NODE_ENV: 'test', VALKEY_URL: 'redis://:s3cret@127.0.0.1:1', VALKEY_REQUIRED: 'true' }), silentLogger());
    const bad = buildTestApp({ envOverrides: { VALKEY_URL: 'redis://:s3cret@127.0.0.1:1', VALKEY_REQUIRED: 'true', READINESS_TIMEOUT_MS: '500' }, valkey: deadMgr });
    const rb = await request(bad.app).get('/api/v1/readiness');
    assert.equal(rb.status, 503);
    assert.ok(!JSON.stringify(rb.body).includes('s3cret'));
    await deadMgr.close();
  });
});
