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

- PR #54: [durable transactional outbox foundation](https://github.com/dipanjanswapna/anan-/pull/54).
- Branch: `feat/durable-outbox-foundation-20261129`.
- Latest observed head: `73e3649fc73f81277f78d7ac087832be13759576`.
- Includes OutboxEvent schema/migration and transactional, idempotent enqueue service/tests/docs.
- Does NOT include a dispatcher, registered handlers, retry worker, dead-letter operator UI or producer migration. Do not describe this as a functioning queue.
- Re-check current PR base/head, mergeability and latest-head CI. Do not merge if stale or checks are pending/failing.

## Next best tasks

1. Refresh PR #54 against current main and validate exact latest head.
2. Implement dispatcher with `FOR UPDATE SKIP LOCKED`, leases, crash recovery, bounded retries/backoff and dead-letter handling.
3. Add idempotent handlers and move a low-risk producer into the outbox within the same domain transaction.
4. Add PostgreSQL integration tests for transaction rollback, concurrency and retry recovery.
5. Continue production-readiness work from [known_issues.md](../../known_issues.md).

## Verification limits

This handoff is based on repository/CI state only. It does not establish production deployment, AWS credentials, live S3/CloudFront, SMS/payment/courier providers, production migration execution, backup restore, load testing or UAT.
