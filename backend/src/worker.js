import { loadEnv, EnvValidationError } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createDatabase } from './infrastructure/database/prisma.js';
import { createValkey, ROLES } from './infrastructure/valkey/valkey.js';
import { startWorkerRuntime } from './workers/runtime.js';

/**
 * Worker process entry (independent of the API process; run under its own PM2 app).
 * Startup is fail-fast: MySQL and the queue Valkey must answer before any job is taken, otherwise the
 * process exits non-zero and the supervisor restarts it with backoff.
 */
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

const logger = createLogger(env).child({ process: 'worker' });
const db = createDatabase(env, logger);
const valkey = createValkey(env, logger, { processName: 'worker' });
let runtime;
let shuttingDown = false;

async function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'worker shutdown started');
  const force = setTimeout(() => {
    logger.error('worker shutdown timed out, forcing exit');
    process.exit(1);
  }, env.SHUTDOWN_TIMEOUT_MS);
  force.unref();
  try {
    await runtime?.stop();
    await valkey.close();
    await db.disconnect();
    logger.info('worker shutdown complete');
    process.exit(exitCode);
  } catch (err) {
    logger.error({ reason: err.message }, 'worker shutdown error');
    process.exit(1);
  }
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

try {
  if (!valkey.isConfigured(ROLES.queue)) throw new Error('VALKEY_QUEUE_URL / VALKEY_URL is not configured');
  await db.check();
  await valkey.ping(ROLES.queue, env.VALKEY_CONNECT_TIMEOUT_MS);
  await valkey.auditQueueServer();
  runtime = await startWorkerRuntime({ env, logger, prisma: await db.getClient(), valkey });
  logger.info({ concurrency: env.WORKER_CONCURRENCY, queuePrefix: env.QUEUE_PREFIX }, 'worker ready');
} catch (err) {
  logger.fatal({ reason: err.message }, 'worker failed to start');
  await shutdown('startup-failure', 1);
}
