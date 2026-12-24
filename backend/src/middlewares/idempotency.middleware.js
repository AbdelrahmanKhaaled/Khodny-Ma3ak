import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { fingerprintRequest } from '../infrastructure/idempotency/idempotency.service.js';

/**
 * HTTP adapter for the idempotency service. Wrap a mutation handler:
 *
 *   router.post('/x', requireAuth(v), idempotent({ service, operation: 'booking.confirm',
 *     handler: async (req, { tx }) => ({ status: 201, message: 'Created', data: {...} }) }));
 *
 * - The actor comes ONLY from req.auth.userId (set by the auth middleware), never from headers/body.
 * - The handler must do all its database writes through `tx`; they commit atomically with the
 *   idempotency completion record.
 * - Only `message` and `data` are stored; keep them free of secrets (enforced: sensitive keys are rejected).
 * - Not mounted anywhere in Phase 02: public mutations wait for authentication.
 */
export function idempotent({ service, operation, handler, fingerprintBody }) {
  return async (req, res, next) => {
    try {
      const actorId = req.auth?.userId;
      if (!actorId) throw ApiError.unauthorized();
      const key = req.get('idempotency-key');
      if (!key) throw ApiError.badRequest('Idempotency-Key header is required', { details: [{ in: 'header', path: 'Idempotency-Key' }] });

      const outcome = await service.execute({
        actorId: String(actorId),
        operation,
        key,
        // Binary bodies (document uploads) supply a digest instead of the raw bytes.
        fingerprint: fingerprintRequest({ method: req.method, operation, params: req.params, query: req.query, body: fingerprintBody ? fingerprintBody(req) : req.body }),
        run: async (tx) => {
          const { status = 200, message = 'OK', data = null } = await handler(req, { tx });
          return { status, body: { message, data } };
        },
      });

      res.setHeader('Idempotency-Replayed', outcome.replayed ? 'true' : 'false');
      return ApiResponse.ok(res, outcome.body?.data ?? null, { message: outcome.body?.message ?? 'OK', status: outcome.status });
    } catch (err) {
      const retry = err?.code === 'IDEMPOTENCY_IN_PROGRESS' && err.details?.[0]?.retryAfterSeconds;
      if (retry) res.setHeader('Retry-After', String(retry));
      return next(err);
    }
  };
}
