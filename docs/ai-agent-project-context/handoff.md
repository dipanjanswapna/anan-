# Current repository handoff

> Snapshot date: 2026-11-29. Re-check GitHub before acting; this file is a handoff pointer, not a substitute for live source/PR inspection.

## Current main and architecture

- Repository: `dipanjanswapna/anan-`
- Main HEAD when prepared: `da5fed117c001950eb6ea14d03d8bb8d80fa5533`
- Architecture: Next.js 15 web app + NestJS 10 modular-monolith API + PostgreSQL/Prisma + isolated FastAPI social media worker.
- Read [repository map](../architecture/repository-map.md) for physical structure and ownership.

## Recent merged work

- PR #49: membership/loyalty earn and customer membership dashboard.
- PR #50: Admin membership segments API/proxy and authorization.
- PR #51: Admin membership insights dashboard and regex fixes.
- PR #53: horizontal runtime hardening; merge commit `bf824351cfa64232303cf607d614e022d92848cf`. PostgreSQL transaction-scoped advisory lock coordinates the seller-order expiry sweep across API replicas; `/health/live` added. CI run `46252291265` passed.

## Active work at snapshot

- Outbox dispatcher increment on top of the merged transactional outbox foundation. Branch recorded in the chat/PR; re-check live GitHub before acting.
- Backend changes in this increment:
  - `modules/outbox/`: dispatcher with `FOR UPDATE SKIP LOCKED` claims, `lockedAt`/`lockedBy` leases, expired-lease reclaim, exponential backoff, dead-letter handling, a handler registry that dead-letters unregistered event types, an `ORDER_PLACED` handler writing an idempotent Admin notification, and an Admin inspect/stats/run/replay API (`OUTBOX_MANAGE` for `STAFF`).
  - `customer-commerce.service.ts`: `ORDER_PLACED` is enqueued inside the checkout transaction.
  - `database/outbox-policy.ts` with unit tests; the stale `outbox.service.spec.ts` was rewritten to match the upsert-based service (it was failing CI).
  - Validated DTOs replaced unvalidated inline request bodies for seller shipments, seller/Admin return review, customer return requests and product images.
  - Logic fixes: address default reassignment could re-select the same address; an invalid shipment tracking URL threw a 500 instead of a 409; the creator-profile block check used an impossible query; Admin membership segment input errors returned 403 instead of 400; API bootstrap dropped buffered logs and did not report startup failures.
- Not done: PostgreSQL integration tests for the claim/lease/retry SQL, migration of external side effects to handlers, dispatcher soak/load testing, production deployment.

## Next best tasks

1. Add disposable-PostgreSQL integration tests: atomic rollback of domain write + enqueue, concurrent claim isolation, lease reclaim, backoff and dead-letter replay.
2. Move one external side effect (SMS/email delivery, courier events) into an idempotent outbox handler with provider idempotency keys.
3. Add authorization/ownership/concurrency integration tests for order, return, loyalty and Admin operations.
4. Continue production-readiness work from [known_issues.md](../../known_issues.md).

## Verification limits

This handoff is based on local repository checks only. For the outbox increment, API `tsc --noEmit` and the Jest suite pass locally; no PostgreSQL instance was available in the working environment, so the raw claim SQL, migrations and concurrency behaviour were not exercised. No production deployment, AWS credentials, live S3/CloudFront, SMS/payment/courier providers, production migration execution, backup restore, load testing or UAT is established.
