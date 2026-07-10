/**
 * Global Error Handling Middleware
 *
 * The ONLY layer that translates domain errors into HTTP responses.
 *
 * AppError subclasses (ConflictError, UnauthorizedError, NotImplementedError)
 * carry a statusCode property. This handler reads it to produce the correct
 * HTTP status, keeping all other layers (services, repositories) completely
 * independent of HTTP.
 *
 * Never expose stack traces in production — they reveal implementation details.
 */
export const errorHandler = (err, req, res, next) => {
  // Log the full error internally for debugging and monitoring.
  // Never log passwords or session secrets (coding_standards.md §10).
  console.error(err.stack);

  // AppError subclasses set statusCode explicitly.
  // Fall back to 500 for unexpected errors from pg, bcrypt, or Node itself.
  const status = err.statusCode || err.status || 500;
  const message = err.message || 'Internal Server Error';

  const response = {
    error: {
      message,
      // Only expose stack trace in development — never in production.
      ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    },
  };

  res.status(status).json(response);
};
