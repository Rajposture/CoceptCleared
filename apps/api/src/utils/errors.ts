export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export const Errors = {
  unauthorized: (msg = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', msg),
  forbidden: (msg = 'You do not have permission to perform this action') => new AppError(403, 'FORBIDDEN', msg),
  notFound: (msg = 'Requested resource was not found') => new AppError(404, 'NOT_FOUND', msg),
  gone: (msg = 'This endpoint is no longer available') => new AppError(410, 'GONE', msg),
  conflict: (msg = 'Resource conflict') => new AppError(409, 'CONFLICT', msg),
  badRequest: (msg = 'Invalid request', details?: unknown) => new AppError(400, 'BAD_REQUEST', msg, details),
  unprocessable: (msg = 'Validation failed', details?: unknown) => new AppError(422, 'VALIDATION_ERROR', msg, details),
  tooManyRequests: (msg = 'Too many requests, please try again later') => new AppError(429, 'RATE_LIMITED', msg),
  serviceUnavailable: (msg = 'Service temporarily unavailable') => new AppError(503, 'SERVICE_UNAVAILABLE', msg),
};
