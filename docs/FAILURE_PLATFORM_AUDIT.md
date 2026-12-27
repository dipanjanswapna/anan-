# ANAN — Failure Platform Audit

Date: 2026-12-27  
Branch: `freebuff/418b6db79c0a9ee1b4324115`  
Scope: Phase Zero audit before new failure-platform implementation.

## Audit method

This audit is based on repository source, Prisma schema, migrations, existing
documentation, `feature_status.md`, `known_issues.md`, and the order-lifecycle
tracker. It does not claim any live database, provider, browser, or production
deployment result unless repository evidence supports it.

## System audit

| System | Existing implementation | Missing capability |
|---|---|---|
| Error detection | Nest `ServerErrorFilter`, Sentry capture, health readiness, worker logs, outbox dead-letter alerts. | No centralized incident detection, severity model, or correlated failure record. |
| Failure classification | HTTP exceptions, worker/provider errors, and status enums exist; some pure rules isolate business failures. | No shared failure taxonomy, incident ID, category, severity, or escalation state. |
| Payment recovery | Online payment service with server-side IPN validation, transaction reuse, expiry workers, refund service, payment journal. | No uncertain-payment investigation, duplicate-charge protection, provider reconciliation, or payment attempt history model. |
| Order recovery | Parent/seller order separation, status aggregation, cancellation guards, partial cancellation, expiry worker, return/refund rules. | No stuck-order detector, safe compensation orchestration, or parent-order creation recovery. |
| Inventory recovery | Stock restore helpers, partial quantity cancellation, reservation expiry flows. | No reservation renewal, discrepancy detection, reconciliation, or oversell prevention proof at scale. |
| Courier recovery | Courier adapters, webhook dedupe, tracking workers, booking attempts, status mapping, manual Sundarban process. | No unknown booking outcome handling, provider status check before retry, or courier reconciliation. |
| Refund recovery | Item-level returns, refund cap rules, seller ledger posts, payment journal, partial refund reconciliation rules. | No duplicate refund protection evidence, refund provider timeout handling, or refund reconciliation workflow. |
| COD reconciliation | `CodSettlement`, remittance records, COD payout reconciliation tests. | Full reconciliation against courier remittance and seller ledger is unverified on PostgreSQL. |
| Background workers | Outbox dispatcher, SMS dispatcher, courier tracking workers, expiry workers, media workers, retry/backoff in outbox. | No durable recovery job registry, universal lease handling, stuck-job detection, or crash recovery for all workers. |
| Retry engine | Outbox dispatcher retries with backoff and max attempts; some workers retry. | No operation classification, retry policy registry, jitter, circuit breakers, or retry storms protection. |
| Dead letter queue | Outbox `DEAD_LETTER` status, admin replay, dead-letter alert. | No dead-letter handling for payments, courier bookings, refunds, notifications, or reconciliation. |
| Incident management | `AdminNotification`, `AdminAuditLog`, outbox admin API. | No `SystemIncident`, incident timeline, evidence, resolution state, or admin incident center. |
| Admin dashboard | Admin pages for notifications, outbox, delivery, payments, returns, settlements. | No system reliability center, incident search/filter/detail, or safe recovery actions. |
| Customer communication | Customer notifications, SMS dispatcher, email delivery outbox. | No failure-state UX, notification history, or escalation messaging for uncertain payments/orders. |
| Seller communication | Seller notifications and pickup review notifications. | No failure-state UX for booking, stock, settlement, or refund discrepancies. |
| Monitoring | Health endpoints, Sentry, Better Stack monitors, analytics dashboard. | No operational health score, provider availability metrics, or failure SLA tracking. |
| Disaster recovery | Backup/restore scripts, migration runbook, disaster recovery doc. | Backup/restore and failover are not proven on real PostgreSQL; load testing is open. |
| Security | Auth, RBAC, webhook signatures, replay guards, ownership checks, secret handling. | No security incident classification, privileged action violation tracking, or replay protection across all providers. |
| Testing | Large Jest suite, pure rule tests, outbox PostgreSQL script, E2E partial. | No chaos tests, failure injection, recovery tests, or full browser E2E for lifecycle. |

## Feature classification

| Feature | Status | Evidence |
|---|---|---|
| Transactional outbox dispatcher | IMPLEMENTED_UNVERIFIED | `outbox-dispatcher.service.ts`, docs, tests; PostgreSQL integration not fully verified. |
| Payment callback verification | PARTIALLY_IMPLEMENTED | `payments.service.ts` IPN validation and expiry workers; uncertain payment recovery missing. |
| Parent/seller order aggregation | VERIFIED_EXISTING | `common/parent-order-status.ts` and tests. |
| Partial quantity cancellation | VERIFIED (unit/service) | `common/cancellation-rules.ts`, tests, migration pending PostgreSQL replay. |
| Item-level returns | VERIFIED (unit/service) | Return rules and tests; migration pending PostgreSQL replay. |
| Partial refund reconciliation | IMPLEMENTED_UNVERIFIED | `common/partial-refund-reconciliation.ts`, admin ledger check, tests. |
| COD reconciliation | IMPLEMENTED_UNVERIFIED | Delivery/finance suites; PostgreSQL verification pending. |
| Seller ledger immutability | IMPLEMENTED_UNVERIFIED | Finance tests; concurrency not verified on PostgreSQL. |
| Courier webhook dedupe | VERIFIED (unit/service) | Webhook replay tests. |
| Courier tracking workers | PARTIALLY_IMPLEMENTED | Pathao/Paperfly workers; live provider verification missing. |
| Admin incident management | MISSING | No incident model or center. |
| Failure classification engine | MISSING | No shared taxonomy. |
| Recovery job registry | MISSING | Workers are module-specific. |
| Reconciliation engine | PARTIALLY_IMPLEMENTED | COD and payment docs/tests; unified reconciliation missing. |
| Monitoring and health score | PARTIALLY_IMPLEMENTED | Health/Sentry/uptime; no health score. |
| Disaster recovery proof | BLOCKED | No real PostgreSQL/production exercise. |
| Browser E2E lifecycle | BLOCKED | No signed-in browser session. |

## Key risks

- Financial state can become inconsistent if an operation fails after a partial write; current recovery is module-specific.
- Unknown payment outcomes are not yet modeled as first-class investigation cases.
- Outbox coverage is limited to order placed, payment confirmed, and customer notification.
- Workers do not share a durable recovery job contract.
- No central incident record exists for escalation and evidence.
- Several migrations and fixes are unverified on real PostgreSQL.

## Recommended first implementation slice

1. Add a shared failure classification module with pure rules and tests.
2. Define incident severity and category constants.
3. Add an outcome matrix document for critical operations.
4. Add a failure recovery status tracker.
5. Keep all database changes append-only and verify with focused tests.
