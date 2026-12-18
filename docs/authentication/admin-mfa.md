# Admin MFA

Admin and staff accounts can enrol TOTP with recovery codes. WebAuthn is not
implemented in this repository; use TOTP plus recovery codes.

## Configuration

1. Set `MFA_ENCRYPTION_SECRET` or `OTP_HASH_SECRET` to at least 32 characters.
2. Run `node scripts/mfa-check.mjs`.

## Enrolment

1. Sign in as ADMIN or STAFF.
2. Call `POST /auth/admin/totp/begin` with the account password.
3. Scan the QR code drawn from the returned `otpauth://` URI in Google Authenticator or another TOTP app, or use the Copy button and enter the secret key manually.
4. Call `POST /auth/admin/totp/confirm` with the password and the first code.
5. Store the returned recovery codes in a safe place.

## Audit

Run `./scripts/admin-mfa-audit.sh` to list active admin/staff accounts without
MFA. Production launch should require MFA for every admin and staff account.

## Recovery

- A user can disable MFA with a password and a current code or recovery code.
- An administrator can revoke sessions; use that after a suspected compromise.
- If the secret is unreadable, reset enrolment and issue new recovery codes.
