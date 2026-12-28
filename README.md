# ANAN

ANAN is a Bangladesh-focused, mobile-first, bilingual (Bangla/English) multi-vendor marketplace. BDT is the launch currency.

## Repository orientation

Start with [the documentation index](docs/README.md). AI coding agents must follow [agents.md](agents.md), then read [project_spec.md](project_spec.md), [feature_status.md](feature_status.md), and [known_issues.md](known_issues.md), in that order.

Git workflow: work on a short-lived branch, open a pull request into `develop`, and let CI pass before merging. `main` is release-ready and tagged. Start with [CONTRIBUTING.md](CONTRIBUTING.md), then [version control](docs/development/version-control.md), [branching strategy](docs/development/branching-strategy.md) and [release process](docs/development/release-process.md).

| Path | Responsibility |
|---|---|
| `apps/web` | Next.js 15 storefront, customer account, seller/Admin UI and same-origin API proxies |
| `apps/api` | NestJS 11 modular-monolith REST API |
| `apps/api/prisma` | PostgreSQL schema, append-only migrations and CMS/promotions seed scripts |
| `services/social-media-worker` | Isolated FastAPI image/video safety-processing worker |
| `docs` | Architecture, feature contracts, operations and AI handoff |
| `.github/workflows` | CI validation |
| `.github/` | CI workflows, pull request and issue templates, CODEOWNERS |
| `CONTRIBUTING.md` | Branch, commit, pull request and release rules |
| `docker-compose.yml` | Local-only PostgreSQL/API/web/media-worker topology |
| `Dockerfile.dev` | Shared development image |
| `pnpm-workspace.yaml` | pnpm workspace declaration |

## Technology

- Node.js 22+, pnpm 10+
- Web: Next.js 15 App Router, React 19, TypeScript, Tailwind CSS
- API: NestJS 11, TypeScript, Prisma 6
- Database: PostgreSQL 16
- Media worker: Python/FastAPI, ClamAV, Pillow, FFmpeg/ffprobe, AWS S3 SDK
- Local runtime: Docker Compose

## Start locally

Prerequisites: Docker Desktop with Compose v2, Node.js 22+, pnpm 10+.

```powershell
pnpm install
docker compose up --build -d
docker compose ps
```

- Storefront: http://localhost:3000
- API liveness: http://localhost:4000/api/v1/health/live
- API readiness (includes PostgreSQL): http://localhost:4000/api/v1/health/ready
- PostgreSQL: localhost:5432

Useful commands:

```powershell
pnpm dev:web
pnpm dev:api
pnpm --filter @anan/api test
pnpm --filter @anan/api build
pnpm --filter @anan/web typecheck
pnpm --filter @anan/web build
docker compose logs -f api web postgres
docker compose down
```

There is no demo catalogue seed: the demo stores/products/creators seed and the Playwright suites that used it were removed with the demo-data cleanup, so a fresh local database starts with an empty catalogue. A fresh smoke suite (`apps/web/e2e/smoke.spec.ts`, see `apps/web/e2e/README.md`) covers home, product-detail variant → bag, search redirect, sign-in pages and `/social` hydration; its product-detail test skips on an empty catalogue. `pnpm --filter @anan/api prisma:seed` runs only the remaining idempotent content seeds (`apps/api/prisma/seed-cms.ts` for hero/banner/pages/sections/blog/navigation/announcement and `seed-promotions.ts` for a campaign and promo code).

The Compose API startup uses `prisma db push` and then that CMS/promotions seed for disposable local development only. Production must use reviewed migrations through a single controlled `prisma migrate deploy` release job. Never use `db push` in production.

## Important product and safety rules

- Seller onboarding does not grant selling rights; Admin approval is required.
- Public catalog exposes only approved products from approved sellers.
- COD is the implemented initial payment path; online providers are not yet verified.
- Money is represented in integer paisa/BigInt; never use floating point for financial calculations.
- Never trust client-supplied prices, stock, seller identity, roles or payment/refund status.
- Social Studio posts require moderation; quarantine media must not be published. The media worker's successful processing is not human content approval.
- No paid sponsored placement, DMs or live commerce. 18+ remains disabled until genuine age assurance exists.

## Deployment status

A green CI run proves only the checks that ran. It does not prove production AWS, S3/CloudFront, SMS, payments, courier integrations, production migrations, backups, load testing or deployment are configured. See [known issues](known_issues.md).
