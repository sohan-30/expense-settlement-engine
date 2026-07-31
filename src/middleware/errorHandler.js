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
 *
 * Content Negotiation:
 * AJAX requests from group.js / dashboard.js send:
 *   Accept: application/json
 * Browser form submissions (login, register) send:
 *   Accept: text/html,...
 *
 * We check req.accepts(['json', 'html']) which returns whichever is preferred.
 * If 'json' wins → return structured JSON error.
 * If 'html' wins → flash + redirect back (for form submissions).
 *
 * Why not X-Requested-With: jQuery sends it; native Fetch does not by default.
 * Using the Accept header is more reliable and standards-compliant.
 */
export const errorHandler = (err, req, res, next) => {
  // Log the full error internally for debugging and monitoring.
  // Never log passwords or session secrets (coding_standards.md §10).
  console.error(err.stack);

  // AppError subclasses set statusCode explicitly.
  // Fall back to 500 for unexpected errors from pg, bcrypt, or Node itself.
  const status = err.statusCode || err.status || 500;
  const message = err.message || 'Internal Server Error';

  // Determine whether this is an AJAX/API request or a browser form submission.
  // req.accepts(['json', 'html']) returns the format most preferred by the client.
  // AJAX Fetch requests set Accept: application/json → 'json' wins.
  // Browser form POSTs set Accept: text/html,... → 'html' wins.
  const preferredFormat = req.accepts(['json', 'html']);
  const isAjax = preferredFormat === 'json';

  // For browser form submissions: redirect back with a flash message.
  // Passport sets failWithError:true so failures reach here as 401 errors.
  if (!isAjax && req.flash) {
    if (status === 401) {
      req.flash('error', 'Invalid email or password.');
      return res.redirect(req.originalUrl || '/auth/login');
    }
    if (status === 409 || status === 422 || status === 400) {
      req.flash('error', message);
      // Redirect back to the exact URL that was POSTed to (avoids Referrer-Policy issues)
      const fallback = req.originalUrl || '/';
      return res.redirect(fallback);
    }
  }

  // API clients receive structured JSON (Postman, AJAX, mobile, etc.)
  const response = {
    error: {
      message,
      // Only expose stack trace in development — never in production.
      ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    },
  };

  res.status(status).json(response);
};
