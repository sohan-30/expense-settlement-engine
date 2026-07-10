# Authentication Implementation Plan — Milestone 2
**Status:** Awaiting Approval  
**Version:** 2 (Post Architecture Review)  

---

## 1. Analysis

### Responsibilities of the Authentication Module

The authentication module owns exactly four concerns:

1. **Identity establishment** — creating a new user record (registration) or verifying an existing one (login, Google OAuth).
2. **Session lifecycle management** — creating, maintaining, and destroying the server-side session that carries the authenticated identity across requests.
3. **Identity resolution** — surfacing the current authenticated user (`GET /auth/me`).
4. **Access gate** — the `isAuthenticated` middleware that protects every downstream route.

It does NOT own group membership, balances, or anything financial. The boundary is strict.

### Dependencies

| Dependency | Role |
|---|---|
| `passport` | Strategy runner and session serialization/deserialization |
| `passport-local` | Username/password verification strategy |
| `passport-google-oauth20` | Google OAuth 2.0 callback strategy |
| `bcrypt` | Password hashing (12 rounds) and comparison |
| `express-session` | Server-side session storage; Passport reads/writes to `req.session` |
| `user.repository.js` | The only layer that touches the `users` table |
| `utils/email.js` | Shared email normalization utility used by service and Passport |
| `pg` pool | Raw SQL execution via `database.js` |

### Interaction with Passport

Passport acts as a middleware pipeline. It is **not** a service layer replacement — it is solely responsible for:
- Running the configured strategy (Local or Google) and calling `done(null, user)` or `done(null, false)`.
- Calling `serializeUser` to write `user.id` into `req.session.passport.user` on successful auth.
- Calling `deserializeUser` on every subsequent request to hydrate `req.user` from the session-stored ID.

Passport does NOT hash passwords. It does NOT create users. It calls the repository to find the user and calls bcrypt to compare — both of which already live in `config/passport.js`.

**Critical gap identified in current code:** The Local Strategy in `passport.js` calls `findUserByEmail(email)` without normalizing the email to lowercase first. This violates the coding standard that states email normalization happens before storage. It must also happen before lookup.

### Interaction with Session

`express-session` is configured in `app.js`:
- `saveUninitialized: false` — sessions are not written to the store until they contain data.
- `resave: false` — sessions are not re-saved to the store if they were not modified.
- On login: `passport.authenticate` calls `req.logIn()` internally, which serializes the user and writes to the session.
- On logout: `req.logout()` removes the user from `req.session.passport`, then we explicitly destroy the session and clear the cookie.

**Session fixation risk:** Passport v0.6+ calls `req.session.regenerate()` automatically on login. This must be verified and explicitly documented in code comments.

### Interaction with PostgreSQL

The repository layer is the only code that issues SQL. Passport and the service call the repository methods. The controller never touches the database directly.

---

## 2. Module Breakdown

### Files to CREATE

#### `src/utils/email.js` _(NEW)_
- **Purpose:** A pure utility module for email normalization. This is NOT business logic — it is a reusable, stateless string transformation required by multiple consumers (registration service, Passport Local Strategy, Passport Google Strategy, and any future password reset or email-change flows).
- **Responsibilities:**
  - `normalizeEmail(email)` — returns `email.trim().toLowerCase()`.
- **Dependencies:** None.
- **Why not in AuthService:** `normalizeEmail` has no dependency on business rules, the database, or bcrypt. Placing it in a utility module avoids creating an artificial import of AuthService into Passport framework configuration, which would be an awkward coupling between framework infrastructure and business domain.

#### `src/errors/AppError.js` _(NEW)_
- **Purpose:** A lightweight custom error hierarchy so services throw domain errors and never HTTP status codes directly. The global `errorHandler` middleware maps these to the correct HTTP responses.
- **Responsibilities:**
  - `AppError(message, statusCode)` — base class.
  - `ConflictError(message)` — statusCode 409. Thrown by auth service when email already exists.
  - `UnauthorizedError(message)` — statusCode 401. Thrown when credentials are invalid.
  - `NotImplementedError(message)` — statusCode 501. Thrown when Google sign-up is attempted.
- **Why custom errors:** Services become completely independent of HTTP. A service can throw a `ConflictError` without knowing that the HTTP layer will convert it to a 409. The `errorHandler` is the only place that knows about HTTP status codes.
- **Dependencies:** None.

#### `src/validators/auth.validator.js` _(NEW)_
- **Purpose:** Validates the shape and content of incoming auth request bodies.
- **Responsibilities:**
  - `validateRegister` middleware: name required, email required and valid format, password policy enforced.
  - `validateLogin` middleware: email required, password required (no length rule — wrong credentials return 401, not 400).
  - Returns `400` with a structured error body if validation fails; calls `next()` if valid.
- **Dependencies:** None (pure input inspection; no database, no bcrypt).

#### `src/services/auth.service.js` _(NEW)_
- **Purpose:** Contains all business logic for authentication.
- **Responsibilities:**
  - `register({ name, email, password })` — orchestrates duplicate check → hash → create → return safe user.
  - Throws domain errors (`ConflictError`) for duplicate email.
- **Dependencies:** `user.repository.js`, `bcrypt`, `utils/email.js`, `errors/AppError.js`.

### Files to MODIFY

#### `src/repositories/user.repository.js` _(MODIFY)_
- **Purpose:** SQL for the `users` table. Already has `findUserById` and `findUserByEmail`.
- **Responsibilities to ADD:**
  - `createUser({ name, email, passwordHash })` — inserts a new user row; returns the safe user object (no `password_hash`).
- **Critical fix:** `findUserByEmail` currently does `SELECT *`, which returns `password_hash` to any caller. This is a security violation. The Passport Local Strategy is the **only** legitimate caller that needs `password_hash`. We will create a second variant `findUserByEmailWithHash` for Passport exclusively, and change the public `findUserByEmail` to exclude `password_hash`.

#### `src/controllers/auth.controller.js` _(MODIFY)_
- **Purpose:** Translate HTTP ↔ service results.
- **Responsibilities to ADD/FIX:**
  - `register` — call `authService.register()`, call `req.logIn()` to create the session, return the safe user.
  - `login` — already correct in structure; Passport has done the work by this point. Controller just returns `req.user`. Ensure `password_hash` is never in `req.user` (see deserialization fix).
  - `logout` — must call `req.session.destroy()` + `res.clearCookie()` explicitly, not just `req.logout()`. The current implementation only calls `req.logout()`, which does not destroy the server-side session record.
  - `getMe` — already correct.
- **Dependencies:** `auth.service.js`, `passport` (indirectly via middleware).

#### `src/config/passport.js` _(MODIFY)_
- **Purpose:** Configure Passport strategies and serialization.
- **Fixes required:**
  1. Import `normalizeEmail` from `utils/email.js`. Passport does NOT import from AuthService — it uses the shared utility directly, keeping Passport independent of the business service layer.
  2. Local Strategy must apply `normalizeEmail` before `findUserByEmailWithHash`.
  3. Google Strategy must apply `normalizeEmail` before `findUserByEmail`.
  4. Google Strategy not-found path: replace `done(new Error(...))` with `done(null, false, { message: 'Google sign-up is not supported in Version 1. Please register with email.' })`. This communicates a deliberate product decision, not an error condition. See §3 for the redesigned flow.
  5. `deserializeUser` calls `findUserById`. The current `findUserById` already returns `id, email, name` (no `password_hash`). This is correct — no change needed.

#### `src/routes/auth.routes.js` _(MODIFY)_
- **Purpose:** Wire validators into the register and login routes.
- **Fixes required:**
  1. Add `validateRegister` middleware before `authController.register`.
  2. Add `validateLogin` middleware before `passport.authenticate('local')`.
  3. Google OAuth callback `failureRedirect` should point to a login page that can display the "Google sign-up not supported" flash message.

---

## 3. Request Flow

### Register — `POST /auth/register`

```
Request
  ↓
auth.routes.js          → POST /auth/register
  ↓
validateRegister        → 400 if name/email/password invalid
  ↓
auth.controller.register
  ↓
auth.service.register()
  ├── normalizeEmail(email)
  ├── user.repository.findUserByEmail(normalizedEmail)
  │     → 409 ConflictError if email already exists
  ├── bcrypt.hash(password, 12)
  └── user.repository.createUser({ name, normalizedEmail, passwordHash })
        → returns { id, name, email, created_at }
  ↓
req.logIn(user, callback)   → Passport serializes user.id into session
  ↓
201 { user: { id, name, email } }
```

### Login — `POST /auth/login`

```
Request
  ↓
auth.routes.js          → POST /auth/login
  ↓
validateLogin           → 400 if email or password missing
  ↓
passport.authenticate('local')
  ↓
passport.js LocalStrategy
  ├── normalizeEmail(email)
  ├── user.repository.findUserByEmailWithHash(normalizedEmail)
  │     → done(null, false) if user not found
  ├── bcrypt.compare(password, user.password_hash)
  │     → done(null, false) if hash mismatch
  └── done(null, user)  → Passport calls req.logIn() → session created
  ↓
auth.controller.login
  ↓
200 { user: { id, name, email } }
```

### Logout — `POST /auth/logout`

```
Request
  ↓
auth.routes.js          → POST /auth/logout
  ↓
isAuthenticated         → 401 if no active session
  ↓
auth.controller.logout
  ├── req.logout(callback)          → removes passport data from session
  ├── req.session.destroy(callback) → deletes session from store
  └── res.clearCookie('connect.sid')
  ↓
200 { message: 'Logged out successfully' }
```

### Auth Me — `GET /auth/me`

```
Request
  ↓
auth.routes.js          → GET /auth/me
  ↓
isAuthenticated         → 401 if no active session
  ↓
(on each request, Passport has already run deserializeUser:
  session → user.id → user.repository.findUserById(id) → req.user)
  ↓
auth.controller.getMe
  ↓
200 { user: req.user }   (req.user = { id, name, email } — no password_hash)
```

### Google OAuth — `GET /auth/google` + `GET /auth/google/callback`

```
GET /auth/google
  ↓
passport.authenticate('google', { scope: ['profile', 'email'] })
  ↓
Redirect to Google consent screen

--- user completes Google consent ---

GET /auth/google/callback?code=...
  ↓
passport.authenticate('google', { failureRedirect: '/auth/google/unsupported' })
  ↓
passport.js GoogleStrategy
  ├── Guard: profile.emails[0] must exist → done(err) if absent
  ├── normalizeEmail(profile.emails[0].value)  [from utils/email.js]
  ├── user.repository.findUserByEmail(normalizedEmail)
  │
  │   if found:
  │     done(null, user) → session created → redirect '/'
  │
  └── if not found:
        done(null, false)
        → failureRedirect: '/auth/google/unsupported'

GET /auth/google/unsupported
  ↓
auth.controller.googleUnsupported
  ↓
501 { error: 'Google sign-up is intentionally not supported in Version 1. Please register using email and password.' }
```

**Why this design:**
Using `done(null, false)` (authentication declined) instead of `done(new Error(...))` (system error) is the correct Passport convention for an *expected* outcome. Google sign-up being disabled is a product decision, not an exception. Routing to a dedicated endpoint (`/auth/google/unsupported`) produces a clean 501 with a human-readable explanation, making the intent explicit to both API consumers and future engineers reading the code.

---

## 4. Repository Design

#### `findUserById(id)`
- **Input:** `id` (BIGINT as JS number/string)
- **SQL:** `SELECT id, name, email, created_at FROM users WHERE id = $1`
- **Output:** `{ id, name, email, created_at }` or `null`
- **Null case:** User deleted from DB after session was created. `deserializeUser` receives `null`; Passport treats the session as invalid.
- **Note:** Intentionally excludes `password_hash`. This is the safe public projection.

#### `findUserByEmail(normalizedEmail)`
- **Input:** Normalized (lowercased, trimmed) email string
- **SQL:** `SELECT id, name, email, created_at FROM users WHERE email = $1`
- **Output:** `{ id, name, email, created_at }` or `null`
- **Null case:** Email not registered — caller handles the `null` (register service uses this to confirm no duplicate).
- **Note:** No `password_hash`. Safe for all non-Passport callers.

#### `findUserByEmailWithHash(normalizedEmail)` _(NEW)_
- **Input:** Normalized email string
- **SQL:** `SELECT id, name, email, password_hash, created_at FROM users WHERE email = $1`
- **Output:** `{ id, name, email, password_hash, created_at }` or `null`
- **Null case:** User not found during login.
- **Note:** Only called from Passport Local Strategy. No other caller may use this method. The naming convention makes the elevated privilege explicit.

#### `createUser({ name, email, passwordHash })` _(NEW)_
- **Input:** `name` (string), `email` (normalized), `passwordHash` (bcrypt hash string)
- **SQL:** `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, created_at`
- **Output:** `{ id, name, email, created_at }`
- **Null case:** N/A — a failed insert throws a PostgreSQL error (e.g., UNIQUE violation on email, caught as 23505 error code).
- **Note:** Returns the safe projection. Never returns `password_hash`.

---

## 5. Service Design

> [!NOTE]
> `normalizeEmail` is documented in §2 under `src/utils/email.js`. It is NOT part of the service — it is a shared utility imported by both this service and `passport.js`.

#### `register({ name, email, password })`
- **Responsibilities:**
  1. Normalize email.
  2. Check for duplicate email (`findUserByEmail`). If found → throw `ConflictError`.
  3. Hash password with bcrypt (12 rounds).
  4. Call `createUser`.
  5. Return the safe user object.
- **Business Rules:**
  - Email uniqueness is a business rule, not just a DB constraint. The service checks it explicitly to return a clean 409 before hitting the DB-level UNIQUE violation.
  - `password_hash` is never returned from this method.
- **Errors thrown:**
  - `ConflictError` (status 409) — "Email already in use."
  - Any unexpected `pg` error propagates as a 500.

> [!NOTE]
> The service does NOT call `req.logIn()`. Session creation is a Passport/Express HTTP concern, not a business rule. The controller is responsible for calling `req.logIn()` after `register()` returns.

---

## 6. Controller Design

Controllers contain HTTP responsibilities only. Zero business logic.

#### `register(req, res, next)`
- Calls `authService.register(req.body)`.
- On success: calls `req.logIn(user, cb)` to establish session, then responds `201 { user }`.
- On error: calls `next(err)` — the global error handler converts `ConflictError` → 409.

#### `login(req, res, next)`
- Passport has already authenticated the user and created the session by the time this runs.
- Responds `200 { user: req.user }`.
- If Passport fails, it calls `next(err)` with a status 401 before this controller runs — the error handler responds.

#### `logout(req, res, next)`
- Calls `req.logout()`, then `req.session.destroy()`, then `res.clearCookie('connect.sid')`.
- Responds `200 { message: 'Logged out successfully' }`.

#### `getMe(req, res)`
- `isAuthenticated` middleware already guarantees `req.user` exists.
- Responds `200 { user: req.user }`.

---

## 7. Validation Rules

### Register — `POST /auth/register`

| Field | Rule | Reason | Error |
|---|---|---|---|
| `name` | Required. String. `1–100` characters after trim. | DB CHECK constraint mirrors this at the schema level | 400 |
| `email` | Required. Valid email format (RFC 5322-compatible regex). | Prevents malformed strings from reaching the DB | 400 |
| `password` | Required. **Minimum 8 characters. Maximum 72 characters.** At least 1 letter. At least 1 digit. | See note below. | 400 |

**Password Policy — bcrypt 72-byte limit:**  
bcrypt silently truncates input at 72 bytes. A user who registers with a 100-character password would have only the first 72 characters hashed. If they later change their password to a new string that shares the same first 72 characters, authentication would succeed — an invisible security flaw. We enforce a maximum of 72 characters at the validator level to make this constraint explicit and prevent the silent truncation entirely. This is a standard production bcrypt practice.

**Note:** The validator does NOT normalize the email. Normalization happens inside `auth.service.register()` via `utils/email.js`. The validator only rejects structurally invalid emails.

### Login — `POST /auth/login`

| Field | Rule | Error |
|---|---|---|
| `email` | Required. Must be a non-empty string. | 400 |
| `password` | Required. Must be a non-empty string. | 400 |

**Note:** No length or format validation on login email/password. Wrong credentials produce 401, not 400. We validate only that the fields are present.

### Google OAuth

No body validation needed. The OAuth flow is entirely driven by Google's redirect. The only input we consume is `profile.emails[0].value` from Google's verified token, which we normalize before lookup.

---

## 8. Security Review

### Password Hashing
- bcrypt with 12 rounds. The salt is embedded in the hash — no separate salt storage.
- `findUserByEmailWithHash` is the only repository method that retrieves `password_hash`. All other methods explicitly exclude it.
- `password_hash` is never included in any JSON response. Never in `req.user`. Never logged.

### Timing Attack Considerations
- bcrypt.compare is inherently time-constant at the algorithm level.
- However: if the user is NOT found, we return immediately without calling `bcrypt.compare`, meaning a non-existent email returns faster than a wrong password. **Mitigation:** The Local Strategy returns the same message ("Incorrect email or password") for both cases, preventing email enumeration via error messages. Constant-time dummy comparison is an optional hardening step not required for V1.

### Session Fixation Prevention
- Passport v0.6+ calls `req.session.regenerate()` internally during `req.logIn()`. This generates a new session ID on every login, invalidating any pre-login session ID that an attacker may have planted.
- This behavior must be verified against the installed Passport version and documented in code.

### Session Cookie Settings
| Setting | Value | Reason |
|---|---|---|
| `httpOnly: true` | Blocks JavaScript from reading the cookie — prevents XSS session theft |
| `secure: true` (production) | Transmits cookie only over HTTPS |
| `sameSite` | NOT set in current `app.js` — **this is a gap** |
| `maxAge` | 24 hours |

**Risk:** `sameSite` is not currently configured. Must be set to `'lax'` (minimum) to prevent CSRF via cross-site cookie submission.

### CSRF Considerations
- The API is consumed by a browser-rendered EJS frontend (same origin). `sameSite: 'lax'` provides baseline CSRF protection for navigation-triggered state-mutating requests.
- V1 does not implement CSRF tokens. This is an accepted risk for the one-week timeline.

### Why JWT is Intentionally NOT Used
- JWTs are stateless. In a financial engine, we require the ability to immediately invalidate sessions (e.g., if a user is removed from a group, their session must not continue to authorize group actions). JWTs cannot be revoked without a server-side denylist, which reintroduces server-side state and eliminates the primary benefit of JWTs.
- Session-based auth with `express-session` gives us direct server-side control over session lifecycle at no architectural cost given our PostgreSQL dependency already exists.

---

## 9. Error Catalogue

### `POST /auth/register`

| Status | Message | Reason |
|---|---|---|
| 400 | `Validation failed` + field errors | Missing/invalid name, email, or password |
| 409 | `Email already in use` | `findUserByEmail` returns a non-null result |
| 500 | `Internal Server Error` | Unexpected database error |

### `POST /auth/login`

| Status | Message | Reason |
|---|---|---|
| 400 | `Validation failed` | Missing email or password fields |
| 401 | `Incorrect email or password` | Passport Local Strategy returns `done(null, false)` — user not found or bcrypt mismatch |
| 500 | `Internal Server Error` | Database error during user lookup |

### `POST /auth/logout`

| Status | Message | Reason |
|---|---|---|
| 401 | `Unauthorized. Please log in.` | `isAuthenticated` middleware rejects unauthenticated request |
| 500 | `Internal Server Error` | `req.session.destroy()` fails |

### `GET /auth/me`

| Status | Message | Reason |
|---|---|---|
| 200 | `{ user: { id, name, email } }` | Success |
| 401 | `Unauthorized. Please log in.` | `isAuthenticated` middleware rejects unauthenticated request |

### `GET /auth/google`

| Status | Behaviour | Reason |
|---|---|---|
| 302 | Redirect to Google | Normal OAuth initiation |

### `GET /auth/google/callback`

| Status | Message | Reason |
|---|---|---|
| 302 (success) | Redirect to `/` | Google account maps to existing user |
| 302 (unsupported) | Redirect to `/auth/google/unsupported` | Email not registered; Google sign-up is a deliberately disabled product feature |
| 500 | `Internal Server Error` | DB error during user lookup, or Google profile has no email |

### `GET /auth/google/unsupported`

| Status | Message | Reason |
|---|---|---|
| 501 | `Google sign-up is intentionally not supported in Version 1.` | Explicit product decision response |

---

## 10. Sequence Diagrams

### Register

```
Client          Route           Validator       Controller      Service         Repository      Database
  |               |                |               |               |               |               |
  |--POST /register→|               |               |               |               |               |
  |               |--validateRegister→|             |               |               |               |
  |               |               |--invalid→400   |               |               |               |
  |               |               |--valid→next()→ |               |               |               |
  |               |               |               |--register()→  |               |               |
  |               |               |               |              |--normalizeEmail()|              |
  |               |               |               |              |--findUserByEmail→|              |
  |               |               |               |              |               |--SELECT users→ |
  |               |               |               |              |               |←null/row       |
  |               |               |               |              |←null (no dupe)|               |
  |               |               |               |              |--bcrypt.hash()|               |
  |               |               |               |              |--createUser()→|               |
  |               |               |               |              |               |--INSERT users→ |
  |               |               |               |              |               |←{id,name,email}|
  |               |               |               |←{id,name,email}              |               |
  |               |               |               |--req.logIn()  |               |               |
  |               |               |               |  (session created)            |               |
  |←201 {user}    |               |               |               |               |               |
```

### Login

```
Client          Route           Validator       Passport(Local) Repository      Controller
  |               |                |               |               |               |
  |--POST /login→ |                |               |               |               |
  |               |--validateLogin→|               |               |               |
  |               |               |--invalid→400   |               |               |
  |               |               |--valid→next()→ |               |               |
  |               |--passport.authenticate('local')→|              |               |
  |               |               |               |--normalizeEmail()|             |
  |               |               |               |--findUserByEmailWithHash→|     |
  |               |               |               |               |--SELECT users→ |
  |               |               |               |               |←{id,...,hash}  |
  |               |               |               |--bcrypt.compare()             |
  |               |               |               |--done(null,user)→ req.logIn() |
  |               |               |               |                (session saved) |
  |               |--→controller.login             |               |               |
  |←200 {user}    |               |               |               |               |
```

### Google OAuth

```
Client          Route           Passport(Google) Google          Repository      Controller
  |               |               |               |               |               |
  |--GET /google→ |               |               |               |               |
  |               |--passport.authenticate('google')→             |               |
  |←302 redirect  |               |               |               |               |
  |--→ Google consent screen ───────────────────→ |               |               |
  |               |               |←code          |               |               |
  |--GET /callback→|              |               |               |               |
  |               |--passport.authenticate('google')→             |               |
  |               |               |--exchange code for token──→   |               |
  |               |               |←profile       |               |               |
  |               |               |--normalizeEmail(email) [utils/email.js]       |
  |               |               |--findUserByEmail(email)→       |               |
  |               |               |               |               |--SELECT users→|
  |               |               |               |               |←row/null      |
  |               |               | if found: done(null,user) → session → redirect '/'
  |               |               | if not found: done(null,false) → redirect '/auth/google/unsupported'
  |               |               |                               |               |
  |--GET /google/unsupported→     |               |               |               |
  |←501 { error: 'Google sign-up not supported in V1' }          |               |
```

---

## 11. Risks

### Implementation Risks

| Risk | Severity | Mitigation |
|---|---|---|
| `findUserByEmail` returns `password_hash` to any caller | **HIGH** | Create `findUserByEmailWithHash` exclusively for Passport; change public method to omit hash |
| `logout` only calls `req.logout()` without destroying session | **HIGH** | Must chain `req.session.destroy()` + `res.clearCookie()` |
| Email normalization not applied in Passport Local Strategy lookup | **HIGH** | Import `normalizeEmail` from `utils/email.js` into `passport.js` |
| bcrypt silently truncates passwords at 72 bytes | **HIGH** | Enforce `maxLength: 72` in validator. Document the reason explicitly in code. |
| `sameSite` cookie attribute missing | **MEDIUM** | Add `sameSite: 'lax'` to session cookie config in `app.js` |
| `req.user` may include `password_hash` if `deserializeUser` uses a different query | **MEDIUM** | `findUserById` already excludes it — maintain this invariant explicitly |
| Google OAuth profile may have no email | **MEDIUM** | Guard `profile.emails[0]` with a null check before `.value` access |

### Architectural Risks

| Risk | Mitigation |
|---|---|
| Passport config (`passport.js`) imports from `user.repository.js` directly, bypassing the Service layer | This is the correct and accepted design. Passport strategies are framework infrastructure, not a business domain layer. Routing through AuthService would create awkward coupling. Documented explicitly in code. |
| `normalizeEmail` needed by both AuthService and Passport config | Resolved by placing it in `src/utils/email.js` — a shared utility with no dependencies on either layer. |

### Security Risks

| Risk | Mitigation |
|---|---|
| Email enumeration via timing difference on login | Accepted for V1. Same error message for both "not found" and "wrong password" mitigates it adequately. |
| No CSRF protection | Accepted for V1 given same-origin EJS frontend and `sameSite: 'lax'`. |
| Google OAuth profile may have no email (rare edge case) | Add a null check on `profile.emails[0]` before accessing `.value`. Throw a 500-class error if absent. |

### Testing Risks

| Risk | Mitigation |
|---|---|
| Service tests depend on `bcrypt` which is slow | Use `bcrypt.rounds = 1` in test environment via env config. |
| Passport integration is hard to unit test | Services (register logic) are testable without Passport. Passport strategies should be covered by integration tests only. |

---

## 12. Self-Review

### Architectural Violations Found and Corrected

1. **`findUserByEmail` SELECT \*** — The current repository returns `password_hash` to every caller. This violates the principle that `password_hash` is never exposed outside the auth boundary. Corrected by splitting into two methods.

2. **`logout` missing `session.destroy()`** — The current controller only calls `req.logout()`. Passport removes the user from the session object, but the session record in the store remains active and the cookie persists on the client. Corrected by chaining `session.destroy()` and `clearCookie()`.

3. **Email normalization in Passport Strategy** — The Local Strategy calls `findUserByEmail` with the raw `email` string from the client. If a user registers with `User@Example.com` (stored as `user@example.com`), login with `User@Example.com` would fail because the lookup would not match. Corrected by importing and applying `normalizeEmail` inside the strategy.

4. **`sameSite` not configured** — Missing from `app.js` session cookie settings. Corrected by adding to the plan.

### Duplicated Responsibilities Found and Corrected

- Email normalization was at risk of being duplicated in both the service and Passport config. Corrected by extracting it to `src/utils/email.js` — a shared, dependency-free utility imported by both consumers.

### Unnecessary Abstractions Rejected

- A separate `SessionService` was considered and rejected. Session management is a thin, HTTP-layer concern (two lines: `destroy` + `clearCookie`). Wrapping it in a service would be over-engineering with no payoff.

### Hidden Coupling Found and Resolved

- **Passport → AuthService coupling (rejected):** V1 plan proposed importing AuthService into Passport config for `normalizeEmail`. This created hidden coupling between framework infrastructure and the business service layer. Resolved by extracting `normalizeEmail` to `utils/email.js`. Passport now depends only on a utility and a repository — both of which are infrastructure-level. Clean.
- **`passport.js` imports `user.repository.js` directly:** This is intentional and correct — Passport strategies ARE infrastructure, not business domain. This must be documented explicitly in the code to prevent future engineers from introducing a service layer call here.

---

> [!IMPORTANT]
> **Awaiting approval before implementation begins.**
> Four blocking fixes and one new file must be created:
> 1. Create `src/utils/email.js` with `normalizeEmail` utility.
> 2. Create `src/errors/AppError.js` with `ConflictError`, `UnauthorizedError`, `NotImplementedError`.
> 3. Split `findUserByEmail` into public (no hash) and `findUserByEmailWithHash` (Passport only) variants.
> 4. Fix `logout` to chain `req.session.destroy()` + `res.clearCookie()`.
> 5. Redesign Google OAuth not-found path: `done(null, false)` → redirect to `/auth/google/unsupported` → 501.
