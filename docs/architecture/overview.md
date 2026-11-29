# ANAN architecture overview

## Current topology

ANAN is a modular monolith with one web application, one API application and an isolated media-processing service:

- `apps/web`: Next.js App Router storefront, customer account, seller/Admin route areas and same-origin server API proxies.
- `apps/api`: NestJS modular-monolith REST API; current modules are auth, catalog, customers, health, sellers and social-studio.
- `apps/api/prisma`: PostgreSQL schema, migrations and seed.
- `services/social-media-worker`: isolated FastAPI worker for untrusted creator image/video processing.
- `docs`: architecture, feature contracts, development runbooks and AI coding handoff.

For physical folders, routes, file ownership and shared hot spots, see [repository-map.md](repository-map.md).

## Technology

- Node.js 22+, pnpm 10 monorepo.
- Web: Next.js 15, React 19, TypeScript, Tailwind.
- API: NestJS 10, TypeScript, Prisma 6.
- Database: PostgreSQL 16.
- Media worker: FastAPI, ClamAV, Pillow, FFmpeg/ffprobe and AWS S3 SDK.
- Local runtime: Docker Compose.

## Data and trust boundaries

- PostgreSQL is the transactional source of truth.
- Web pages call server-side API proxies; they do not access Prisma.
- API validates inputs and enforces authentication, permission, ownership and business state transitions.
- Public catalog returns approved products from approved sellers and active categories only.
- Media worker accepts quarantine inputs and writes normalized output; processing success does not replace Admin/human moderation.
- Money uses integer paisa/BigInt or approved precise decimal, never floating point.

## Current platform behavior

- Customer OTP and database-backed session foundations exist; external SMS delivery must be configured separately.
- COD checkout is the initial payment path. Online provider collection/refunds are not verified.
- Seller order expiry is coordinated across API replicas by a PostgreSQL transaction-scoped advisory lock and bounded batch processing.
- API exposes liveness and database-aware readiness endpoints.
- Membership points/tier foundation and Admin retention insights exist; redemption and refund clawback are not complete.
- A durable outbox is proposed in PR #54 at the time of this document snapshot; do not assume its schema/service is merged or that a dispatcher exists until current main confirms it.

## Deployment status and targets

Docker Compose is local development only. AWS ECS Fargate, RDS PostgreSQL, S3 + CloudFront, SQS and Terraform are target architecture options, not evidence of provisioned production infrastructure. Redis is optional and should be introduced only with a measured need and an operated shared instance.

No production deployment, managed database, CDN, secrets manager, monitoring stack, backup/restore exercise or load test is verified by repository CI.

## Engineering rules

- Validate and authorize every API boundary; enforce ownership in backend.
- Money uses integer minor units/BigInt or precise decimal.
- Order, stock, payment, commission, loyalty and payout changes need transactions, concurrency strategy and idempotency.
- Secrets live in environment/secret managers, never in Git.
- Migrations are append-only and run once per release, not once per API replica.
- Multi-replica work must use shared database locks/leases or a durable queue; in-process locks are not distributed.
- Production changes need observability, backup/restore and rollback plans.
