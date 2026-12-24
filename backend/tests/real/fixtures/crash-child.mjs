// Child process used by crash-recovery tests. It is killed abruptly (hard kill = simulated crash).
// Usage: node crash-child.mjs <mode> <arg...>   (needs TEST_DATABASE_URL; always a *_test database)
import { randomUUID } from 'node:crypto';
import { realEnv, openDb, silentLogger } from '../helpers.js';
import { createIdempotencyService, fingerprintRequest } from '../../../src/infrastructure/idempotency/idempotency.service.js';
import { createOutboxRepository } from '../../../src/infrastructure/events/outbox.repository.js';
import { FIXTURE_TABLE } from '../../../scripts/lib/test-db.mjs';

const [mode, a1, a2] = process.argv.slice(2);
const env = realEnv({ IDEMPOTENCY_LOCK_MS: '1500' });
const { prisma } = await openDb(env);

if (mode === 'idem-hang-in-tx' || mode === 'idem-die-after-commit') {
  const svc = createIdempotencyService({ prisma, env, logger: silentLogger() });
  const key = a1;
  const ref = a2;
  const result = await svc.execute({
    actorId: 'actor-crash',
    operation: 'crash.create',
    key,
    fingerprint: fingerprintRequest({ method: 'POST', operation: 'crash.create', body: { ref } }),
    run: async (tx) => {
      await tx.$executeRawUnsafe(`INSERT INTO \`${FIXTURE_TABLE}\` (id, ref, actor) VALUES ('${randomUUID()}', '${ref}', 'actor-crash')`);
      if (mode === 'idem-hang-in-tx') {
        console.log('IN_TX');
        await new Promise(() => {}); // never returns: the parent kills this process mid-transaction
      }
      return { status: 201, body: { ref } };
    },
  });
  // The business transaction AND the idempotency completion are already committed here.
  console.log('COMMITTED', result.status);
  process.exit(1); // crash before "sending the HTTP response"
}

if (mode === 'outbox-claim-and-hang') {
  const claimed = await createOutboxRepository().claimBatch(prisma, { publisherId: 'crashy-child', limit: 100, leaseMs: 800, maxAttempts: 5 });
  console.log(`CLAIMED ${claimed.length}`);
  await new Promise(() => {});
}
