/**
 * AppError — Custom Error Hierarchy
 *
 * Why: Services must throw domain errors, never HTTP status codes.
 * The global errorHandler is the ONLY layer that translates these into
 * HTTP responses. This keeps services completely independent of Express.
 *
 * Usage:
 *   throw new ConflictError('Email already in use.');
 *   throw new UnauthorizedError('Incorrect email or password.');
 *   throw new NotImplementedError('Google sign-up is not supported in Version 1.');
 */

export class AppError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    // Maintains proper stack trace in V8 (Node.js)
    Error.captureStackTrace(this, this.constructor);
  }
}

// 409 — A resource conflict prevented the operation (e.g., duplicate email).
export class ConflictError extends AppError {
  constructor(message) {
    super(message, 409);
  }
}

// 401 — The request lacks valid authentication credentials.
export class UnauthorizedError extends AppError {
  constructor(message) {
    super(message, 401);
  }
}

// 501 — The operation is intentionally not implemented in this version.
// Use this for deliberate product decisions, not missing code.
export class NotImplementedError extends AppError {
  constructor(message) {
    super(message, 501);
  }
}

// 404 — The requested resource does not exist.
export class NotFoundError extends AppError {
  constructor(message) {
    super(message, 404);
  }
}

// 403 — The requester is authenticated but lacks permission for this operation.
export class ForbiddenError extends AppError {
  constructor(message) {
    super(message, 403);
  }
}

// 422 — The request is well-formed but violates a financial or business invariant.
// Used when: split sum ≠ expense total, empty participants, etc.
// Distinct from 400 (bad shape) — the JSON is valid, types are correct, but the
// business rule cannot be satisfied with the provided values.
export class UnprocessableError extends AppError {
  constructor(message) {
    super(message, 422);
  }
}
