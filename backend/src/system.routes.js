import { Router } from 'express';
import { asyncHandler } from './utils/asyncHandler.js';
import { ApiResponse } from './utils/ApiResponse.js';
import { ApiError } from './utils/ApiError.js';
import { ROLES } from './infrastructure/valkey/valkey.js';

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Dependency checks reported by /readiness. Names and states only; never URLs or error text. */
export function buildReadinessChecks({ env, db, valkey }) {
  const checks = [
    { name: 'database', required: true, configured: Boolean(db?.isConfigured), run: () => db.check() },
  ];
  if (valkey) {
    checks.push(
      { name: 'cache', required: env.VALKEY_REQUIRED, configured: valkey.isConfigured(ROLES.cache), run: () => valkey.ping(ROLES.cache, env.READINESS_TIMEOUT_MS) },
      { name: 'queue', required: env.VALKEY_REQUIRED, configured: valkey.isConfigured(ROLES.queue), run: () => valkey.ping(ROLES.queue, env.READINESS_TIMEOUT_MS) },
    );
  }
  return checks;
}

/** System endpoints: liveness and readiness. Mounted BEFORE rate limiting so they stay usable. */
export function createSystemRouter({ env, db, valkey }) {
  const router = Router();
  const checks = buildReadinessChecks({ env, db, valkey });

  router.get('/health', (_req, res) =>
    ApiResponse.ok(res, { status: 'ok', uptimeSeconds: Math.round(process.uptime()) }, { message: 'Process is alive' }),
  );

  router.get(
    '/readiness',
    asyncHandler(async (req, res) => {
      const results = await Promise.all(
        checks.map(async (c) => {
          if (!c.configured) return { name: c.name, required: c.required, status: c.required ? 'down' : 'disabled' };
          try {
            await withTimeout(c.run(), env.READINESS_TIMEOUT_MS);
            return { name: c.name, required: c.required, status: 'up' };
          } catch (err) {
            req.log.warn({ check: c.name, reason: err.message }, 'readiness check failed');
            return { name: c.name, required: c.required, status: 'down' };
          }
        }),
      );
      const summary = Object.fromEntries(results.map((r) => [r.name, r.status]));
      if (results.some((r) => r.required && r.status !== 'up')) {
        throw new ApiError(503, 'Service is not ready', { code: 'NOT_READY', details: results.map((r) => ({ check: r.name, status: r.status })) });
      }
      const degraded = results.some((r) => r.status === 'down');
      return ApiResponse.ok(res, { status: degraded ? 'degraded' : 'ready', checks: summary }, { message: degraded ? 'Service is ready (optional dependency down)' : 'Service is ready' });
    }),
  );

  return router;
}
