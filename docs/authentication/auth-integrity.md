# Authentication hardening and data integrity (Item 7, 2026-12-14)

Production-level closure of the auth/data-integrity risks in `known_issues.md`:
admin second factor, Argon2id password hashing, email ownership verification,
seeded phone consistency, legacy duplicate phones, legacy unverified handling,
and account-portal role display + click-through coverage.

## Password hashing — Argon2id with legacy verify

- `hashPassword()` writes Argon2id (OWASP m=65536, t=3, p=4). New sign-ups and
  resets are always Argon2id.
- `verifyPassword()` still verifies legacy scrypt rows; a successful login
  transparently rehashes (`passwordNeedsUpgrade`) — best-effort, never blocks
  the login that proved the password.
- Proof: `item7-hardening.spec.ts`; live readback of `$argon2id$…` in `User`.

## Admin/STAFF second factor — fail-closed

- `privilegedAccountNeedsSecondFactor`: an ADMIN/STAFF account with no usable
  second factor (no verified phone, no TOTP) gets `403` and **no session**.
- Crypto-less mode (`OTP_HASH_SECRET` / `MFA_ENCRYPTION_SECRET` unset) closes
  both challenges: OTP codes are HMAC-hashed with that secret, so they cannot
  be verified safely without it (`secondFactorMethod` returns `null` first).
- Accounts with a factor keep the existing `mfaRequired` challenge
  (TOTP or phone OTP). CUSTOMER/SELLER behaviour is unchanged.
- **Operator step before deploy:** enrol a factor (verified phone or TOTP)
  for every production ADMIN/STAFF, or they will be refused at sign-in.

## Email ownership verification

- `POST /auth/email/verify/request` (authenticated) mails a signed link;
  `POST /auth/email/verify` spends it. Token = `payload.signature`
  (HMAC-SHA256 over `userId.emailHash.expiry.nonce` with `OTP_HASH_SECRET`),
  1-hour expiry, only the SHA-256 hash stored (`EmailVerificationToken`),
  single-use atomic spend bound to the requesting user's email.
- Provider unconfigured → `503` (fail-closed); `EMAIL_PROVIDER=mock` gives an
  in-memory proof locally. Real delivery needs SMTP env
  (`SMTP_HOST/PORT/USER/PASS/FROM`, see `EmailDeliveryModule`).
- Web: `/account/security` shows the email VERIFIED/UNVERIFIED badge and a
  "verify" affordance; landing on `?token=` verifies and strips the token
  from the URL.

## Phone data integrity

- Seed and demo accounts store canonical E.164 (`+88017…`) in both `phone`
  and `normalizedPhone`.
- Append-only migration `20261214130000_canonical_phone_backfill` rewrites
  format-only legacy rows (`017…` → `+88017…`) only when no other account
  owns the canonical number. It never touches `phoneVerifiedAt`: a format
  rewrite does not prove ownership.
- `scripts/report-duplicate-phones.mjs` (read-only, exit 1 = groups found)
  lists every duplicate group for operator review. **No automatic merge**:
  orders, wallet and sessions hang off the account id, so a merge must be
  reviewed by hand.

## Legacy unverified customers

Unchanged intended behaviour: an imported account with a phone but no
`phoneVerifiedAt` hits `403 PHONE_UNVERIFIED` at checkout until it passes one
OTP at `/account/security`. Count affected rows before a live migration with
the report script above.

## Account portal

- API session/profile now expose `role` and `emailVerifiedAt`; the portal
  profile shows an "Account type" row, and `/account/security` shows the role
  plus VERIFIED/UNVERIFIED badges per identity.
- The former `apps/web/e2e/account.spec.ts` (sign-in → profile → security)
  was removed with the demo data cleanup and has not been replaced; the
  current `apps/web/e2e/smoke.spec.ts` only proves the sign-in pages render.
  Signed-in browser coverage is unverified.

## Tests

- `apps/api/src/modules/auth/item7-hardening.spec.ts` — Argon2id ×2, MFA
  enforcement ×3 (challenge / no-factor 403 / crypto-less 403), email
  verification ×2 (verify + replay refused, unconfigured 503).
- Updated legacy assertions in `password-auth.spec.ts`,
  `admin-provisioning.spec.ts`, `admin-login.spec.ts` (scrypt → Argon2id,
  password-only admin session → refused/challenge contract).
