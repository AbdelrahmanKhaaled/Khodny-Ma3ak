import { Writable } from 'node:stream';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { createApp } from '../src/app.js';

export const testEnv = (overrides = {}) => parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent', ...overrides });

/** Build an isolated app. All dependencies are injectable; defaults are in-memory fakes (MOCKED, not real services). */
export function buildTestApp({ envOverrides = {}, db, valkey, rateLimitStore, mountRoutes } = {}) {
  const env = testEnv(envOverrides);
  const lines = [];
  const sink = new Writable({ write(chunk, _enc, cb) { lines.push(chunk.toString()); cb(); } });
  const logger = createLogger({ ...env, LOG_LEVEL: envOverrides.LOG_LEVEL ?? 'silent' }, sink);
  const fakeDb = db ?? { isConfigured: true, check: async () => true, disconnect: async () => {} };
  const app = createApp({ env, logger, db: fakeDb, valkey, rateLimitStore, mountRoutes });
  return { app, env, logger, lines };
}
