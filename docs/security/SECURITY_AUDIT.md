# Security Audit Summary

Date: 2026-12-13

## Existing Controls
- Helmet security headers in API (`apps/api/src/main.ts`).
- CORS with explicit origins.
- Global validation pipe (whitelist/forbid non-whitelisted).
- PostgreSQL-backed auth rate limiting (`AuthRateLimitService`).
- General API rate limiting now uses the same shared store.
- Prisma parameterized queries (SQL injection protection).
- Secret scan script (`scripts/security-scan.mjs`) clean.
- Password hashing uses scrypt/Argon2id (`apps/api/src/modules/auth/password.ts`).
- Workers catch errors and retry.
- CMS/promotion schedule workers registered.

## Gaps / Not Implemented
- No MFA for admins (needs implementation).
- No RLS policies in Prisma schema (needs DB-level work).
- No malware scanning for uploads (needs integration).
- No centralized Security Center dashboard.
- No automated backup/restore verification.
- No SAST/dependency scanning in CI (needs workflow).
- No WAF configuration in repo (provider-side).

## Priority
P0: secret rotation, admin MFA, DB isolation/RLS, backup restore test.
P1: WAF/rate limits, malware scan, monitoring, dependency scan.
P2: anomaly detection, centralized SIEM, automated posture reports.