/**
 * Auth Validator
 *
 * Responsibility: Validate the shape and content of incoming auth request
 * bodies ONLY. No business logic. No database queries. No normalization.
 *
 * Why no normalization here:
 * Normalization (lowercasing email) is a business concern that happens in the
 * service layer. The validator only rejects structurally invalid input.
 *
 * On failure: returns 400 with a structured errors array.
 * On success:  calls next() — the controller takes over.
 */

/**
 * Validates POST /auth/register request body.
 *
 * Password policy enforces the bcrypt 72-byte hard limit as a maximum.
 * bcrypt silently truncates input beyond 72 bytes. Without a server-side
 * maximum, two different passwords sharing the same first 72 characters
 * would both authenticate successfully — an invisible security flaw.
 */
export const validateRegister = (req, res, next) => {
  const errors = [];
  const { name, email, password } = req.body;

  // name
  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    errors.push({ field: 'name', message: 'Name is required.' });
  } else if (name.trim().length > 100) {
    errors.push({ field: 'name', message: 'Name must not exceed 100 characters.' });
  }

  // email
  if (!email || typeof email !== 'string' || email.trim().length === 0) {
    errors.push({ field: 'email', message: 'Email is required.' });
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    errors.push({ field: 'email', message: 'Email must be a valid email address.' });
  }

  // password
  if (!password || typeof password !== 'string') {
    errors.push({ field: 'password', message: 'Password is required.' });
  } else {
    if (password.length < 8) {
      errors.push({ field: 'password', message: 'Password must be at least 8 characters.' });
    }
    // bcrypt hard limit: input beyond 72 bytes is silently truncated.
    // Enforcing this at validation prevents a class of subtle auth bugs.
    if (password.length > 72) {
      errors.push({ field: 'password', message: 'Password must not exceed 72 characters.' });
    }
    if (!/[a-zA-Z]/.test(password)) {
      errors.push({ field: 'password', message: 'Password must contain at least one letter.' });
    }
    if (!/[0-9]/.test(password)) {
      errors.push({ field: 'password', message: 'Password must contain at least one digit.' });
    }
  }

  if (errors.length > 0) {
    // Content negotiation: browser form POST → flash + redirect; API → JSON.
    if (req.accepts(['json', 'html']) === 'html' && req.flash) {
      errors.forEach(e => req.flash('error', e.message));
      return res.redirect('/auth/register');
    }
    return res.status(400).json({ error: 'Validation failed.', errors });
  }

  next();
};

/**
 * Validates POST /auth/login request body.
 *
 * Only checks presence — not format or length.
 * Wrong credentials produce 401, not 400. We only reject requests
 * missing the fields entirely.
 */
export const validateLogin = (req, res, next) => {
  const errors = [];
  const { email, password } = req.body;

  if (!email || typeof email !== 'string' || email.trim().length === 0) {
    errors.push({ field: 'email', message: 'Email is required.' });
  }

  if (!password || typeof password !== 'string' || password.trim().length === 0) {
    errors.push({ field: 'password', message: 'Password is required.' });
  }

  if (errors.length > 0) {
    // Content negotiation: browser form POST → flash + redirect; API → JSON.
    if (req.accepts(['json', 'html']) === 'html' && req.flash) {
      errors.forEach(e => req.flash('error', e.message));
      return res.redirect('/auth/login');
    }
    return res.status(400).json({ error: 'Validation failed.', errors });
  }

  next();
};
