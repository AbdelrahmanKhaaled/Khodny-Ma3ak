// REAL MySQL + REAL Valkey, REAL child processes that are hard-killed to simulate crashes.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createIdempotencyService, fingerprintRequest } from '../../src/infrastructure/idempotency/idempotency.service.js';
import { createEventRegistry } from '../../src/infrastructure/events/event.registry.js';
import { createEventBus } from '../../src/infrastructure/events/event-bus.js';
import { createOutboxRepository } from '../../src/infrastructure/events/outbox.repository.js';
import { createOutboxPublisher } from '../../src/infrastructure/events/outbox.publisher.js';
import { createProcessedEventRepository } from '../../src/infrastructure/events/processed-event.repository.js';
import { createQueueRegistry } from '../../src/infrastructure/queue/queue.registry.js';
import { QUEUE_NAMES } from '../../src/infrastructure/queue/queues.js';
import { FIXTURE_TABLE } from '../../scripts/lib/test-db.mjs';
import { blockedAny, realEnv, openDb, openValkey, cleanTables, deleteByPrefix, silentLogger, sleep, waitFor } from './helpers.js';

const CHILD = fileURLToPath(new URL('./fixtures/crash-child.mjs', import.meta.url));

function runChild(args, ns) {
  const child = spawn(process.execPath, [CHILD, ...args], { env: { ...process.env, QUEUE_PREFIX: ns } });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const exited = new Promise((r) => child.on('exit', (code) => r(code)));
  return { child, output: () => out, exited };
}

describe('Crash / interruption recovery (real processes, real MySQL, real Valkey)', { skip: blockedAny }, () => {
  const env = realEnv({ IDEMPOTENCY_LOCK_MS: '1500', OUTBOX_MAX_ATTEMPTS: '5' });
  const logger = silentLogger();
  let prisma, db, valkey, svc;
  before(async () => { ({ db, prisma } = await openDb(env)); valkey = openValkey(env, 'crash'); svc = createIdempotencyService({ prisma, env, logger }); });
  beforeEach(() => cleanTables(prisma));
  after(async () => { await deleteByPrefix(valkey, env); await valkey.close(); await db.disconnect(); });

  const items = async () => Number((await prisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM \`${FIXTURE_TABLE}\``))[0].n);
  const fp = (ref) => fingerprintRequest({ method: 'POST', operation: 'crash.create', body: { ref } });
  const retry = (key, ref) => svc.execute({
    actorId: 'actor-crash', operation: 'crash.create', key, fingerprint: fp(ref),
    run: async (tx) => { await tx.$executeRawUnsafe(`INSERT INTO \`${FIXTURE_TABLE}\` (id, ref, actor) VALUES ('${randomUUID()}', '${ref}', 'actor-crash')`); return { status: 201, body: { ref } }; },
  });

  test('crash INSIDE the transaction: MySQL rolls the mutation back, retry waits for the lease, then runs exactly once', async () => {
    const key = `crash-${randomUUID()}`;
    const c = runChild(['idem-hang-in-tx', key, 'ref-hang'], env.QUEUE_PREFIX);
    await waitFor(() => c.output().includes('IN_TX'), { timeoutMs: 15000 });
    c.child.kill();
    await c.exited;
    await waitFor(async () => (await items()) === 0, { timeoutMs: 15000 });
    const row = await prisma.idempotencyKey.findFirst();
    assert.equal(row.status, 'IN_PROGRESS', 'abandoned record remains');
    await assert.rejects(retry(key, 'ref-hang'), (e) => e.statusCode === 409 && e.code === 'IDEMPOTENCY_IN_PROGRESS');
    assert.equal(await items(), 0, 'no partial effect while the dead owner holds the lease');
    await sleep(1700);
    const res = await retry(key, 'ref-hang');
    assert.equal(res.replayed, false);
    assert.equal(await items(), 1);
    assert.equal((await prisma.idempotencyKey.findFirst()).attemptCount, 2);
    assert.equal((await retry(key, 'ref-hang')).replayed, true);
    assert.equal(await items(), 1);
  });

  test('crash AFTER commit but before the HTTP response: the retry replays and the mutation is NOT executed twice', async () => {
    const key = `crash-${randomUUID()}`;
    const c = runChild(['idem-die-after-commit', key, 'ref-commit'], env.QUEUE_PREFIX);
    assert.equal(await c.exited, 1);
    assert.match(c.output(), /COMMITTED 201/);
    assert.equal(await items(), 1);
    assert.equal((await prisma.idempotencyKey.findFirst()).status, 'COMPLETED', 'completion committed atomically with the business write');
    let ran = false;
    const res = await svc.execute({ actorId: 'actor-crash', operation: 'crash.create', key, fingerprint: fp('ref-commit'), run: async () => { ran = true; return { status: 201, body: {} }; } });
    assert.equal(res.replayed, true);
    assert.deepEqual(res.body, { ref: 'ref-commit' });
    assert.equal(ran, false);
    assert.equal(await items(), 1);
  });

  test('publisher process killed while holding claims: after lease expiry another publisher delivers every event', async () => {
    const registry = createEventRegistry();
    registry.define({ type: 'test.crash', version: 1, payload: z.object({ n: z.number() }) });
    const outbox = createOutboxRepository();
    const bus = createEventBus({ registry, outbox, processed: createProcessedEventRepository(), prisma, logger });
    await prisma.$transaction(async (tx) => { for (let n = 0; n < 5; n += 1) await bus.publish(tx, { type: 'test.crash', aggregate: { type: 't', id: String(n) }, payload: { n } }); });
    const c = runChild(['outbox-claim-and-hang'], env.QUEUE_PREFIX);
    await waitFor(() => c.output().includes('CLAIMED 5'), { timeoutMs: 15000 });
    c.child.kill();
    await c.exited;
    assert.equal(await prisma.outboxEvent.count({ where: { status: 'PUBLISHING' } }), 5);
    const queues = createQueueRegistry({ env, valkey, logger });
    const pub = createOutboxPublisher({ prisma, repository: outbox, getQueue: () => queues.queue(QUEUE_NAMES.DOMAIN_EVENTS), env, logger, publisherId: 'survivor' });
    assert.equal((await pub.publishOnce()).published, 0, 'lease of the dead publisher still valid');
    await sleep(1000);
    const r = await pub.publishOnce();
    assert.equal(r.published, 5);
    assert.equal(await prisma.outboxEvent.count({ where: { status: 'PUBLISHED' } }), 5);
    assert.equal((await prisma.outboxEvent.findFirst()).attemptCount, 2);
    assert.equal(await queues.queue(QUEUE_NAMES.DOMAIN_EVENTS).count(), 5);
    await queues.close();
  });
});
