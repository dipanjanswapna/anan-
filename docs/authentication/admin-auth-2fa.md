# ANAN Admin Authentication and Two-Factor Security

Status: implemented in part on 2026-12-18. Core admin sign-in, Google admin sign-in, TOTP policy and self-service settings are live in code. Step-up authentication for money and role changes is specified here but is not implemented yet.

## 1. Scope

This specification covers the ANAN admin console (`ADMIN` and `STAFF` accounts). Customer and seller sign-in are separate and are not changed by this work.

Supported admin sign-in methods:
- Email or mobile number + password.
- Approved Google account (Google Identity Services ID token).

Supported second factors:
- TOTP (Google Authenticator, Microsoft Authenticator and other TOTP apps).
- SMS OTP to a verified mobile number, when an SMS provider is configured.
- Single-use recovery codes.

## 2. Role and 2FA policy

| Role / permission set | 2FA policy | Can turn 2FA off |
|---|---|---|
| Super Admin (`isSuperAdmin`) | Mandatory | No |
| Full-access `ADMIN` role | Mandatory | No |
| STAFF with finance or payment management | Mandatory (Finance Admin) | No |
| STAFF with staff, session or platform management | Mandatory (Security Admin) | No |
| Other STAFF (moderation, support, catalog, content, digital, social, membership) | Optional | Yes, with re-authentication |
| Vendor Admin | Follows vendor security policy | Not applicable in this codebase |

Rules:
- No admin can turn off mandatory 2FA using their own account.
- 2FA is off by default. A challenge is issued only when the account has actually enrolled a factor (TOTP or verified phone with SMS enabled).
- When 2FA is off, password or Google sign-in succeeds directly.
- Turning 2FA off, starting enrolment, confirming enrolment or issuing new recovery codes needs re-authentication: password for password accounts, the current authenticator or recovery code for Google-only accounts.
- Every security change writes `AdminAuditLog`, revokes other sessions and sends an admin security notification.

The policy is implemented in `apps/api/src/modules/auth/admin-mfa-policy.ts`. It uses the existing RBAC registry in `admin-permissions.ts`; no new permission strings were added.

## 3. Login flow

1. The browser sends email/password to `POST /auth/admin/login`, or a Google ID token to `POST /auth/admin/google`.
2. The API verifies the password or Google token. Google tokens are verified for signature, issuer, audience, expiry and verified email. Google sign-in never creates an admin account; the email must already belong to an active `ADMIN` or `STAFF` account.
3. The API checks account status.
4. The API runs the 2FA policy gate:
   - TOTP enrolled: return a 5-minute challenge token.
   - Verified phone and SMS enabled: send an admin login OTP and return a 5-minute challenge token.
   - No factor and mandatory: return a 10-minute TOTP setup token.
   - No factor and optional: issue the session directly.
5. `POST /auth/admin/login/mfa` consumes the challenge token and a code. TOTP, phone OTP and recovery codes are accepted. Five wrong codes spend the challenge.
6. `POST /auth/admin/totp/setup/begin` and `.../confirm` complete first-time enrolment and then issue the session plus 10 recovery codes.

## 4. Self-service security settings

Signed-in admins manage 2FA at `/admin/security` (`AdminTotp` component, `auth/admin/totp/*` API).

- Status shows enrolled/enabled state, enrolment date, recovery codes left, mandatory/optional policy, policy reason and whether the account has a password.
- Enrolment is two steps: begin stores an encrypted pending secret; confirm flips it on after the first correct code and issues recovery codes.
- Mandatory accounts cannot disable TOTP. The disable button is hidden and the API refuses with `403`.
- Optional accounts can disable TOTP with re-authentication and a current code or recovery code.
- Recovery codes can be regenerated with a current TOTP code.
- All changes sign out other sessions.

## 5. Database mapping

No new tables were added. The existing tables are used as follows:

| Requested table | Existing table used |
|---|---|
| admin_users | `User` rows with role `ADMIN` or `STAFF` |
| admin_auth_providers | `User.normalizedEmail` plus verified Google email; no separate provider table is needed |
| admin_security_settings | `User.mfaEnabled`, `mfaEnrolledAt`, `mfaRecoveryCodes`, `isSuperAdmin`, `AdminPermission` rows |
| admin_mfa_methods | `User.mfaSecret` (TOTP), verified phone + `PlatformPolicy.auth.sms_otp` (SMS) |
| admin_mfa_challenges | `AdminMfaChallenge` |
| admin_recovery_codes | `User.mfaRecoveryCodes` (hashed, single use) |
| admin_sessions | `CustomerSession` |
| admin_audit_logs | `AdminAuditLog` |
| admin_login_attempts | `AuthIdentityLog` plus `AdminAuditLog` |

TOTP secrets are encrypted at rest with the existing MFA encryption secret. SMS OTPs are HMAC-hashed by `OtpService`. OTP expiry, resend cooldown and attempt limits are already enforced by `OtpService`.

## 6. Extra security rules

Implemented now:
- Password and Google ID token verification on the backend.
- No privileged session without MFA for mandatory accounts.
- TOTP secret encryption.
- SMS OTP hashing and rate limiting.
- Admin logout and force logout of other sessions.
- Security notifications on MFA changes.
- Session revocation on MFA changes.
- CSRF protection through same-origin checks on browser bridges.

Not implemented yet:
- Dedicated admin login attempt table beyond `AuthIdentityLog`.

Implemented now (2026-12-20):
- New-device login alerts: a sign-in from an IP or user agent not previously
  seen for the account sends an email alert (best-effort).
- Suspicious-login guard: 5 failed password attempts for one account in 15
  minutes returns HTTP 429; distributed-attack (3+ distinct IPs) and
  credential-stuffing (3+ distinct accounts from one IP) detection added.
- Step-up authentication before refund review and payout review (see
  `admin-step-up.md`).

These are tracked in `known_issues.md`.

## 7. Tests

- `apps/api/src/modules/auth/item7-hardening.spec.ts`
- `apps/api/src/modules/auth/admin-bootstrap.spec.ts`
- `apps/api/src/modules/auth/admin-totp-setup.spec.ts`
- Full API Jest run: 18 suites / 78 tests pass after this change.
- API `tsc --noEmit`: 0 errors.
- Web `tsc --noEmit`: 0 errors.
- Web `next build`: success.

## New-device alerts and suspicious-login guard (2026-12-20)

- New device: when an admin signs in successfully from an IP or user agent
  not previously seen for that account, an email alert is sent (best-effort)
  via `AuthEmailsService.sendLoginAlert`. The device fingerprint is the
  composite of IP address and user agent.
- Suspicious login: after 5 failed password attempts for one account within
  15 minutes, further attempts are refused with HTTP 429 until the window
  passes. Distributed-attack (3+ distinct IPs for one account) and
  credential-stuffing (3+ distinct accounts from one IP) patterns are also
  blocked. Failures are recorded in `AuthIdentityLog` (with user agent).
