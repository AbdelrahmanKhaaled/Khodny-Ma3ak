import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';

export function notFoundHandler(_req, _res, next) {
  next(new ApiError(404, 'Route not found', { code: 'ROUTE_NOT_FOUND' }));
}

/** Map any thrown value to a safe client response. Internal details are logged, never returned. */
export function createErrorHandler(logger) {
  return (err, req, res, _next) => {
    if (res.headersSent) return req.socket?.destroy();

    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Internal server error';
    let details;

    if (err instanceof ApiError) {
      ({ statusCode: status, code, message, details } = err);
    } else if (err instanceof ZodError) {
      status = 422;
      code = 'VALIDATION_ERROR';
      message = 'Validation failed';
      details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    } else if (err?.code === 'P2034' || /deadlock|lock wait timeout/i.test(String(err?.message ?? ''))) {
      // InnoDB resolved a lock conflict by rolling this transaction back: safe for the client to retry.
      status = 409; code = 'CONCURRENT_MODIFICATION'; message = 'The resource was modified concurrently; retry';
    } else if (err?.code === 'P2002') {
      // Unique constraint (database is the final guard). Index names are not returned to clients.
      status = 409; code = 'CONFLICT'; message = 'A record with the same unique value already exists';
    } else if (err?.code === 'P2025') {
      status = 404; code = 'NOT_FOUND'; message = 'Resource not found';
    } else if (err?.code === 'P2021' || err?.code === 'P2022') {
      // Table/column missing: the schema for this feature is not migrated in this environment (e.g. the
      // Phase 03 identity proposal on the development database). Controlled 503, no schema names leaked.
      status = 503; code = 'SCHEMA_NOT_MIGRATED'; message = 'This feature is not available in this environment yet';
    } else if (err?.code === 'P2003') {
      status = 409; code = 'REFERENCE_CONFLICT'; message = 'The record is referenced by or references another record';
    } else if (err?.type === 'entity.parse.failed') {
      status = 400; code = 'INVALID_JSON'; message = 'Malformed JSON body';
    } else if (err?.type === 'entity.too.large') {
      status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'Request body too large';
    } else if (err?.type === 'encoding.unsupported' || err?.type === 'charset.unsupported') {
      status = 415; code = 'UNSUPPORTED_ENCODING'; message = 'Unsupported encoding';
    }

    const log = req.log ?? logger;
    if (status >= 500 && !(err instanceof ApiError)) log.error({ err }, 'unhandled request error');
    else log.warn({ code, status }, message);

    return ApiResponse.error(res, { status, message, code, details });
  };
}