# Security Audit Summary

Date: 2026-12-15

## Checks run (2026-12-15)
- `node scripts/security-scan.mjs`: no obvious secrets found (exit 0).
- API Jest: 83 suites / 652 tests pass; `pnpm --filter @anan/api test:auth`: 17/17 pass.
- Web: `tsc --noEmit` exit 0, ESLint exit 0, Vitest 51/51 pass across 6 files, `next build` exit 0.
- `pnpm audit --prod`: 5 vulnerabilities (1 low, 3 moderate, 1 high, 0 critical); down from 20. See `docs/security/DEPENDENCY_AUDIT.md`.
- Local production server check (`next start`): security headers present on `/`; cross-origin POST to `/api/auth/demo` returned 403; 1.1 MB JSON POST returned 413.
- Static review of API guards, sessions/cookies, CORS, rate limits, upload limits, webhook checks, storage keys, web proxies and production nginx config.

## Existing controls verified in code
- Helmet security headers in API (`apps/api/src/main.ts`); Next.js security headers added for web pages and web API routes (`apps/web/next.config.ts`).
- CORS with explicit origins (wildcard rejected).
- Global validation pipe (whitelist/forbid non-whitelisted).
- PostgreSQL-backed auth rate limiting (`AuthRateLimitService`); global API rate limiting runs in process memory per replica, and authentication actions use the shared PostgreSQL store.
- Prisma parameterized queries (SQL injection protection).
- Secret scan script (`scripts/security-scan.mjs`) clean; gitleaks workflow runs on pull requests, pushes to `main`/`develop`, and weekly.
- Password hashing uses scrypt/Argon2id (`apps/api/src/modules/auth/password.ts`).
- Admin MFA is implemented (TOTP or verified-phone OTP, fail-closed when `OTP_HASH_SECRET`/`MFA_ENCRYPTION_SECRET` is unset; KI-053). Production enrolment per admin remains an operator step.
- Admin controllers delegate authorization to services using `AdminAccessService.require(...)` or `anyAdmin` (fail-closed).
- Session tokens are stored as SHA-256 hashes; the `anan_session` cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` via `cookieSecure`.
- Auth/payment web proxy routes enforce same-origin checks and reject upstream redirects.
- SSLCommerz IPN is not proxied by the web app and is treated as a hint until validated; MFS webhook requires a 16+ char secret and timing-safe compare.
- Upload limits cap JSON bodies and image uploads; direct product-image upload checks storage-key prefix/UUID and stays under the local media root; private media keys return 404.
- CMS chat/SVG media responses set `nosniff` and sandbox CSP; local media prevents path traversal.
- No obvious `eval`, unsafe raw SQL or `child_process` use found in app source.

## Production hardening added (2026-12-15)
- **Nginx routing fixed:** `/api/v1/` goes to NestJS, `/api/` and `/` go to Next.js. Direct product-image streams get a 12 MB proxy cap and streaming buffers are off; other `/api/` bodies cap at 1 MB; API keeps its own limits. `server_tokens off`.
- **Browser headers:** every Next.js response now sends CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and HSTS.
- **Central API guard:** `apps/web/src/middleware.ts` checks all `/api/*` mutations for same-origin and Content-Length limits before route handlers read the body (1 MiB JSON, 12 MiB image streams). The public MFS webhook forwarder is exempt because the API validates its shared secret. Covered by `api-guard.test.ts` (10 cases, allowed and refused paths).
- **Dependency overrides:** patched `body-parser`, `lodash`, `form-data` 2.x, `postcss`, `qs`, `deepmerge-ts`, and `effect`; audit fell from 20 to 5 advisories with all builds/tests passing.

## Remaining findings
- **P1 — remaining dependency advisory (updated 2026-12-26):** all critical advisories are cleared (`Pillow`, `python-multipart`, `vitest`, `vite`, `tinypool`). `pnpm audit --prod` and `pnpm audit` now report no known npm vulnerabilities after scoped overrides moved `zod@3.25.76` to 4.6.7 and `glob@13.0.6` to 14.0.6. NestJS 11 (`@nestjs/*` 11.2.15, Express 5, `file-type` 21.3.4) is now in place and its bootstrap was verified against a freshly migrated PostgreSQL (`/api/v1/health/ready` 200) after marking the two delivery HTTP client numeric timeouts `@Optional()`. The dev-only `glob`/`minimatch` alerts are removed; one Pillow moderate advisory (`<=13.0.0`, ImageMath SIGFPE) has no stable patched release until 13.1.0. This repository does not call ImageMath. See `DEPENDENCY_AUDIT.md` and `known_issues.md` KI-079.
- **P2 — Compose/nginx stack not runtime-verified:** no Docker in this workspace, so the rewritten nginx config and proxy routing are static-reviewed only. Verify login/session/admin/assistant through the proxy in staging.
- **P2 — TLS termination:** the in-repo nginx config still listens on port 80 only; TLS must terminate at an external proxy or load balancer. HSTS is sent by Next.js and only takes effect over HTTPS.
- **P3 — OpenUI assistant spend control:** every ADMIN can spend Gateway credits; limits are 20 requests/min per Admin in process memory per replica, with no per-user budget or alerting. `THESYS_API_KEY` stays server-side and models are allowlisted (KI-078).
- **P3 — browser CSP test:** the local Chromium binary could not launch here (missing `libglib-2.0.so.0`), so CSP was checked by response headers only, not in a browser. The PR e2e workflow must confirm pages still work.

## Gaps / Not Implemented
- No RLS policies in Prisma schema (needs DB-level work).
- No malware scanning for uploads (needs integration).
- No centralized Security Center dashboard.
- No automated backup/restore verification.
- No automated SAST/dependency scanning in every pull-request CI yet. A manual Shannon AI pentest workflow is added at `.github/workflows/shannon-pentest.yml` (see `docs/security/shannon-pentest.md`); it has not run yet (KI-077).
- No WAF configuration in repo (provider-side).

## Priority
P0: secret rotation, admin MFA enrolment in production, DB isolation/RLS, backup restore test.
P1: upgrade both Pillow pins when 13.1.0 is on PyPI, verify the nginx/Compose routing in staging, WAF/rate limits, malware scan, monitoring, dependency scan in CI.
P2: TLS termination check, OpenUI spend budget, anomaly detection, centralized SIEM, automated posture reports.
Completed 2026-12-26: critical/high `Pillow`, `python-multipart`, `vitest`, `vite`, `tinypool`, `picomatch`, `tmp`, `glob` remediation; NestJS 11 + `file-type` upgrade.
