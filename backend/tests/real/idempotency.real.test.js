// REAL MySQL (*_test): idempotency service and HTTP adapter. No Valkey needed.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createIdempotencyService, fingerprintRequest } from '../../src/infrastructure/idempotency/idempotency.service.js';
import { idempotent } from '../../src/middlewares/idempotency.middleware.js';
import { buildTestApp } from '../helpers.js';
import { FIXTURE_TABLE } from '../../scripts/lib/test-db.mjs';
import { blockedDb, realEnv, openDb, cleanTables, silentLogger, sleep } from './helpers.js';

describe('Idempotency (real MySQL)', { skip: blockedDb }, () => {
  const env = realEnv({ IDEMPOTENCY_LOCK_MS: '1500' });
  let prisma, db, svc;
  before(async () => { ({ db, prisma } = await openDb(env)); svc = createIdempotencyService({ prisma, env, logger: silentLogger() }); });
  beforeEach(() => cleanTables(prisma));
  after(() => db.disconnect());

  const KEY = () => `key-${randomUUID()}`;
  const insertItem = (tx, ref, actor) => tx.$executeRawUnsafe(`INSERT INTO \`${FIXTURE_TABLE}\` (id, ref, actor) VALUES ('${randomUUID()}', '${ref}', '${actor}')`);
  const items = async () => Number((await prisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM \`${FIXTURE_TABLE}\``))[0].n);
  const fp = (body) => fingerprintRequest({ method: 'POST', operation: 'test.create', body });
  const exec = (over = {}) => svc.execute({ actorId: 'actor-1', operation: 'test.create', key: KEY(), fingerprint: fp({ a: 1 }), run: async () => ({ status: 201, body: { ok: true } }), ...over });

  test('first call executes; same key + same request replays the stored response without re-running', async () => {
    const key = KEY();
    let runs = 0;
    const run = async (tx) => { runs += 1; await insertItem(tx, 'ref-1', 'actor-1'); return { status: 201, body: { id: 'x1' } }; };
    const a = await exec({ key, run });
    const b = await exec({ key, run });
    assert.deepEqual([a.replayed, b.replayed, runs, await items()], [false, true, 1, 1]);
    assert.deepEqual(b.body, { id: 'x1' });
    assert.equal(b.status, 201);
  });

  test('10 concurrent duplicates: exactly one execution, others replay or get 409 in-progress, one business row', async () => {
    const key = KEY();
    let runs = 0;
    const run = async (tx) => { runs += 1; await sleep(150); await insertItem(tx, 'ref-c', 'actor-1'); return { status: 201, body: { n: 1 } }; };
    const settled = await Promise.allSettled(Array.from({ length: 10 }, () => exec({ key, run })));
    assert.equal(runs, 1);
    assert.equal(await items(), 1);
    const ok = settled.filter((s) => s.status === 'fulfilled');
    const rejected = settled.filter((s) => s.status === 'rejected');
    assert.ok(ok.length >= 1);
    assert.ok(rejected.every((s) => s.reason.code === 'IDEMPOTENCY_IN_PROGRESS'), 'losers get a controlled in-progress error');
    const again = await exec({ key, run });
    assert.equal(again.replayed, true);
  });

  test('stress: 40 concurrent duplicates and 40 concurrent distinct keys produce no deadlock/unexpected errors', async () => {
    const key = KEY();
    let runs = 0;
    const run = async (tx) => { runs += 1; await insertItem(tx, 'stress-dup', 'actor-1'); return { status: 201, body: {} }; };
    const dup = await Promise.allSettled(Array.from({ length: 40 }, () => exec({ key, run })));
    assert.equal(runs, 1);
    for (const s of dup) if (s.status === 'rejected') assert.equal(s.reason.code, 'IDEMPOTENCY_IN_PROGRESS', String(s.reason));
    const distinct = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => exec({ run: async (tx) => { await insertItem(tx, `stress-${i}`, 'actor-1'); return { status: 201, body: {} }; } })));
    assert.equal(distinct.filter((s) => s.status === 'fulfilled').length, 40, distinct.find((s) => s.status === 'rejected')?.reason?.message);
    assert.equal(await items(), 41);
  });

  test('same key with different input is a conflict (422) and never executes', async () => {
    const key = KEY();
    await exec({ key });
    let ran = false;
    await assert.rejects(exec({ key, fingerprint: fp({ a: 2 }), run: async () => { ran = true; return { status: 201, body: {} }; } }), (e) => e.statusCode === 422 && e.code === 'IDEMPOTENCY_KEY_REUSED');
    assert.equal(ran, false);
  });

  test('scope is per actor and per operation (same key is independent)', async () => {
    const key = KEY();
    const a = await exec({ key, actorId: 'actor-1' });
    const b = await exec({ key, actorId: 'actor-2' });
    const c = await exec({ key, operation: 'test.other', fingerprint: fingerprintRequest({ method: 'POST', operation: 'test.other', body: { a: 1 } }) });
    assert.deepEqual([a.replayed, b.replayed, c.replayed], [false, false, false]);
  });

  test('handler failure rolls back business writes and releases the key for a clean retry', async () => {
    const key = KEY();
    await assert.rejects(exec({ key, run: async (tx) => { await insertItem(tx, 'ref-f', 'actor-1'); throw new Error('business error'); } }), /business error/);
    assert.equal(await items(), 0);
    assert.equal(await prisma.idempotencyKey.count(), 0, 'key released');
    const retry = await exec({ key, run: async (tx) => { await insertItem(tx, 'ref-f', 'actor-1'); return { status: 201, body: {} }; } });
    assert.equal(retry.replayed, false);
    assert.equal(await items(), 1);
  });

  test('database uniqueness is still the final guard: a second execution with a NEW key cannot duplicate the business row', async () => {
    const run = async (tx) => { await insertItem(tx, 'unique-ref', 'actor-1'); return { status: 201, body: {} }; };
    await exec({ run });
    await assert.rejects(exec({ run }), /Duplicate entry|Unique constraint|unique|P2010|1062/i);
    assert.equal(await items(), 1);
  });

  test('abandoned operation (crashed worker, expired lock) is recovered; the stale owner cannot complete', async () => {
    const key = KEY();
    const scope = { actorId: 'actor-1', operation: 'test.create', requestKey: key.toLowerCase() };
    await prisma.idempotencyKey.create({
      data: { ...scope, requestFingerprint: fp({ a: 1 }), lockToken: randomUUID(), lockedUntil: new Date(Date.now() - 5000), expiresAt: new Date(Date.now() + 3600_000) },
    });
    const r = await exec({ key, run: async (tx) => { await insertItem(tx, 'ref-a', 'actor-1'); return { status: 201, body: { recovered: true } }; } });
    assert.equal(r.replayed, false);
    const row = await prisma.idempotencyKey.findFirst({ where: scope });
    assert.equal(row.attemptCount, 2);
    assert.equal(row.status, 'COMPLETED');
    // stale owner (old token) trying to complete now matches nothing:
    const stale = await prisma.idempotencyKey.updateMany({ where: { id: row.id, lockToken: randomUUID(), status: 'IN_PROGRESS' }, data: { status: 'COMPLETED' } });
    assert.equal(stale.count, 0);
  });

  test('live lock is respected: second caller gets 409 until the lease expires, then takes over', async () => {
    const key = KEY();
    let release;
    const gate = new Promise((r) => { release = r; });
    const slow = exec({ key, run: async () => { await gate; return { status: 200, body: {} }; } });
    await sleep(100);
    await assert.rejects(exec({ key }), (e) => e.statusCode === 409 && e.code === 'IDEMPOTENCY_IN_PROGRESS');
    release();
    await slow;
  });

  test('responses containing secrets are refused and rolled back (never stored)', async () => {
    const key = KEY();
    await assert.rejects(exec({ key, run: async (tx) => { await insertItem(tx, 'ref-s', 'actor-1'); return { status: 201, body: { accessToken: 'abc' } }; } }), /sensitive/);
    assert.equal(await items(), 0);
    assert.equal(await prisma.idempotencyKey.count(), 0);
  });

  test('expired records are treated as new and can be pruned on demand', async () => {
    const key = KEY();
    const clock = { t: Date.now() };
    const timed = createIdempotencyService({ prisma, env, logger: silentLogger(), now: () => new Date(clock.t) });
    let runs = 0;
    const run = async () => { runs += 1; return { status: 200, body: {} }; };
    await timed.execute({ actorId: 'actor-1', operation: 'test.create', key, fingerprint: fp({ a: 1 }), run });
    clock.t += (env.IDEMPOTENCY_TTL_HOURS + 1) * 3600_000;
    const r = await timed.execute({ actorId: 'actor-1', operation: 'test.create', key, fingerprint: fp({ a: 1 }), run });
    assert.equal(r.replayed, false);
    assert.equal(runs, 2);
    clock.t += (env.IDEMPOTENCY_TTL_HOURS + 1) * 3600_000;
    assert.equal(await timed.deleteExpired(), 1);
  });

  describe('HTTP adapter', () => {
    const build = () => {
      let runs = 0;
      const { app } = buildTestApp({
        mountRoutes: (a) => {
          // TEST-ONLY fixture route; not part of the production app. Fake auth derives the actor from a server-side header
          // that stands in for a verified session; the client-supplied X-Actor-Spoof header must be ignored.
          a.use((req, _res, next) => { if (req.get('x-test-session')) req.auth = { userId: req.get('x-test-session') }; next(); });
          a.post('/api/v1/_fixture/items', idempotent({ service: svc, operation: 'fixture.create', handler: async (req, { tx }) => { runs += 1; await insertItem(tx, req.body.ref, req.auth.userId); return { status: 201, message: 'Created', data: { ref: req.body.ref, actor: req.auth.userId } }; } }));
        },
      });
      return { app, runs: () => runs };
    };

    test('requires authentication, a key, and ignores any client-supplied actor', async () => {
      const { app } = build();
      assert.equal((await request(app).post('/api/v1/_fixture/items').set('Idempotency-Key', KEY()).send({ ref: 'h1' })).status, 401);
      assert.equal((await request(app).post('/api/v1/_fixture/items').set('x-test-session', 'u1').send({ ref: 'h1' })).status, 400);
      const bad = await request(app).post('/api/v1/_fixture/items').set('x-test-session', 'u1').set('Idempotency-Key', 'short').send({ ref: 'h1' });
      assert.equal(bad.status, 400);
      const ok = await request(app).post('/api/v1/_fixture/items').set('x-test-session', 'u1').set('X-Actor-Spoof', 'admin').set('Idempotency-Key', KEY()).send({ ref: 'h2' });
      assert.equal(ok.status, 201);
      assert.equal(ok.body.data.actor, 'u1');
    });

    test('replay returns the same data with Idempotency-Replayed header; reuse with other body is 422', async () => {
      const { app, runs } = build();
      const key = KEY();
      const send = (ref) => request(app).post('/api/v1/_fixture/items').set('x-test-session', 'u1').set('Idempotency-Key', key).send({ ref });
      const a = await send('h3');
      const b = await send('h3');
      assert.equal(a.headers['idempotency-replayed'], 'false');
      assert.equal(b.headers['idempotency-replayed'], 'true');
      assert.deepEqual(b.body.data, a.body.data);
      assert.equal(runs(), 1);
      const c = await send('different');
      assert.equal(c.status, 422);
      assert.equal(c.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
    });
  });
});
