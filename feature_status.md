# ANAN — Feature status ledger

> Updated 2026-11-29. “Merged” means code is on main; it does not mean production deployment, provider setup, production migration execution or UAT is complete. Verify live GitHub state before using this snapshot for a later session.

## Repository snapshot

- Repository: `dipanjanswapna/anan-`
- Main HEAD when this document was prepared: `da5fed117c001950eb6ea14d03d8bb8d80fa5533`
- Stack: pnpm 10, Node 22+, Next.js 15/React 19, NestJS 10, PostgreSQL 16, Prisma 6, Python/FastAPI media worker.
- Active work: PR #54 transactional outbox foundation, branch `feat/durable-outbox-foundation-20261129`, latest observed head `73e3649fc73f81277f78d7ac087832be13759576`; CI run `46252554883` completed successfully for the main scalable-runtime PR, while PR #54's own latest-head CI must be checked separately. PR #54 is not merged in this snapshot.

## Status vocabulary

- **Merged foundation:** code is on main; integration/deployment may remain incomplete.
- **Partial:** only a subset or first-stage workflow exists.
- **Planned:** product decision exists; implementation not verified.
- **Not verified:** no reliable evidence of execution in target environment.
- **Blocked:** named dependency prevents safe progress.

## Current feature map

| Domain | Current state | Notes / evidence |
|---|---|---|
| Public storefront/catalog | Merged foundation | Next App Router home, product/category/deal/store/help pages; API catalog filters and approved-only visibility. |
| Customer auth | Partial | OTP request/verify and session foundations exist; real SMS provider configuration and full production security operations not verified. |
| Seller onboarding | Merged foundation | Public application + Admin review; approval required before seller privileges. |
| Seller products | Merged foundation | Seller product create/edit/submit/archive lifecycle and Admin approval UI/API. |
| Product media | Partial | S3 presigned upload and Admin review foundation; product image safety/configuration and production CDN remain. |
| Cart/wishlist/checkout | Partial | Customer commerce flows and COD checkout exist; online payments and shipping price engine are absent. |
| Orders | Merged foundation | Parent/child orders, seller acceptance and expiry/cancellation foundation, audit/notifications. |
| Returns/refunds | Partial | Customer request, seller review and Admin review; no automated payment refund or finance ledger. |
| Shipping | Partial | Shipment/tracking records; live courier integration/webhooks not verified. |
| Membership/loyalty | Merged foundation (PR #49) | Points accrue for delivered eligible merchandise subtotal; tier dashboard. Redemption, expiry and refund/return clawbacks not implemented. |
| Admin membership segments | Merged foundation (PR #50) | ALL/AT_RISK/DORMANT reporting and API authorization. Inactivity uses loyalty account update timestamps, not proven last-login/order timestamps. |
| Admin membership dashboard | Merged foundation (PR #51) | Tier metrics, inactivity filters, customer table and pagination. |
| Social Studio | Merged foundation | Creator profiles, single-media posts, feed, follow/like/comment/save, reports/blocks, notifications and Admin moderation. Safety/operations remain incomplete. |
| Social media worker | Merged foundation | Quarantine-only scanning/normalization/transcoding service; production AWS setup and human moderation remain. |
| Horizontal runtime | Merged foundation (PR #53) | PostgreSQL advisory lock around bounded seller-order expiry sweep; liveness endpoint; scaling runbook. No production orchestration/load test. |
| Durable event outbox | PR #54, not merged | PostgreSQL event schema + migration + enqueue service/test/doc on feature branch; no dispatcher/handlers yet. |
| Online payments | Planned | bKash/Nagad/SSLCommerz and webhook reconciliation absent. |
| Finance/payouts | Planned | No automated seller payout/settlement. |
| Coupons/promotions | Planned | Not implemented as an end-to-end system. |
| Production deployment | Not verified | No verified production ECS/RDS/CloudFront, secret manager, backups or restore exercise. |

## Main architecture

- `apps/web`: Next.js storefront, customer/seller/Admin pages and server-side same-origin proxies.
- `apps/api`: NestJS modular monolith with auth, catalog, customers, health, sellers and social-studio modules.
- `apps/api/prisma`: canonical schema and append-only migration chain.
- `services/social-media-worker`: isolated FastAPI media processing worker.
- `docs`: architecture, feature contracts, operations and AI context.

Read [docs/architecture/repository-map.md](docs/architecture/repository-map.md) for physical file ownership and shared-file hotspots.

## Important implementation semantics

- Loyalty: 1 point per full ৳100 of eligible delivered merchandise value; shipping excluded. Tier thresholds: Bronze ৳0, Silver ৳5,000, Gold ৳15,000, Platinum ৳30,000. Redemption and return/refund clawbacks are not connected.
- Admin retention segments: inactivity windows are based on `LoyaltyAccount.updatedAt`; do not describe as last login or last purchase without changing the query semantics.
- Expiry scheduler: PR #53 adds PostgreSQL transaction-scoped advisory locking and processes bounded batches to avoid every API replica running the same sweep.
- Social media: worker only processes quarantine objects. Successful processing does not constitute human moderation approval. 18+ is disabled pending real age assurance.
- Docker Compose is local development only and uses `prisma db push`; production must use reviewed migrations.

## Current PRs and CI evidence

- PR #53, `feat(platform): harden runtime for horizontal scaling`, merged. Merge commit: `bf824351cfa64232303cf607d614e022d92848cf`. CI run `46252291265` completed successfully (Prisma migration replay/schema checks, API tests/build, storefront, Compose and container/worker checks).
- PR #54, `feat(platform): add durable transactional outbox foundation`, open at snapshot. Latest observed branch head `73e3649fc73f81277f78d7ac087832be13759576`; latest-head CI status must be checked live. It is not merged.
- PR #49 membership, #50 Admin membership segments, #51 Admin membership dashboard and #53 runtime foundation are merged. Re-check live PR/main before relying on this historical snapshot.

## Recommended next sequence

1. Refresh PR #54 base against current main, inspect the diff, run latest-head CI and merge only if green/mergeable. Do not treat an enqueue-only outbox as a functioning queue.
2. Build the outbox dispatcher: atomic `FOR UPDATE SKIP LOCKED` claiming, leases, crash recovery, bounded retries/backoff, dead-letter inspection/replay and idempotent handlers.
3. Migrate one low-risk event producer at a time with integration tests proving domain write + outbox row commit atomically.
4. Add authorization/ownership/concurrency integration tests for order, return, loyalty and Admin operations.
5. Complete media quarantine retention, private origin controls, cleanup and operational moderation workflow.
6. Choose production provider/infrastructure and implement release/migration/backup/observability procedures before launch.

## Update protocol

Every feature PR updates this ledger, `known_issues.md` and the relevant feature docs. Record PR, commit, exact-head CI evidence, migration state and provider/deployment actions separately. Never mark production-ready from CI alone.
