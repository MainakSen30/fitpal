# FitPal account recovery (backend only)

Password recovery is a backend-only, verified-email-only OTP flow. No web or mobile
screens were added or modified for it; the existing mobile "Forgot Password" screen still
posts to the now-disabled link endpoint and must be redesigned in a later phase.

The implementation lives in:

- `apps/api/src/services/recovery.ts` — eligibility, server-derived OTP scope, reset grant issuance/consumption, reset orchestration.
- `apps/api/src/services/otp/engine.ts` — the shared OTP state machine.
- `apps/api/src/services/auth.ts` — `applyPasswordChange()`, session versioning and cache.
- `apps/api/src/routes/auth.ts` and `apps/api/src/validators/auth.ts` — HTTP contracts.
- `apps/api/src/services/email/templates/password-recovery-code.ts` — recovery code email template.
- `packages/database/src/migrations/0011_famous_colonel_america.sql` — additive `users.session_version` column.

See [`AUTH_LOGIN_MATRIX.md`](./AUTH_LOGIN_MATRIX.md) for login/IP-trust behavior and
[`EMAIL_SMTP_SETUP.md`](./EMAIL_SMTP_SETUP.md) for provider setup.

## Eligibility and account-security decision

The identifier only locates the account; it is never a delivery destination. An account
is recoverable only when **all** of these are true:

1. the normalized identifier (email or E.164 phone) resolves to an existing user;
2. the user already has a password hash;
3. the user's **stored email is verified**.

If a phone number is used as the identifier, that phone must also be verified. The OTP is
always sent to the user's stored, verified email address. A client-supplied `email`,
`destination`, `channel`, `purpose`, or reset token is ignored.

A verified email never makes an unverified phone eligible, and no recovery OTP is ever
sent by SMS. Pending signup accounts cannot use recovery. Google-only accounts
(`passwordHash = null`) are deliberately ineligible even with a verified email: recovery
never creates a password for an OAuth-only account.

## API contracts

### Send a recovery code

```http
POST /api/v1/auth/recovery/send
Content-Type: application/json

{ "identifier": "user@example.com" }
```

`identifier` uses the same server-side normalization as login: email addresses are
trimmed and lowercased; phone numbers are normalized to E.164. The client never sends a
destination, OTP purpose, token, or session.

Response for **every** identifier, including unknown, ineligible, rate-limited, and
delivery-failed cases:

```json
{ "success": true }
```

No `Set-Cookie`, token, OTP, challenge ID, account data, or internal error is returned.
No session is created and no challenge is created for an ineligible identifier.

### Verify the code and receive a reset grant

```http
POST /api/v1/auth/recovery/verify
Content-Type: application/json

{ "identifier": "user@example.com", "otp": "123456" }
```

Success returns a separate, single-use grant; it does **not** change the password,
create a session, or set a cookie:

```json
{ "verified": true, "resetToken": "<base64url>", "expiresIn": 600 }
```

`resetToken` is 32 random bytes encoded as base64url (43 characters) and is valid for
10 minutes. Failure is generic and never names the account, contact, purpose, or engine
status:

```json
{ "error": "Invalid or expired recovery code", "code": "OTP_INVALID_OR_EXPIRED" }
```

A locked state returns `400` with `OTP_LOCKED`; throttled requests return `429` with
`RATE_LIMITED`.

### Reset the password with the grant

```http
POST /api/v1/auth/recovery/reset
Content-Type: application/json

{ "resetToken": "<base64url>", "newPassword": "at-least-8-characters" }
```

`newPassword` must be 8–128 characters. Success:

```json
{ "success": true }
```

Failure returns `400`:

```json
{ "error": "Invalid or expired reset grant", "code": "RESET_GRANT_INVALID" }
```

The reset endpoint never creates a session, sets a cookie, or signs the user in. Unknown,
expired, already-used, and wrong-purpose tokens all produce the same grant error.
Endpoints use `ApiError`/`errorResponse`; unexpected failures become
`500 { error: "Unexpected server error" }` rather than raw database or SMTP errors.

## OTP scope and delivery

The engine purpose is always `password_recovery`, bound into the stored HMAC together
with challenge ID, user ID, destination, channel, and purpose. Signup, later
verification, and OTP login use different purposes, so a code from those flows cannot be
used here even if it is copied into this endpoint. The recovery state is separate from
signup/continuation state.

Recovery reuses the shared OTP engine unchanged for its policy:

- six-digit codes, hashed with `OTP_PEPPER` (never stored in plaintext);
- 10-minute expiry;
- 60-second resend cooldown;
- five sends per rolling hour;
- five wrong attempts before a one-hour lock;
- only the latest code is active;
- best-effort Redis IP limits with the Phase 5 trusted-IP rules.

Wrong attempts and locks are committed even when the overall verify request fails.
Password login remains available while a recovery OTP is locked. Email uses the existing
Gmail SMTP abstraction and the dedicated recovery code template, which contains the
code, its 10-minute expiry, "never share it" and "ignore if you did not request this"
wording, and no reset link. Tests inject in-memory senders and never contact providers.
A delivery failure leaves no usable OTP and still produces the generic `{ success: true }`
response.

## Reset grant

On successful verification a fresh 32-byte token is generated and only its hash is
stored in `passwordResetTokens`:

```
tokenHash = HMAC-SHA256(OTP_PEPPER, "password-reset-grant\0" + token)
```

The grant purpose prefix keeps it distinct from every OTP and from legacy link tokens,
which were plain SHA-256 hashes. The grant expires after 10 minutes. It is claimed with
a conditional `UPDATE ... WHERE usedAt IS NULL AND expiresAt > now() RETURNING userId`,
so concurrent use, replay, and expiry all fail closed. Consuming a grant also supersedes
any remaining active `password_recovery` challenges for that user.

## Atomicity

The verify and reset steps are deliberately separate. Verification consumes the OTP in
the engine and then inserts the grant. The password change happens only in the reset
step:

1. reject impossible grants before hashing;
2. bcrypt-hash the new password outside the transaction;
3. in one PostgreSQL transaction: conditionally claim the grant, supersede active
   recovery challenges, update `users.password_hash`, and increment
   `users.session_version` via `applyPasswordChange()`;
4. update the advisory Redis version cache after commit.

Concurrently submitted resets serialize on the conditional grant claim; only one can
change the password. Any failure in the transaction rolls back the grant claim,
challenge supersession, password change, and version increment together. A stale or
failed Redis cache write cannot keep an old session valid because validation reads
PostgreSQL.

## Session invalidation

Sessions remain opaque Redis UUIDs with a seven-day TTL, sent as an HttpOnly cookie on
web and a Bearer token on mobile. PostgreSQL is authoritative for account state and
session revocation; Redis is only session storage plus an advisory version cache.

- `createSession()` loads the user from PostgreSQL, requires a live row with at least one
  verified contact, and stores the current `users.session_version` in the session record.
- `validateSession()` reads the Redis session record, then reads the user row and current
  version from PostgreSQL on every request, rejecting missing or ineligible users and
  version mismatches.
- Password changes increment the version in the same transaction as the password hash,
  so every session for that user is invalidated. Other users keep working sessions.
- `deleteAccount()` clears the version cache as best effort.
- The Redis cache key is `session:version:<sha256(userId)>`, so no raw identifier appears
  in Redis keys.

No recovery endpoint creates a session or returns a cookie. A user whose password was
reset must sign in again with the new password.

## Disabled email-link flow

`POST /api/v1/auth/forgot-password` and `POST /api/v1/auth/reset-password` are disabled.
They return `410` with:

```json
{ "error": "Password reset links are no longer supported", "code": "RECOVERY_LINK_FLOW_DISABLED" }
```

The paths remain only so stale clients get a clear protocol response instead of a 404.
No new reset links are emailed. The mobile Forgot Password screen still targets these
routes and is therefore stale until the client is updated.

## Migrations

Migration `0011_famous_colonel_america.sql` only adds
`users.session_version integer NOT NULL DEFAULT 0`. No new table or column was added for
the OTP flow or the reset grant: `otpChallenges`, `otpVerificationStates`, and
`passwordResetTokens` are reused. Apply migrations to any environment explicitly; the
recovery tests used a fresh disposable database.

## Verification

Focused recovery tests, the full API suite against a disposable PostgreSQL/Redis pair,
API typecheck/lint, and `git diff --check` are run before handoff. See the final report
for the recorded results.
