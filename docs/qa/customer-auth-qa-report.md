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

## Release gate status

- Local automated code/security tests: PASS.
- Live deployment, migration and real API/database/email verification: see the deployment note in `feature_status.md` (updated after deployment). Do not treat local tests as production proof.
- Not covered automatically: real Google token sign-in (needs configured test client + user), real inbox delivery (needs provider credentials and configured domain), real multiple browsers (API/session tests simulate devices), passkeys, suspicious-login scoring, email retry queue.
- Human review and limited staging UAT remain required before public launch.
