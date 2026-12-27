# ANAN — Failure Recovery Status

Date: 2026-12-27  
Branch: `freebuff/418b6db79c0a9ee1b4324115`

Status values: `VERIFIED_EXISTING`, `PARTIALLY_IMPLEMENTED`, `IMPLEMENTED_UNVERIFIED`,
`MISSING`, `BROKEN`, `BLOCKED`.

| Capability | Status | Evidence | Next action |
|---|---|---|---|
| Failure classification rules | IMPLEMENTED_UNVERIFIED | `common/failure-classification.ts`, 8/8 tests, API tsc 0 | Wire into incident recording. |
| Failure platform audit | VERIFIED_EXISTING | `docs/FAILURE_PLATFORM_AUDIT.md` | Keep current with code. |
| Failure outcome matrix | VERIFIED_EXISTING | `docs/FAILURE_OUTCOME_MATRIX.md` | Add operation-specific tests. |
| Incident management | IMPLEMENTED_UNVERIFIED | `SystemIncident`, `IncidentAction`, service, controller, admin UI, outbox dead-letter wiring, payment verification/refund/courier booking wiring | Verify on PostgreSQL and browser. |
| Payment recovery | PARTIALLY_IMPLEMENTED | Payments service and expiry workers; incident recording on verification mismatch/risk/gateway unavailable | Add provider reconciliation and duplicate-charge proof. |
| Order recovery | PARTIALLY_IMPLEMENTED | Order lifecycle docs and tests | Add stuck order detector. |
| Inventory recovery | PARTIALLY_IMPLEMENTED | Stock restore and cancellation rules | Add reservation reconciliation. |
| Courier recovery | PARTIALLY_IMPLEMENTED | Courier workers and webhook tests; incident recording on ambiguous booking/no tracking number | Add provider status check before retry. |
| Refund recovery | VERIFIED_LOCAL_DB | OL-15 verified on local PostgreSQL 17.12 (`order-lifecycle-db.spec.ts`); incident recording on gateway refund failure/review; `REFUND_VERIFY` recovery job handler (provider status check only, never sends money) | Add a live provider check when credentials exist. |
| COD reconciliation | VERIFIED_LOCAL_DB | OL-16 verified on local PostgreSQL 17.12 (`order-lifecycle-db.spec.ts`) | None for local DB; no live courier remittance feed by design. |
| Seller ledger immutability | VERIFIED_LOCAL_DB | OL-17 verified on local PostgreSQL 17.12 including concurrent delivery/refund and DB unique key | Remote concurrency soak remains external. |
| Durable background processing | PARTIALLY_IMPLEMENTED | Outbox dispatcher; `RecoveryJob` model, migration `20270115000000_recovery_jobs`, `RecoveryService`, admin retry endpoint, recovery policy rules, incident-to-job wiring, `RecoveryProcessor` (lease reclaim, handler registry, `REFUND_VERIFY`) | Add handlers for payment verification and courier booking checks; verify on PostgreSQL. |
| Admin failure center | PARTIALLY_IMPLEMENTED | Admin incidents page and admin recovery jobs page (list, status filter, retry) with same-origin proxies and nav links | Verify in a signed-in browser and add incident detail/postmortem view. |
| Monitoring health score | PARTIALLY_IMPLEMENTED | Health/Sentry/uptime | Add metrics aggregation. |
| Disaster recovery proof | BLOCKED | Scripts and runbooks | Run restore drill on PostgreSQL. |
| Browser E2E lifecycle | BLOCKED | No signed-in session | Run Playwright lifecycle. |
