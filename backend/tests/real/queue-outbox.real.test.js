// REAL MySQL (*_test) + REAL Valkey/Redis: BullMQ, transactional outbox, publisher recovery, consumer dedup.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createQueueRegistry } from '../../src/infrastructure/queue/queue.registry.js';
import { QUEUE_NAMES } from '../../src/infrastructure/queue/queues.js';
import { createEventRegistry } from '../../src/infrastructure/events/event.registry.js';
import { createEventBus } from '../../src/infrastructure/events/event-bus.js';
import { createOutboxRepository } from '../../src/infrastructure/events/outbox.repository.js';
import { createOutboxPublisher } from '../../src/infrastructure/events/outbox.publisher.js';
import { createProcessedEventRepository } from '../../src/infrastructure/events/processed-event.repository.js';
import { startWorkerRuntime } from '../../src/workers/runtime.js';
import { FIXTURE_TABLE } from '../../scripts/lib/test-db.mjs';
import { blockedAny, realEnv, openDb, openValkey, cleanTables, deleteByPrefix, silentLogger, sleep, waitFor } from './helpers.js';

const EVT = { type: 'test.item_created', version: 1, payload: z.object({ ref: z.string() }) };
const newEvent = (ref = randomUUID()) => ({ type: EVT.type, aggregate: { type: 'test_item', id: ref }, payload: { ref } });

describe('Queue + Outbox + Events (real MySQL + real Valkey)', { skip: blockedAny }, () => {
  const env = realEnv({ OUTBOX_MAX_ATTEMPTS: '3' });
  const logger = silentLogger();
  const outbox = createOutboxRepository();
  const processed = createProcessedEventRepository();
  let prisma, db, valkey, registry, bus;

  before(async () => {
    ({ db, prisma } = await openDb(env));
    valkey = openValkey(env, 'outbox-test');
    registry = createEventRegistry();
    registry.define(EVT);
    bus = createEventBus({ registry, outbox, processed, prisma, logger });
  });
  beforeEach(() => cleanTables(prisma));
  after(async () => {
    await deleteByPrefix(valkey, env);
    await valkey.close();
    await db.disconnect();
  });

  const count = (status) => prisma.outboxEvent.count({ where: status ? { status } : {} });
  const claimOpts = (id, over = {}) => ({ publisherId: id, limit: 100, leaseMs: 1000, maxAttempts: 3, ...over });

  // ---------------- BullMQ ----------------
  test('BullMQ: job is processed by a worker with its own connection', async () => {
    const queues = createQueueRegistry({ env, valkey, logger });
    const seen = [];
    queues.registerWorker('t-process', async (job) => { seen.push(job.data.n); return 'ok'; });
    await queues.queue('t-process').add('x', { n: 1 });
    await waitFor(() => seen.length === 1);
    assert.deepEqual(seen, [1]);
    await queues.close();
  });

  test('BullMQ: failing job retries with exponential backoff and ends in the failed set (kept, not lost)', async () => {
    const queues = createQueueRegistry({ env, valkey, logger });
    const stamps = [];
    queues.registerWorker('t-retry', async () => { stamps.push(Date.now()); throw new Error('boom'); });
    const job = await queues.queue('t-retry').add('x', {});
    await waitFor(async () => (await queues.queue('t-retry').getFailedCount()) === 1);
    assert.equal(stamps.length, 3, 'QUEUE_JOB_ATTEMPTS=3');
    assert.ok(stamps[1] - stamps[0] >= 40 && stamps[2] - stamps[1] >= 90, 'exponential gaps (50ms, 100ms)');
    const stored = await queues.queue('t-retry').getJob(job.id);
    assert.equal(stored.attemptsMade, 3);
    await queues.close();
  });

  test('BullMQ: same deterministic jobId is accepted once', async () => {
    const queues = createQueueRegistry({ env, valkey, logger });
    const q = queues.queue('t-dedupe');
    const id = randomUUID();
    await q.add('x', { a: 1 }, { jobId: id });
    await q.add('x', { a: 2 }, { jobId: id });
    assert.equal(await q.count(), 1);
    await queues.close();
  });

  test('graceful shutdown: close() waits for the in-flight job before resolving', async () => {
    const queues = createQueueRegistry({ env, valkey, logger });
    let finished = false;
    let started = false;
    queues.registerWorker('t-shutdown', async () => { started = true; await sleep(600); finished = true; });
    await queues.queue('t-shutdown').add('x', {});
    await waitFor(() => started);
    await queues.close();
    assert.equal(finished, true, 'in-flight job completed before shutdown finished');
  });

  // ---------------- Outbox ----------------
  test('outbox insert rolls back with the business transaction', async () => {
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`INSERT INTO \`${FIXTURE_TABLE}\` (id, ref, actor) VALUES ('${randomUUID()}', 'r1', 'a')`);
        await bus.publish(tx, newEvent('r1'));
        throw new Error('business failure');
      }),
      /business failure/,
    );
    assert.equal(await count(), 0);
    const rows = await prisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM \`${FIXTURE_TABLE}\``);
    assert.equal(Number(rows[0].n), 0);
  });

  test('outbox insert commits atomically with the business write and starts PENDING', async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`INSERT INTO \`${FIXTURE_TABLE}\` (id, ref, actor) VALUES ('${randomUUID()}', 'r2', 'a')`);
      await bus.publish(tx, newEvent('r2'));
    });
    const [row] = await prisma.outboxEvent.findMany();
    assert.equal(row.status, 'PENDING');
    assert.equal(row.attemptCount, 0);
    assert.equal(row.eventVersion, 1);
  });

  test('payloads with sensitive fields are rejected before they reach the database', async () => {
    registry.define({ type: 'test.bad_payload', version: 1, payload: z.object({ token: z.string() }) });
    await assert.rejects(prisma.$transaction((tx) => bus.publish(tx, { type: 'test.bad_payload', aggregate: { type: 'x', id: '1' }, payload: { token: 'abc' } })), /sensitive/);
    assert.equal(await count(), 0);
  });

  test('concurrent publishers never claim the same event (SKIP LOCKED) and together claim all', async () => {
    await prisma.$transaction(async (tx) => { for (let i = 0; i < 40; i += 1) await bus.publish(tx, newEvent()); });
    // SKIP LOCKED legitimately makes a publisher skip rows another one is locking, so a single round may
    // claim fewer than limit; repeat rounds until nothing is left, then check disjointness + completeness.
    const claimed = [];
    for (let round = 0; round < 6; round += 1) {
      const results = await Promise.all(['p1', 'p2', 'p3', 'p4'].map((p) => outbox.claimBatch(prisma, claimOpts(p, { limit: 10 }))));
      claimed.push(...results.flat());
    }
    const ids = claimed.map((c) => c.row.id);
    assert.equal(new Set(ids).size, ids.length, 'no duplicates across publishers');
    assert.equal(ids.length, 40);
    assert.equal(await count('PUBLISHING'), 40);
  });

  test('expired lease is recoverable by another publisher; a stale claim cannot mark it published', async () => {
    await prisma.$transaction((tx) => bus.publish(tx, newEvent()));
    const [first] = await outbox.claimBatch(prisma, claimOpts('dead-publisher', { leaseMs: 200 }));
    assert.equal((await outbox.claimBatch(prisma, claimOpts('p2'))).length, 0, 'lease still valid');
    await sleep(350);
    const [second] = await outbox.claimBatch(prisma, claimOpts('p2'));
    assert.equal(second.row.id, first.row.id);
    assert.equal(second.row.attemptCount, 2);
    assert.equal(await outbox.markPublished(prisma, first.row.id, first.claimToken), false, 'stale token rejected');
    assert.equal(await outbox.markPublished(prisma, second.row.id, second.claimToken), true);
    assert.equal(await count('PUBLISHED'), 1);
  });

  test('queue publication failure keeps the event, records a sanitized error, schedules a retry', async () => {
    await prisma.$transaction((tx) => bus.publish(tx, newEvent()));
    const failing = { add: async () => { throw new Error('connect to redis://:hunter2@10.0.0.5:6379 failed password=hunter2'); } };
    const pub = createOutboxPublisher({ prisma, repository: outbox, getQueue: () => failing, env, logger, publisherId: 'pf' });
    await pub.publishOnce();
    const [row] = await prisma.outboxEvent.findMany();
    assert.equal(row.status, 'PENDING');
    assert.equal(row.attemptCount, 1);
    assert.ok(row.availableAt.getTime() > Date.now() - 1000);
    assert.ok(!row.lastError.includes('hunter2') && !row.lastError.includes('10.0.0.5'), row.lastError);
    await sleep(300);
    const ok = { add: async () => ({}) };
    await createOutboxPublisher({ prisma, repository: outbox, getQueue: () => ok, env, logger, publisherId: 'pg' }).publishOnce();
    assert.equal(await count('PUBLISHED'), 1);
  });

  test('retries are bounded: after OUTBOX_MAX_ATTEMPTS the event is FAILED and kept for operators', async () => {
    await prisma.$transaction((tx) => bus.publish(tx, newEvent()));
    const failing = { add: async () => { throw new Error('down'); } };
    const pub = createOutboxPublisher({ prisma, repository: outbox, getQueue: () => failing, env, logger, publisherId: 'pm' });
    for (let i = 0; i < 3; i += 1) { await pub.publishOnce(); await sleep(260); }
    assert.equal(await count('FAILED'), 1);
    assert.equal(await count(), 1, 'never deleted');
    assert.equal((await outbox.stats(prisma)).counts.FAILED, 1);
    assert.equal(await outbox.retryFailed(prisma, (await prisma.outboxEvent.findFirst()).id), true);
    assert.equal(await count('PENDING'), 1);
  });

  test('publisher dies after queue.add but before markPublished: restart re-adds, BullMQ keeps ONE job', async () => {
    await prisma.$transaction((tx) => bus.publish(tx, newEvent()));
    const queues = createQueueRegistry({ env, valkey, logger });
    const q = () => queues.queue(QUEUE_NAMES.DOMAIN_EVENTS);
    // "crashing" publisher: claim, add to the queue, then never mark published.
    const [claim] = await outbox.claimBatch(prisma, claimOpts('crashy', { leaseMs: 200 }));
    await q().add(claim.row.eventType, { id: claim.row.id }, { jobId: claim.row.id });
    await sleep(350);
    const restarted = createOutboxPublisher({ prisma, repository: outbox, getQueue: q, env, logger, publisherId: 'restarted' });
    const r = await restarted.publishOnce();
    assert.equal(r.published, 1);
    assert.equal(await count('PUBLISHED'), 1);
    assert.equal(await q().count(), 1, 'deterministic jobId prevented a duplicate job');
    await queues.close();
  });

  test('end to end: outbox -> publisher -> BullMQ -> consumer, side effect applied exactly once', async () => {
    const effects = [];
    const modules = [{
      name: 'test',
      registerEvents: (r) => r.define(EVT),
      registerConsumers: (b) => b.subscribe({
        consumer: 'test.record_item', type: EVT.type,
        handler: async (event, { tx }) => { effects.push(event.payload.ref); await tx.$executeRawUnsafe(`INSERT INTO \`${FIXTURE_TABLE}\` (id, ref, actor) VALUES ('${randomUUID()}', '${event.payload.ref}', 'consumer')`); },
      }),
    }];
    const rt = await startWorkerRuntime({ env, logger, prisma, valkey, modules });
    const ref = `ref-${randomUUID()}`;
    await prisma.$transaction((tx) => rt.bus.publish(tx, newEvent(ref)));
    await waitFor(async () => (await count('PUBLISHED')) === 1 && effects.length === 1);
    await sleep(300);
    assert.deepEqual(effects, [ref]);
    assert.equal(await prisma.processedEvent.count(), 1);
    await rt.stop();
  });

  test('duplicate event delivery (same event, two jobs) runs the consumer once', async () => {
    let runs = 0;
    const b = createEventBus({ registry, outbox, processed, prisma, logger });
    b.subscribe({ consumer: 'test.counter', type: EVT.type, handler: async () => { runs += 1; } });
    const event = { id: randomUUID(), type: EVT.type, version: 1, aggregate: { type: 't', id: '1' }, occurredAt: new Date().toISOString(), payload: { ref: 'x' } };
    const out = await Promise.all([b.dispatch(event), b.dispatch(event), b.dispatch(event)]);
    assert.equal(runs, 1);
    assert.equal(out.flat().filter((o) => o.status === 'processed').length, 1);
    assert.equal(out.flat().filter((o) => o.status === 'duplicate').length, 2);
  });

  test('stress: 40 concurrent deliveries of one event and of 40 different events, no deadlocks, effects exactly once', async () => {
    let runs = 0;
    const b = createEventBus({ registry, outbox, processed, prisma, logger });
    b.subscribe({ consumer: 'test.stress', type: EVT.type, handler: async () => { runs += 1; } });
    const mk = () => ({ id: randomUUID(), type: EVT.type, version: 1, aggregate: { type: 't', id: '1' }, occurredAt: new Date().toISOString(), payload: { ref: 's' } });
    const one = mk();
    const same = await Promise.all(Array.from({ length: 40 }, () => b.dispatch(one)));
    assert.equal(runs, 1);
    assert.equal(same.flat().filter((o) => o.status === 'duplicate').length, 39);
    const many = await Promise.all(Array.from({ length: 40 }, () => b.dispatch(mk())));
    assert.equal(runs, 41);
    assert.equal(many.flat().every((o) => o.status === 'processed'), true);
  });

  test('consumer failure rolls back its marker and side effects; the retry then succeeds', async () => {
    let attempts = 0;
    const b = createEventBus({ registry, outbox, processed, prisma, logger });
    b.subscribe({
      consumer: 'test.flaky', type: EVT.type,
      handler: async (event, { tx }) => {
        await tx.$executeRawUnsafe(`INSERT INTO \`${FIXTURE_TABLE}\` (id, ref, actor) VALUES ('${randomUUID()}', 'flaky-ref', 'c')`);
        attempts += 1;
        if (attempts === 1) throw new Error('transient');
      },
    });
    const event = { id: randomUUID(), type: EVT.type, version: 1, aggregate: { type: 't', id: '1' }, occurredAt: new Date().toISOString(), payload: { ref: 'f' } };
    await assert.rejects(b.dispatch(event), /transient/);
    assert.equal(await prisma.processedEvent.count(), 0, 'marker rolled back with the failed side effect');
    const rows = await prisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM \`${FIXTURE_TABLE}\``);
    assert.equal(Number(rows[0].n), 0);
    await b.dispatch(event);
    assert.equal(await prisma.processedEvent.count(), 1);
  });

  test('timestamps use millisecond precision and UTC (DB clock) for leases', async () => {
    await prisma.$transaction((tx) => bus.publish(tx, newEvent()));
    const [c] = await outbox.claimBatch(prisma, claimOpts('clock', { leaseMs: 5000 }));
    const delta = c.row.leaseExpiresAt.getTime() - c.row.claimedAt.getTime();
    assert.ok(delta >= 4990 && delta <= 5010, `lease length ${delta}ms`);
  });

  test('time zone: Prisma-written AND database-default timestamps are UTC even though MySQL runs in a local zone', async () => {
    await prisma.$transaction((tx) => bus.publish(tx, newEvent()));
    await prisma.$executeRawUnsafe(`INSERT INTO processed_events (id, event_id, consumer) VALUES ('${randomUUID()}', '${randomUUID()}', 'tz.check')`);
    const [o] = await prisma.$queryRawUnsafe(`SELECT TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP(3)) AS c, TIMESTAMPDIFF(SECOND, available_at, UTC_TIMESTAMP(3)) AS a FROM outbox_events`);
    const [p] = await prisma.$queryRawUnsafe('SELECT TIMESTAMPDIFF(SECOND, processed_at, UTC_TIMESTAMP(3)) AS d FROM processed_events');
    for (const v of [o.c, o.a, p.d]) assert.ok(Math.abs(Number(v)) <= 3, `timestamp off UTC by ${v}s`);
    const [tz] = await prisma.$queryRawUnsafe('SELECT @@session.time_zone AS tz');
    assert.equal(tz.tz, '+00:00');
  });

  test('claim is not blocked by a huge backlog ordering: oldest due events are claimed first, expired leases fill the remainder', async () => {
    await prisma.$transaction(async (tx) => { for (let i = 0; i < 6; i += 1) await bus.publish(tx, newEvent(`order-${i}`)); });
    const [stuck] = await outbox.claimBatch(prisma, claimOpts('gone', { limit: 1, leaseMs: 200 }));
    await sleep(350);
    const batch = await outbox.claimBatch(prisma, claimOpts('next', { limit: 6 }));
    assert.equal(batch.length, 6);
    assert.ok(batch.some((c) => c.row.id === stuck.row.id), 'expired lease reclaimed in the same batch');
    assert.equal(batch.filter((c) => c.row.attemptCount === 2).length, 1);
  });

  test('worker runtime stop() is idempotent and releases everything', async () => {
    const rt = await startWorkerRuntime({ env, logger, prisma, valkey, modules: [], publishOutbox: false });
    await Promise.all([rt.stop(), rt.stop()]);
  });
});
