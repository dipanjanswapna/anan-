# ANAN — Failure Platform Next Action

Date: 2026-12-27  
Branch: `freebuff/418b6db79c0a9ee1b4324115`

## Last completed task

Added durable recovery job foundation:

- `RecoveryJob` Prisma model and append-only migration `20270115000000_recovery_jobs`.
- `RecoveryService` with enqueue, list, detail, claim, complete, fail, and operator retry.
- `RecoveryController` at `/admin/recovery-jobs` guarded by `PLATFORM_MANAGE`.
- Web proxy `apps/web/src/app/api/admin/recovery-jobs/[...path]/route.ts`.
- Pure `common/recovery-policy.ts` with retry classification, backoff, and dead-letter rules (5 tests).

Also previously completed in this branch:

- Incident recording wired into payment verification, gateway refunds, and ambiguous courier bookings.

## Changed files

- `apps/api/prisma/schema.prisma`
- `apps/api/prisma/migrations/20270115000000_recovery_jobs/migration.sql`
- `apps/api/src/common/recovery-policy.ts`
- `apps/api/src/common/recovery-policy.spec.ts`
- `apps/api/src/modules/recovery/*`
- `apps/api/src/app.module.ts`
- `apps/web/src/app/api/admin/recovery-jobs/[...path]/route.ts`
- `docs/FAILURE_RECOVERY_STATUS.md`

## Database changes

- New `RecoveryJob` table (migration `20270115000000_recovery_jobs`, not yet applied to PostgreSQL).

## Tests executed

- API `tsc --noEmit`: 0 errors.
- `nest build`: 0 errors.
- Web `tsc --noEmit`: 0 errors.
- Jest recovery-policy + incidents: 8 tests pass.

## Known bugs / unverified

- Migration not replayed on PostgreSQL.
- Recovery jobs are now created by incident recording (best-effort).
- Admin recovery UI not built.
- Browser verification pending.

## Next exact task

Build an admin recovery job list/retry UI and add focused tests for RecoveryService claim/complete/fail/retry against a Prisma mock. Then wire recovery jobs to actual verification actions (payment reconcile, refund verify, courier booking check).

## Recommended resume commands

```
cd apps/api && npx tsc --noEmit
cd apps/api && npx nest build
cd apps/api && npx jest --config jest.config.js --runInBand src/common/recovery-policy.spec.ts src/modules/incidents
cd apps/web && npx tsc --noEmit
```