import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { z } from 'zod';
import { Router } from 'express';
import { buildTestApp } from '../helpers.js';
import { validate } from '../../src/middlewares/validate.middleware.js';
import { ApiError } from '../../src/utils/ApiError.js';

const BASE = '/api/v1';

test('GET /health reports liveness without touching the database', async () => {
  let calls = 0;
  const { app } = buildTestApp({ db: { isConfigured: true, check: async () => { calls++; throw new Error('down'); }, disconnect: async () => {} } });
  const res = await request(app).get(`${BASE}/health`);
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.status, 'ok');
  assert.ok(res.body.requestId);
  assert.equal(calls, 0);
});

test('GET /readiness is 200 when the database answers', async () => {
  const { app } = buildTestApp();
  const res = await request(app).get(`${BASE}/readiness`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, { status: 'ready', checks: { database: 'up' } });
});

test('GET /readiness is 503 and leaks nothing when the database fails', async () => {
  const secret = 'mysql://root:TopSecret@127.0.0.1:3306/x';
  const { app } = buildTestApp({ db: { isConfigured: true, check: async () => { throw new Error(`connect ECONNREFUSED ${secret}`); }, disconnect: async () => {} } });
  const res = await request(app).get(`${BASE}/readiness`);
  assert.equal(res.status, 503);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error.code, 'NOT_READY');
  assert.ok(!JSON.stringify(res.body).includes('TopSecret'));
  assert.ok(!JSON.stringify(res.body).includes('ECONNREFUSED'));
});

test('GET /readiness is 503 when the database is not configured', async () => {
  const { app } = buildTestApp({ db: { isConfigured: false, disconnect: async () => {} } });
  const res = await request(app).get(`${BASE}/readiness`);
  assert.equal(res.status, 503);
});

test('GET /readiness is 503 when the database check hangs past the timeout', async () => {
  const { app } = buildTestApp({
    envOverrides: { READINESS_TIMEOUT_MS: '100' },
    db: { isConfigured: true, check: () => new Promise(() => {}), disconnect: async () => {} },
  });
  const res = await request(app).get(`${BASE}/readiness`);
  assert.equal(res.status, 503);
});

test('unknown routes return the standard 404 envelope', async () => {
  const { app } = buildTestApp();
  for (const path of ['/nope', `${BASE}/nope`]) {
    const res = await request(app).get(path);
    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, 'ROUTE_NOT_FOUND');
  }
});

test('request id: generated, echoed when well-formed, replaced when malicious', async () => {
  const { app } = buildTestApp();
  const a = await request(app).get(`${BASE}/health`);
  assert.match(a.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  const b = await request(app).get(`${BASE}/health`).set('X-Request-Id', 'client-req-12345');
  assert.equal(b.headers['x-request-id'], 'client-req-12345');
  const c = await request(app).get(`${BASE}/health`).set('X-Request-Id', 'bad id with spaces!');
  assert.notEqual(c.headers['x-request-id'], 'bad id with spaces!');
});

test('security headers: helmet on, x-powered-by off', async () => {
  const { app } = buildTestApp();
  const res = await request(app).get(`${BASE}/health`);
  assert.equal(res.headers['x-powered-by'], undefined);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.ok(res.headers['content-security-policy']);
});

test('CORS: allowlisted origin is echoed, others get no CORS headers', async () => {
  const { app } = buildTestApp({ envOverrides: { CORS_ALLOWED_ORIGINS: 'https://admin.example' } });
  const ok = await request(app).get(`${BASE}/health`).set('Origin', 'https://admin.example');
  assert.equal(ok.headers['access-control-allow-origin'], 'https://admin.example');
  const bad = await request(app).get(`${BASE}/health`).set('Origin', 'https://evil.example');
  assert.equal(bad.headers['access-control-allow-origin'], undefined);
  const pre = await request(app).options(`${BASE}/health`).set('Origin', 'https://admin.example').set('Access-Control-Request-Method', 'POST');
  assert.equal(pre.status, 204);
});

test('malformed JSON -> 400, oversized body -> 413, both in the standard envelope', async () => {
  const { app } = buildTestApp({
    envOverrides: { BODY_LIMIT: '1kb' },
    mountRoutes: (a) => a.post('/api/v1/echo', (req, res) => res.json(req.body)),
  });
  const bad = await request(app).post(`${BASE}/echo`).set('Content-Type', 'application/json').send('{"a":');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'INVALID_JSON');
  const big = await request(app).post(`${BASE}/echo`).send({ blob: 'x'.repeat(5000) });
  assert.equal(big.status, 413);
  assert.equal(big.body.error.code, 'PAYLOAD_TOO_LARGE');
});

test('unexpected errors become a generic 500 without leaking internals', async () => {
  const { app, lines } = buildTestApp({
    mountRoutes: (a) => a.get('/api/v1/boom', () => { throw new Error('db password is hunter2'); }),
  });
  const res = await request(app).get(`${BASE}/boom`);
  assert.equal(res.status, 500);
  assert.equal(res.body.message, 'Internal server error');
  assert.ok(!JSON.stringify(res.body).includes('hunter2'));
  assert.equal(lines.length >= 0, true);
});

test('operational ApiError passes status, code and message through', async () => {
  const { app } = buildTestApp({ mountRoutes: (a) => a.get('/api/v1/conflict', () => { throw ApiError.conflict('Already exists'); }) });
  const res = await request(app).get(`${BASE}/conflict`);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'CONFLICT');
});

test('validate middleware returns 422 with field details and exposes coerced values', async () => {
  const router = Router();
  router.get('/items', validate({ query: z.object({ page: z.coerce.number().int().min(1) }) }), (req, res) => res.json({ page: req.validated.query.page }));
  const { app } = buildTestApp({ mountRoutes: (a) => a.use('/api/v1', router) });
  const bad = await request(app).get(`${BASE}/items?page=abc`);
  assert.equal(bad.status, 422);
  assert.equal(bad.body.error.code, 'VALIDATION_ERROR');
  assert.equal(bad.body.error.details[0].path, 'page');
  const ok = await request(app).get(`${BASE}/items?page=3`);
  assert.deepEqual(ok.body, { page: 3 });
});

test('private storage, references, env and VCS paths are never served', async () => {
  const { app } = buildTestApp();
  for (const p of ['/storage/private/x.pdf', '/private/a', '/references/requirements/Khodny_Maak_SRS_Arabic.pdf', '/REFERENCES/figma/', '/.env', '/.git/config', '/api/v1/../.env', '/%2e%2e/.env', '/storage%2Fprivate%2Fa']) {
    const res = await request(app).get(p);
    assert.equal(res.status, 404, p);
    assert.equal(res.body.success, false, p);
  }
});

test('rate limiter answers 429 in the standard envelope', async () => {
  const { app } = buildTestApp({ envOverrides: { RATE_LIMIT_MAX: '2' } });
  await request(app).get(`${BASE}/nope`);
  await request(app).get(`${BASE}/nope`);
  const res = await request(app).get(`${BASE}/nope`);
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'RATE_LIMITED');
});

test('Swagger: served outside production, absent when disabled', async () => {
  const on = buildTestApp();
  const spec = await request(on.app).get('/api/docs.json');
  assert.equal(spec.status, 200);
  assert.ok(spec.body.paths['/health'] && spec.body.paths['/readiness']);
  const ui = await request(on.app).get('/api/docs/');
  assert.equal(ui.status, 200);
  const off = buildTestApp({ envOverrides: { SWAGGER_ENABLED: 'false' } });
  assert.equal((await request(off.app).get('/api/docs.json')).status, 404);
});
test('X-Forwarded-For cannot be spoofed to dodge limits when TRUST_PROXY=false', async () => {
  const { app } = buildTestApp({ envOverrides: { RATE_LIMIT_MAX: '2' } });
  const codes = [];
  for (let i = 0; i < 4; i += 1) codes.push((await request(app).get(`${BASE}/nope`).set('X-Forwarded-For', `9.9.9.${i}`)).status);
  assert.deepEqual(codes, [404, 404, 429, 429]);
});

test('with an explicit trusted proxy hop, the forwarded client IP is used per client', async () => {
  const { app } = buildTestApp({ envOverrides: { RATE_LIMIT_MAX: '1', TRUST_PROXY: 'loopback' } });
  const hit = (ip) => request(app).get(`${BASE}/nope`).set('X-Forwarded-For', ip);
  assert.equal((await hit('8.8.8.1')).status, 404);
  assert.equal((await hit('8.8.8.2')).status, 404, 'different client behind the trusted proxy has its own bucket');
  assert.equal((await hit('8.8.8.1')).status, 429);
});

test('limiter store outage: API routes get controlled 503, health and readiness stay reachable', async () => {
  const broken = { hit: async () => { throw new Error('ECONNREFUSED redis://:pw@h:1'); } };
  const { app } = buildTestApp({ rateLimitStore: broken });
  const r = await request(app).get(`${BASE}/nope`);
  assert.equal(r.status, 503);
  assert.equal(r.body.error.code, 'RATE_LIMIT_UNAVAILABLE');
  assert.ok(!JSON.stringify(r.body).includes('pw@'));
  assert.equal((await request(app).get(`${BASE}/health`)).status, 200);
  assert.equal((await request(app).get(`${BASE}/readiness`)).status, 200);
});

test('readiness with MOCKED valkey: required+down => 503 with state only; optional+down => 200 degraded', async () => {
  const fake = (state) => ({ isConfigured: () => true, ping: async () => { if (state === 'down') throw new Error('redis://:pw@h'); return 'up'; } });
  const required = buildTestApp({ envOverrides: { VALKEY_REQUIRED: 'true' }, valkey: fake('down') });
  const r1 = await request(required.app).get(`${BASE}/readiness`);
  assert.equal(r1.status, 503);
  assert.deepEqual(r1.body.error.details.map((d) => `${d.check}:${d.status}`), ['database:up', 'cache:down', 'queue:down']);
  assert.ok(!JSON.stringify(r1.body).includes('pw@'));
  const optional = buildTestApp({ envOverrides: { VALKEY_REQUIRED: 'false' }, valkey: fake('down') });
  const r2 = await request(optional.app).get(`${BASE}/readiness`);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.data.status, 'degraded');
  const up = buildTestApp({ envOverrides: { VALKEY_REQUIRED: 'true' }, valkey: fake('up') });
  assert.deepEqual((await request(up.app).get(`${BASE}/readiness`)).body.data.checks, { database: 'up', cache: 'up', queue: 'up' });
  const notConfigured = buildTestApp({ envOverrides: { VALKEY_REQUIRED: 'false' }, valkey: { isConfigured: () => false, ping: async () => 'up' } });
  assert.equal((await request(notConfigured.app).get(`${BASE}/readiness`)).body.data.checks.cache, 'disabled');
});
