# Customer Authentication QA and Security Gate Report

Generated: 2026-12-19. Scope: customer signup, login, email verification, forgot/reset password, device sessions, TOTP 2FA, recovery codes, security emails and web security center.

## Automated checks (local workspace)

| Check | Command | Result |
|---|---|---|
| Prisma client generation | `cd apps/api && ./node_modules/.bin/prisma generate` | PASS |
| API typecheck | `cd apps/api && ./node_modules/.bin/tsc --noEmit` | PASS (0) |
| Web typecheck | `cd apps/web && ./node_modules/.bin/tsc --noEmit` | PASS (0) |
| New auth spec | `cd apps/api && ./node_modules/.bin/jest --config jest.config.js src/modules/auth/customer-auth-system.spec.ts --runInBand` | PASS 7/7 |
| Existing auth regression | `cd apps/api && ./node_modules/.bin/jest --config jest.config.js src/modules/auth --runInBand` | PASS 8 suites / 37 tests |
| Full API regression | `cd apps/api && ./node_modules/.bin/jest --config jest.config.js --runInBand` | PASS 22 suites / 97 tests |
| Web lint (changed files) | `cd apps/web && ./node_modules/.bin/eslint ...` | PASS (0) |
| Web production build | `cd apps/web && NODE_OPTIONS=--max-old-space-size=4096 ./node_modules/.bin/next build` | PASS (0) |

## Covered by automated tests

- Valid signup creates customer, stores Argon2id hash, sends welcome + verification request, does not send SMS OTP.
- Duplicate email and weak password refused.
- Forgot password: unknown email and known email get the same generic answer; no email for unknown; hash-only token; 30-minute expiry; 60-second per-account cooldown; no raw token in database.
- Reset link: validate; weak password refused; single use; old/expired/unknown token refused; sessions revoked; 2FA stays enabled; confirmation email sent.
- TOTP login challenge: wrong code refused; correct TOTP code passes; challenge cannot replay; recovery code passes once and cannot replay.
- TOTP enrolment refuses unverified email and wrong password.
- Three device sign-ins with limit 2: oldest session revoked; newest two stay active.
- Existing auth regressions still pass: seller application password, admin MFA, Google One Tap verification/refusal paths, OTP races, rate limits, phone-change passwordless.

## Security checks in this pass

- Account enumeration: generic forgot-password answer and generic bad-credential message.
- Token storage: reset and verification tokens stored as SHA-256 hashes only; TOTP secret encrypted with existing AES-256-GCM helper; recovery codes hash-only.
- Session fixation/revocation: opaque random token regenerated on every login; reset and password change revoke sessions; 2FA/management revokes other sessions.
- CSRF: new web bridges enforce same-origin for POST.
- Brute force: login IP rate limits, password lock after 5 failures, MFA challenge attempt cap (5), reset IP rate limit + per-account cooldown.
- Role boundary: Google One Tap still refuses ADMIN/STAFF; customer TOTP service only serves CUSTOMER sessions; admin challenge path unchanged.

## Live deployment and real API/database checks (2026-12-19)

Environment: Render API `https://anan-api.onrender.com/api/v1` (deploy `dep-dcjfa4dbedkc73fdq790`, commit `5fe98bb`, status live), Vercel web `https://anan-web.vercel.app`. Migration `20261219210000_customer_auth_email_security` is applied live (`finished_at 2026-12-19 21:08:46Z`, not rolled back). Temporary QA users were deleted afterwards; verification query returned 0 QA users, 0 sessions, 0 reset tokens, 0 verification tokens and 0 MFA challenges.

### Bug found and fixed during live QA

- **Symptom:** `POST /api/v1/auth/signup` returned HTTP 500 `An unexpected server error occurred.` after the user row was created; no session was issued.
- **Cause:** `session-issue.ts` detached `prisma.$transaction` into a local variable, so Prisma lost its method binding and threw `Cannot read properties of undefined (reading '_engineConfig')` on the first live signup.
- **Fix:** call the transaction through `prisma.$transaction(...)` directly. Commit `5fe98bb`. Re-ran `customer-auth-system.spec.ts` 7/7 and API typecheck 0, deployed, and live signup then returned 201 with a session token.

### Live results

| Check | Result |
|---|---|
| Valid signup, email-first, no SMS OTP | PASS — 201, session token, `verificationEmailSent: false` because provider is not configured |
| Duplicate email signup | PASS — 400 |
| Weak password signup | PASS — 400 |
| Wrong password login | PASS — 401 generic message |
| Device A, B, C login with limit 2 | PASS — 200/200/200; A token then 401; B and C 200; active device list shows 2 |
| Six concurrent logins (race) | PASS — all 6 created, exactly 2 active sessions remained and list reports 2 |
| Unlinked mobile login | PASS — 401 |
| Forgot password known vs unknown email | PASS — both 202 with identical generic answer |
| Reset token validate / reset / old password / link reuse / session revocation | PASS — 200 / 200 / 401 / 400 / old session 401 |
| TOTP begin (password + verified email) | PASS — 200 with secret and `otpauth://totp/` URI |
| TOTP confirm wrong code / correct code | PASS — 401 / 200 with 10 recovery codes |
| Regenerate recovery codes | PASS — 200 with 10 new codes |
| 2FA login challenge | PASS — password returns `mfaRequired: true`, no session token |
| TOTP expired-window code | PASS — 401 |
| Recovery code login and replay | PASS — 200 with session, replay 401 |
| Disable 2FA wrong password / correct password+code | PASS — 401 / 200; next login returns direct session |
| Logout current device | PASS — 200; same token then 401 |
| Logout all other devices | PASS — old session 401, current session 200 |
| Brute force (6 wrong logins) | PASS — 5×401, 6th 429, correct password then 429 during cooldown/lock |
| Invalid reset token | PASS — 400 |
| Invalid verification token | PASS — 400 |
| Login history and active devices endpoints | PASS — returned login entries and 2 active devices |
| Vercel pages `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email`, `/account/security` | PASS — all HTTP 200 |
| Live verification email delivery / valid verification link | **BLOCKED** — Render logs show `Security email skipped (...): email provider is not configured.` Signup returns `verificationEmailSent: false`; no provider key on Render, so real inbox delivery and a signed valid verification link could not be tested live. Covered by local unit tests only. |

## Release gate status

- Local automated code/security tests: PASS.
- Live migration, API, database, session, device limit, reset and 2FA flows: PASS after the signup session-issue fix.
- **Release gate: BLOCKED** until the following mandatory live items pass:
  1. Configure email delivery on Render (`RESEND_API_KEY` plus verified sending domain, or SMTP credentials) and prove real inbox delivery for welcome, verification, reset, login alert, password changed and 2FA alerts.
  2. Verify live email-verification with a real signed link (valid, reused, expired, resend cooldown).
  3. Real Google sign-in with a configured test client and test user.
- Not covered automatically: real multiple browsers (API tests simulated devices), passkeys, suspicious-login scoring, email retry history.
- Human review and limited staging UAT remain required before public launch.
