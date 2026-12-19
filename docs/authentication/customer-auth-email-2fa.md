# Customer authentication: email, recovery, devices and 2FA

Customer authentication is email-first. SMS OTP is not used for customer sign-up, login or password recovery. Admin and seller authentication keep their existing role-specific policies.

## Flows

### Sign-up
- Fields: full name, email address, password, confirm password, terms/privacy consent. Mobile is collected before the first purchase, not at sign-up.
- `POST /auth/signup` requires an email, normalizes it, refuses duplicate emails, checks password strength and stores an Argon2id hash.
- The API creates the customer, sends a welcome email and a signed email-verification link to `/verify-email?token=...`, and starts a session.
- Google sign-up creates the same single customer identity by verified Google email. Google never creates an ADMIN or STAFF account.

### Email verification
- `POST /auth/email/verify/request` (signed-in) sends a one-hour single-use link. Only the SHA-256 hash of the token is stored in `EmailVerificationToken`.
- `POST /auth/email/verify` spends the token once and sets `User.emailVerifiedAt`. A replay, expired link or link for an old email is refused.
- Email verification is required before customer 2FA can be enabled. Password reset, security changes and sensitive account actions use email ownership proof.

### Login and sessions
- `POST /auth/login` accepts email or a linked mobile number plus password; `rememberDevice` keeps the session 30 days, cleared keeps it 1 day.
- Error messages stay generic for unknown accounts and wrong passwords. Inactive accounts are refused.
- Customer sessions use an opaque `anan_session` HttpOnly cookie; only the SHA-256 hash is stored in `CustomerSession`.
- Maximum 2 active customer sessions. When a third device signs in, the oldest session is revoked. Real database calls take a per-user advisory lock inside a transaction before reading/revoking old sessions and creating the new one, so simultaneous logins cannot exceed the limit.
- A revoked or expired session fails on the next protected request.
- Every successful customer password or Google sign-in sends a security alert email.

### Forgot password and reset
- `POST /auth/password/reset/request` accepts only an email. It always returns the same generic message whether the account exists or not, and applies a per-account 60-second cooldown plus the IP rate limit.
- A reset link is emailed to `/reset-password?token=...`, expires after 30 minutes, is single use, and only its SHA-256 hash is stored in `PasswordResetToken`. A new request marks older unused links as spent.
- `POST /auth/password/reset/validate` checks a link before showing the form.
- `POST /auth/password/reset` validates the token, checks password strength, saves the new Argon2id hash, marks the token spent, revokes every session, sends a password-changed confirmation email, and leaves customer 2FA unchanged.

### Two-factor authentication (TOTP)
- `GET /auth/customer/totp/status`, `POST /auth/customer/totp/begin`, `confirm`, `disable`, `recovery-codes/regenerate`.
- Enable: signed-in customer, verified email, password re-authentication (when the account has a password), encrypted pending secret, QR code + manual key, first 6-digit code, then 2FA becomes active. Ten one-time recovery codes are shown once and stored as hashes; a confirmation email is sent and other sessions are signed out.
- Login with 2FA on: password or Google returns `mfaRequired` and a 5-minute challenge token, but no session. `POST /auth/login/mfa` accepts the 6-digit TOTP code or one unused `XXXX-XXXX` recovery code. Wrong codes are limited to five attempts per challenge.
- Disable: password re-authentication + current TOTP or recovery code. Sends a security email and signs out other sessions.
- Regenerate recovery codes: password + current TOTP code. Old codes stop working.
- Lost authenticator: use one unused recovery code on the login verification step. There is no self-service bypass without a recovery code.

### Account security page
`/account/security` shows email verification, change password, two-factor setup/management, active devices (sign out one or all other devices), login activity, and mobile number change. `PATCH /customers/me` and `POST /auth/email/add` send a verification email to the new address and a change alert to the old address.

## API additions
- `POST /auth/login/mfa`
- `POST /auth/password/reset/request`, `/reset/validate`, `/reset`
- `POST /auth/password/change`, `GET /auth/login-history`
- `GET /auth/customer/totp/status`, `POST /auth/customer/totp/begin`, `/confirm`, `/disable`, `/recovery-codes/regenerate`
- Existing device routes: `GET /auth/sessions`, `POST /auth/sessions/revoke-others`, `POST /auth/sessions/:id/revoke`

Web bridges: `/api/auth/password/*` (login, mfa, reset, change, customer totp, login history, sessions GET) and `/api/auth/sessions/*` (list, revoke, revoke-others).

## Schema and migration
Migration `20261219210000_customer_auth_email_security` adds:
- `PasswordResetToken` table (hash-only token, expiry, usedAt, user FK, indexes).
- `AdminMfaChallenge.rememberDevice` boolean (default true) used by customer TOTP challenges.

Existing `User` MFA fields and `AdminMfaChallenge` table are reused; no duplicate user, credential, session, MFA or recovery tables were added.

## Email
`AuthEmailsService` uses the shared `EmailDeliveryService` (`EMAIL_PROVIDER=auto|resend|smtp|mock|none`). Events: welcome, verification, email verified, password reset link, password changed, new login alert, email changed alert, 2FA enabled/disabled and recovery codes regenerated. Delivery is best-effort and never logs tokens, links or recipients in error logs. When the provider is not configured, a mail is skipped and logged; the UI never claims delivery succeeded for verification or reset (reset request keeps the generic anti-enumeration message).

## Not implemented in this pass
Passkeys/WebAuthn, suspicious-login scoring beyond alerts, a separate email delivery history screen, and delivery retry queue are not implemented. Live email delivery depends on Render having email provider credentials.
