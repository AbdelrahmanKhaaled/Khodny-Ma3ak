import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { createCors } from './config/cors.js';
import { mountSwagger } from './config/swagger.js';
import { requestId } from './middlewares/request-context.middleware.js';
import { blockPrivatePaths } from './middlewares/private-paths.middleware.js';
import { createRateLimiter } from './middlewares/rate-limit.middleware.js';
import { createErrorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import { createSystemRouter } from './system.routes.js';
import { createMemoryRateLimitStore } from './infrastructure/valkey/rate-limit.store.js';

/**
 * Build the Express application. No listening, no env reads, no I/O at import time:
 * everything is injected so tests can create isolated apps.
 *
 * Order matters: health/readiness are mounted BEFORE the rate limiter and body parsers so they stay
 * usable when Valkey is down; the limiter runs before body parsing to reject abuse cheaply.
 */
export function createApp({ env, logger, db, valkey, rateLimitStore, mountRoutes, docs }) {
  const app = express();
  app.disable('x-powered-by');
  // TRUST_PROXY is false, a hop count, or an explicit proxy list (never blanket true): see env.js.
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url?.split('?')[0], remoteAddress: req.remoteAddress }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());
  app.use(createCors(env));
  app.use(blockPrivatePaths);

  app.use('/api/v1', createSystemRouter({ env, db, valkey }));

  const store = rateLimitStore ?? createMemoryRateLimitStore();
  app.use(createRateLimiter({ store, env, logger }));
  app.use(express.json({ limit: env.BODY_LIMIT, strict: true }));
  app.use(express.urlencoded({ extended: false, limit: env.BODY_LIMIT }));

  mountSwagger(app, env, docs);
  // Module routers are mounted here as modules are implemented, e.g. app.use('/api/v1/auth', authRouter).
  // mountRoutes lets composition code and tests add routers without changing the foundation.
  mountRoutes?.(app);

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
