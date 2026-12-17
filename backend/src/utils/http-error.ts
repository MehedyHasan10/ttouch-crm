export type ErrorDetails = Record<string, unknown> | unknown[] | undefined;

export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code = 'ERROR',
    public readonly details?: ErrorDetails,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/**
 * Raised when identifiers in a request point to different existing records
 * (for example a Customer ID and phone number that belong to two customers).
 * Imports record these rows as CONFLICT instead of ERROR.
 */
export class ConflictError extends AppError {
  constructor(message: string, details?: ErrorDetails, code = 'CONFLICT') {
    super(409, message, code, details);
    this.name = 'ConflictError';
  }
}

export const badRequest = (message: string, details?: ErrorDetails) => new AppError(400, message, 'BAD_REQUEST', details);
export const validationError = (message: string, details?: ErrorDetails) =>
  new AppError(422, message, 'VALIDATION_ERROR', details);
export const unauthorized = (message = 'Please sign in to continue') => new AppError(401, message, 'UNAUTHORIZED');
export const forbidden = (message = 'You do not have permission to perform this action') =>
  new AppError(403, message, 'FORBIDDEN');
export const notFound = (message = 'Record not found') => new AppError(404, message, 'NOT_FOUND');
export const conflict = (message: string, details?: ErrorDetails) => new ConflictError(message, details);
