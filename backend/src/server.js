import { createApp } from './app.js';
import { buildApi } from './bootstrap/api.js';
import { loadEnv, EnvValidationError } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createDatabase } from './infrastructure/database/prisma.js';
import { createValkey, ROLES } from './infrastructure/valkey/valkey.js';
import { createMemoryRateLimitStore, createValkeyRateLimitStore } from './infrastructure/valkey/rate-limit.store.js';

let env;
try {
  env = await loadEnv();
} catch (err) {
  if (err instanceof EnvValidationError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const logger = createLogger(env).child({ process: 'api' });
const db = createDatabase(env, logger);
const valkey = createValkey(env, logger, { processName: 'api' });

// Rate-limit store: Valkey (shared by all API instances) whenever a cache endpoint exists.
// Memory is a local-development fallback only; env validation forbids it in production.
const useValkey = env.RATE_LIMIT_STORE === 'valkey' || (env.RATE_LIMIT_STORE === 'auto' && valkey.isConfigured(ROLES.cache));
const rateLimitStore = useValkey ? createValkeyRateLimitStore(() => valkey.ready(ROLES.cache)) : createMemoryRateLimitStore();
logger.info({ store: rateLimitStore.kind, failMode: env.RATE_LIMIT_FAIL_MODE }, 'rate limiting configured');
if (useValkey) valkey.client(ROLES.cache); // start connecting immediately; readiness reports the outcome

// Modules (auth, users, access control, master data, audit). The Prisma client connects lazily, so the
// API still starts and reports readiness honestly when MySQL is down. Missing auth secrets stop startup.
let api;
try {
  api = buildApi({ env, logger, prisma: await db.getClient(), rateLimitStore });
} catch (err) {
  logger.fatal({ reason: err.message }, 'API composition failed');
  await valkey.close();
  process.exit(1);
}
if (env.SMS_PROVIDER !== 'disabled') logger.warn({ smsProvider: env.SMS_PROVIDER }, 'non-production SMS adapter enabled');

const app = createApp({ env, logger, db, valkey, rateLimitStore, mountRoutes: api.mountRoutes, docs: api.docs });

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info({ port: env.PORT, host: env.HOST, nodeEnv: env.NODE_ENV }, 'http server listening');
});

let shuttingDown = false;
async function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutdown started');
  const force = setTimeout(() => {
    logger.error('shutdown timed out, forcing exit');
    process.exit(1);
  }, env.SHUTDOWN_TIMEOUT_MS);
  force.unref();
  server.close(async (err) => {
    if (err) logger.error({ reason: err.message }, 'error while closing http server');
    await valkey.close();
    await db.disconnect();
    logger.info('shutdown complete');
    process.exit(err ? 1 : exitCode);
  });
  server.closeIdleConnections?.();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.fatal({ reason: String(reason) }, 'unhandled rejection');
  shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ reason: err.message }, 'uncaught exception');
  shutdown('uncaughtException', 1);
});
