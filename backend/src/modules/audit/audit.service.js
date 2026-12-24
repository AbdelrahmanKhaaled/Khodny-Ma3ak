import { SENSITIVE_KEY } from '../../utils/sensitive.js';
import { createAuditRepository } from './audit.repository.js';

const AUDIT_EXTRA_KEYS = /^(code|pin|otp_?code|new_?password|current_?password)$/i;
const JWT_LIKE = /^eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}$/;
const LONG_OPAQUE = /^[A-Za-z0-9_-]{40,}$/; // refresh tokens / random secrets

/**
 * Remove anything credential-like before it is persisted: sensitive key names (password, token, otp,
 * secret, authorization, qr*, ...), JWT-shaped strings and long opaque random strings; cap size/depth.
 */
export function redactMetadata(value, depth = 0) {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'string') {
    if (JWT_LIKE.test(value) || LONG_OPAQUE.test(value)) return '[REDACTED]';
    return value.length > 500 ? `${value.slice(0, 500)}...` : value;
  }
  if (typeof value !== 'object') return value;
  if (depth > 6) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactMetadata(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value).slice(0, 50)) {
    out[k] = SENSITIVE_KEY.test(k) || AUDIT_EXTRA_KEYS.test(k) ? '[REDACTED]' : redactMetadata(v, depth + 1);
  }
  return out;
}

/** Actor/correlation context derived from the request (never from client-supplied identity fields). */
export function auditContext(req) {
  const app = req?.auth?.app;
  return {
    actorType: !req?.auth ? 'ANONYMOUS' : app === 'admin' ? 'ADMIN' : 'USER',
    actorId: req?.auth?.userId ?? null,
    correlationId: req?.id ?? null,
    ip: req?.ip ?? null,
  };
}

/**
 * Append-only audit log. record() is called with the CALLER's transaction for mutations (audit row commits or
 * rolls back with the change) and with the plain client for security events on failure paths.
 * There is no update or delete operation in this module by design.
 */
export function createAuditService({ hasher, logger }) {
  const repo = createAuditRepository();
  return {
    async record(db, { action, resourceType, resourceId = null, outcome = 'SUCCESS', metadata = null }, ctx = {}) {
      try {
        await repo.insert(db, {
          actorType: ctx.actorType ?? 'SYSTEM',
          actorId: ctx.actorId ?? null,
          action,
          resourceType,
          resourceId: resourceId === null ? null : String(resourceId),
          outcome,
          correlationId: ctx.correlationId ?? null,
          ipHash: ctx.ip ? hasher.hmac('ip', ctx.ip) : null,
          metadata: metadata === null ? undefined : redactMetadata(metadata),
        });
      } catch (err) {
        // Inside a business transaction the failure must propagate (no change without its audit row).
        if (ctx.mustSucceed !== false) throw err;
        logger.error({ action, reason: err.message }, 'audit write failed');
      }
    },
    /** Failure-path security events: never let an audit outage turn into a different auth response. */
    async recordBestEffort(db, entry, ctx = {}) {
      return this.record(db, entry, { ...ctx, mustSucceed: false });
    },
    list: (db, filters, page) => repo.list(db, filters, page),
  };
}
