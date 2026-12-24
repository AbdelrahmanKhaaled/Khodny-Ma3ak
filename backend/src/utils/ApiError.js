/** Operational error with an HTTP status and a stable machine-readable code. */
export class ApiError extends Error {
  constructor(statusCode, message, { code = 'ERROR', details, cause } = {}) {
    super(message, { cause });
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }

  static badRequest(message = 'Bad request', opts) { return new ApiError(400, message, { code: 'BAD_REQUEST', ...opts }); }
  static validation(details, message = 'Validation failed') { return new ApiError(422, message, { code: 'VALIDATION_ERROR', details }); }
  static unauthorized(message = 'Authentication required') { return new ApiError(401, message, { code: 'UNAUTHORIZED' }); }
  static forbidden(message = 'You do not have permission to perform this action') { return new ApiError(403, message, { code: 'FORBIDDEN' }); }
  static notFound(message = 'Resource not found') { return new ApiError(404, message, { code: 'NOT_FOUND' }); }
  static conflict(message = 'Conflict', opts) { return new ApiError(409, message, { code: 'CONFLICT', ...opts }); }
  static notImplemented(message = 'Not implemented') { return new ApiError(501, message, { code: 'NOT_IMPLEMENTED' }); }
  static unavailable(message = 'Service unavailable') { return new ApiError(503, message, { code: 'SERVICE_UNAVAILABLE' }); }
}