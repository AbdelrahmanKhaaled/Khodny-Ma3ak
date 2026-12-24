import { ApiError } from '../utils/ApiError.js';

/**
 * Role-based permission guard. FAIL-CLOSED: denies unless req.auth.permissions contains every
 * required key. The access-control module will populate req.auth.permissions.
 * Verification reviewers need explicit verification permissions; self-approval is enforced in services.
 */
export function requirePermission(...required) {
  return (req, _res, next) => {
    const granted = new Set(req.auth?.permissions ?? []);
    if (!req.auth) return next(ApiError.unauthorized());
    if (required.every((p) => granted.has(p))) return next();
    return next(ApiError.forbidden());
  };
}