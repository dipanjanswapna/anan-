# ANAN — Canonical product and technical specification

Read with `agents.md`, `feature_status.md` and `known_issues.md` before coding. For the physical repository map see [docs/architecture/repository-map.md](docs/architecture/repository-map.md).

## Product

ANAN is a Bangladesh-focused, mobile-first, bilingual (Bangla/English) multi-vendor marketplace. BDT is the initial currency. Customers purchase from multiple sellers in one checkout; sellers apply for approval and manage products/orders; Admin manages trust, moderation, disputes and operations.

## Confirmed product decisions

- Bangladesh market; 64 districts are intended delivery coverage subject to seller serviceability/Admin controls.
- Seller application is open, but Admin approval is mandatory before selling. Application does not create an approved seller account.
- Seller verification is intended to include phone OTP, email and NID; manual NID review initially. Do not claim NID collection is implemented unless source proves it.
- Customer checkout requires an account; no guest checkout.
- COD is the first implemented payment path. bKash, Nagad and SSLCommerz are planned, not verified integrations.
- Parent order + seller-specific child orders; seller acceptance deadline is 24 hours. Expiry/cancellation foundations and Admin alerts exist.
- Seller-managed fulfilment and multiple courier integrations are goals. Tracking is seller/Admin-entered; no live carrier webhook is verified.
- Return request, seller review and Admin review foundations exist. Refund evidence is manual/external; platform money transfer is not implemented.
- Seller earnings should be withdrawable only after Delivered + return window ended + Admin approval. Automated payouts are not implemented.
- Product publishing requires Admin approval; public catalog exposes only approved products from approved sellers and active categories.
- Commission-only seller revenue model; no subscription. Seller-specific commission and delivery fee rules are planned.
- Coupons are planned. Membership/loyalty points foundation exists; current implementation awards 1 point per full ৳100 eligible delivered merchandise subtotal, excluding shipping. Redemption, expiry and refund/return clawback are not implemented.
- Social Studio: one image OR one video per post; no carousel, paid sponsored placement, DMs or live commerce. Organic-only. 18+ remains disabled until genuine age assurance exists. Moderation/reporting are prerequisites.
- Admin/Staff password + authenticator 2FA is a target, not verified complete.
- Legal docs, versioned acceptance, privacy export/deletion and marketing opt-out are planned.
- Support SLA targets (Normal 24h, Medium 12h, High 4h, Urgent 1h) are goals, not staffed guarantees.
- Launch path: private test → beta → public with QA, recovery, rollback and Admin sign-off.

## Technology baseline

- pnpm 10 monorepo; Node.js >=22; pnpm >=10.
- Web: Next.js 15 App Router, React 19, TypeScript, Tailwind.
- API: NestJS 10, TypeScript, class-validator/class-transformer and Joi config.
- PostgreSQL 16 + Prisma 6.
- Isolated Python/FastAPI media worker with ClamAV, Pillow, FFmpeg/ffprobe and AWS S3 SDK.
- Docker Compose for local PostgreSQL/API/Web and optional media worker.
- S3 presigned upload and worker processing code exist; production bucket/CDN/credentials are not verified.
- AWS ECS Fargate, RDS PostgreSQL, S3 + CloudFront, SQS and Terraform are target architecture only; no production deployment is verified.
- Redis is optional; add only with a measured need and an operationally configured shared instance.

## Current repository map

```text
apps/web/                         Next.js storefront + customer/seller/Admin routes
  src/app/                        App Router pages and same-origin API proxies
  src/components/                 UI components
  src/lib/                        API/auth/cart/shared helpers
apps/api/                         NestJS modular monolith
  prisma/schema.prisma            database schema
  prisma/migrations/              append-only SQL migrations
  src/database/                   Prisma module/service and DB helpers
  src/modules/auth/               OTP and sessions
  src/modules/catalog/            public catalog
  src/modules/customers/          profile, commerce, loyalty
  src/modules/health/              liveness/readiness
  src/modules/sellers/             seller + Admin operations (mixed boundary)
  src/modules/social-studio/       creator/social features
services/social-media-worker/     isolated media safety worker
docs/                             architecture, features, runbooks, AI context
.github/workflows/                CI
Dockerfile.dev                    development image
docker-compose.yml                local-only stack
```

The workspace declaration includes `apps/*` and `packages/*`; packages are reserved for genuine shared contracts/UI and should not be assumed populated. See repository map for details.

## Non-negotiable invariants

1. PostgreSQL is transactional source of truth.
2. Validate external input; authenticate/authorize protected operations; enforce ownership server-side.
3. Public catalog exposes only approved/active products and approved media.
4. Money is integer paisa/BigInt or approved precise decimal, never floating point.
5. Stock/order/payment/commission/loyalty/payout transitions need transactions, concurrency strategy and idempotency.
6. Never trust client price, stock, role, seller identity, refund or payment status.
7. Payment success requires verified provider callback/reconciliation, never browser redirect alone.
8. Persist only hashes of bearer session tokens; never expose raw session tokens to browser JS.
9. Never commit credentials, secrets, identity documents or production/customer data.
10. Prisma migrations are append-only and reviewed.
11. External providers live behind replaceable feature-owned adapters.
12. Multi-replica work requires database lease/lock or durable distributed queue semantics; in-process mutex is not distributed.
13. Production requires observability, backup/restore and rollback planning.
14. A processed Social Studio asset is not automatically moderator-approved or safe for publication.

## Definition of done

Track implementation, automated tests, CI, migration, provider setup, deployment, security review and UAT separately. Compilation is not feature completion. Launch requires unit/integration/E2E, security, performance, accessibility, browser compatibility, backup/restore, rollback and smoke checks.
