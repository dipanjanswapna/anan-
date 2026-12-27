# ANAN — Failure Platform Next Action

Date: 2026-12-27  
Branch: `freebuff/418b6db79c0a9ee1b4324115`

## Last completed task

Added the recovery job processor and the first safe verification handler:

- `RecoveryHandlerRegistry` maps an operation to the owning feature's safe handler.
- `RecoveryProcessor` claims due PENDING jobs, reclaims expired leases, runs handlers, completes or fails each job, and never lets one failure stop the batch.
- `RefundVerifyRecoveryHandler` registers `REFUND_VERIFY` and asks the provider for refund status only. It never sends money or retries a refund.
- `GatewayRefundService` enqueues `REFUND_VERIFY` for failed or review-required gateway refunds.
- Expanded tests for the processor and handler (14 focused tests).

Previously completed in this branch:

- Admin recovery jobs page (`/admin/recovery-jobs`) with status filter and retry action, dashboard and nav links.
- Durable recovery job foundation and incident-to-job wiring.

## Changed files

- `apps/api/src/modules/recovery/recovery.processor.ts`
- `apps/api/src/modules/recovery/recovery.processor.spec.ts`
- `apps/api/src/modules/recovery/recovery-handler.registry.ts`
- `apps/api/src/modules/recovery/recovery.module.ts`
- `apps/api/src/modules/payments/refund-verify-recovery.handler.ts`
- `apps/api/src/modules/payments/refund-verify-recovery.handler.spec.ts`
- `apps/api/src/modules/payments/gateway-refund.service.ts`
- `apps/api/src/modules/payments/payments.module.ts`
- `apps/web/src/components/admin-recovery-jobs.tsx`
- `apps/web/src/app/admin/(console)/recovery-jobs/page.tsx`
- `apps/web/src/components/workspace/workspace-shell.tsx`
- `apps/web/src/app/admin/(console)/page.tsx`
- `apps/api/src/modules/recovery/recovery.service.spec.ts`
- `docs/FAILURE_RECOVERY_STATUS.md`

## Database changes

None in this slice. `RecoveryJob` migration `20270115000000_recovery_jobs` remains unapplied on PostgreSQL.

## Tests executed

- API `tsc --noEmit`: 0 errors.
- `nest build`: 0 errors.
- Jest recovery + refund handler: 3 suites / 14 tests pass.
- Web `tsc --noEmit`: 0 errors.
- Web ESLint on changed files: 0 errors.

## Known bugs / unverified

- Migration not replayed on PostgreSQL.
- Recovery processor not run against a live database or provider.
- No payment or courier recovery handler yet.
- Admin recovery UI not viewed in a signed-in browser.

## Next exact task

Add a safe `PAYMENT_VERIFY` recovery handler that queries the gateway for an attempt status and records the result without marking any order paid. Use it for payment verification review incidents. Add focused tests.

## Recommended resume commands

```
cd apps/api && npx tsc --noEmit
cd apps/api && npx nest build
cd apps/api && npx jest --config jest.config.js --runInBand src/modules/recovery src/modules/payments/refund-verify-recovery.handler.spec.ts
cd apps/web && npx tsc --noEmit
```