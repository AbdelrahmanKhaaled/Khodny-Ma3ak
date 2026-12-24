// Runs tests/real against REAL local MySQL (TEST_DATABASE_URL, must be *_test) and Valkey/Redis (TEST_VALKEY_URL).
// Creates the PROPOSED infrastructure tables in the disposable test database, runs the suite, drops them again.
// Never touches DATABASE_URL, never runs migrations, never resets anything.
import { spawnSync } from 'node:child_process';
import { config } from 'dotenv';
import { createDatabase } from '../src/infrastructure/database/prisma.js';
import { parseEnv } from '../src/config/env.js';
import { assertDisposable, setupTestSchema, teardownTestSchema } from './lib/test-db.mjs';

config({ quiet: true });
const forceClean = process.argv.includes('--force-clean');
const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error('BLOCKED: TEST_DATABASE_URL is not set; real-service tests cannot run.');
  process.exit(2);
}
const env = parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent', TEST_DATABASE_URL: url });
console.log(`real tests: database=${assertDisposable(url)} valkey=${process.env.TEST_VALKEY_URL ? 'configured' : 'NOT configured (valkey tests will be skipped as BLOCKED)'}`);

const db = createDatabase(env, { warn() {} });
const prisma = await db.getClient();
let code;
try {
  await setupTestSchema(prisma, { forceClean });
  const args = process.argv.slice(2).filter((a) => a !== '--force-clean');
  const files = args.filter((a) => a.endsWith('.test.js'));
  const flags = args.filter((a) => !a.endsWith('.test.js'));
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...flags, ...(files.length ? files : ['tests/real/**/*.test.js'])], { stdio: 'inherit', env: { ...process.env, TEST_SCHEMA_READY: '1' } });
  code = r.status ?? 1;
} finally {
  await teardownTestSchema(prisma).catch((e) => console.error('teardown failed:', e.message));
  await db.disconnect();
}
process.exit(code ?? 1);
