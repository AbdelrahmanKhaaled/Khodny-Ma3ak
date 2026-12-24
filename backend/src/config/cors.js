import cors from 'cors';

/** Strict allowlist. Requests without an Origin header (curl, server-to-server) are not CORS requests. */
export function createCors(env) {
  const allowed = new Set(env.CORS_ALLOWED_ORIGINS);
  return cors({
    origin(origin, callback) {
      if (!origin || allowed.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  });
}