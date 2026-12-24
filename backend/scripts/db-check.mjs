// Read-only connectivity check (SELECT 1) against the explicitly configured local database.
// Prints only success/failure and the target host/database name, never credentials.
import { loadEnv } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { createDatabase, parseDatabaseUrl } from '../src/infrastructure/database/prisma.js';

const env = await loadEnv();
if (env.isProduction) {
  console.error('db:check refuses to run with NODE_ENV=production');
  process.exit(2);
}
if (!env.DATABASE_URL) {
  console.error('DATABASE_URL is not set (see backend/.env.example and docs/architecture/LOCAL_DEVELOPMENT.md)');
  process.exit(2);
}
const { host, port, database } = parseDatabaseUrl(env.DATABASE_URL);
const db = createDatabase(env, createLogger({ ...env, LOG_LEVEL: 'silent' }));
try {
  await db.check();
  console.log(`OK: SELECT 1 succeeded on ${host}:${port}/${database}`);
} catch (err) {
  console.error(`FAILED: cannot reach ${host}:${port}/${database} (${err.code ?? err.name})`);
  process.exitCode = 1;
} finally {
  await db.disconnect();
}