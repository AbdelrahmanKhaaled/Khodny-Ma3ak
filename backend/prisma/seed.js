/**
 * Reference-data seed (roles, permissions, services, confirmed transport methods). Idempotent.
 * Never creates users, passwords or credentials. Refuses to run when the identity tables do not exist
 * (the Phase 03 identity migration is a proposal until approved).
 *   npx prisma db seed            (uses DATABASE_URL)
 */
import { loadEnv } from '../src/config/env.js';
import { createDatabase, parseDatabaseUrl } from '../src/infrastructure/database/prisma.js';
import { seedReferenceData } from './seed-data.js';

const env = await loadEnv();
const url = env.isTest ? env.TEST_DATABASE_URL : env.DATABASE_URL;
if (!url) {
  console.error('seed: database URL is not configured');
  process.exit(2);
}
const db = createDatabase(env, { warn() {} });
const prisma = await db.getClient();
try {
  const rows = await prisma.$queryRawUnsafe("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('roles','permissions','services')");
  if (Number(rows[0].n) < 3) {
    console.error(`seed: identity/master-data tables are not present in ${parseDatabaseUrl(url).database} (identity migration not applied). Nothing done.`);
    process.exitCode = 2;
  } else {
    const report = await seedReferenceData(prisma);
    console.log(`seed: ${JSON.stringify(report)}`);
  }
} finally {
  await db.disconnect();
}
