# Repository structure and code ownership

This is the current physical map of the repository. It describes code that exists today, not an aspirational folder layout. Re-check the tree before editing because routes and modules evolve.

## Top-level

```text
.
├── apps/
│   ├── web/                    # Next.js storefront + customer/seller/Admin surfaces
│   └── api/                    # NestJS modular monolith
├── services/
│   └── social-media-worker/    # isolated FastAPI media processor
├── docs/                       # architecture, feature specs, runbooks, AI handoff
├── .github/workflows/          # repository CI
├── Dockerfile.dev              # Node/pnpm development image
├── docker-compose.yml          # local stack only
├── pnpm-workspace.yaml
├── package.json
├── agents.md
├── project_spec.md
├── feature_status.md
└── known_issues.md
```

## Web: `apps/web/src`

- `app/`: App Router pages, layouts, route handlers, metadata and SEO endpoints.
  - Public: home, products, categories, deals, stores, help, sell.
  - Customer: login/signup, account, membership, cart, checkout, orders, wishlist.
  - Seller: login, dashboard, products, product editor and product images.
  - Admin: login, operations index, seller applications, products, product images, orders, returns, notifications, membership insights and Social Studio moderation.
  - `app/api/`: same-origin server route proxies for auth, account, seller, Admin, social and seller applications. These are web-to-API boundaries; they do not own business rules.
- `components/`: reusable page and interaction components.
- `lib/`: server/API clients, auth/session helpers, product/cart actions and shared UI utilities.
- `public/`: static assets.

Rule: pages compose UI and call typed server/API helpers. Do not access Prisma from the web app or move authorization exclusively into client components.

## API: `apps/api/src`

- `main.ts`: Nest bootstrap, global prefix/pipes/security/CORS.
- `app.module.ts`: root module composition and environment validation.
- `database/`: global Prisma module/service and database-level helpers/tests.
- `modules/auth/`: OTP challenges, delivery adapter boundary, customer/Admin eligibility and sessions.
- `modules/catalog/`: public approved catalogue, categories, products and stores.
- `modules/customers/`: profile, addresses, cart/wishlist/checkout/order customer workflows, membership/loyalty.
- `modules/health/`: process liveness and database readiness.
- `modules/sellers/`: seller applications and orders/expiry scheduler, seller products, product images, Admin seller/product/order/return/notification/membership operations. This is a known mixed ownership boundary; do not expand it casually.
- `modules/social-studio/`: creator profiles, posts, feeds, engagement, reporting, blocks and moderation.
- `modules/outbox/`: transactional-outbox dispatcher, handler registry, registered handlers and Admin inspect/replay API.
- Feature folders generally contain controller/service/module/DTO files; the code is not yet fully split into clean-architecture subfolders.

## API persistence: `apps/api/prisma`

- `schema.prisma`: canonical Prisma model/enums and relations.
- `migrations/<timestamp>_<name>/migration.sql`: append-only SQL history.
- `seed.ts`: repeatable local category seed.
- `migration_lock.toml`: Prisma migration provider metadata.

Never edit an applied migration. A schema change and its reviewed migration belong in the same feature PR. Coordinate changes to `schema.prisma`, module registration and other shared hot spots.

## Media worker: `services/social-media-worker`

- `app.py`: FastAPI processing and health endpoints.
- `Dockerfile`, `entrypoint.sh`, `requirements.txt`: isolated runtime and tools.
- `tests/test_worker.py`: worker tests.
- Processes only quarantine input, runs ClamAV, normalizes images with Pillow, validates/transcodes video with FFmpeg/ffprobe, and writes processed output to private approved storage when configured. This does not replace human moderation.

## Cross-cutting configuration

- Root `package.json`: workspace scripts and Node/pnpm engine requirements.
- `pnpm-workspace.yaml`: workspace globs `apps/*` and `packages/*`.
- `.github/workflows/ci.yml`: CI schema validation, Prisma generation, migration replay/integrity checks, API tests/build, web typecheck/build, Compose validation and container/worker checks.
- `docker-compose.yml`: local PostgreSQL, API, web, and optional `media` profile worker. It is not production infrastructure.

## Ownership and safe change boundaries

| Concern | Primary owner | Shared files to coordinate |
|---|---|---|
| Auth and sessions | `apps/api/src/modules/auth` | `app.module.ts`, auth web proxy, session helpers |
| Catalog | `modules/catalog`, public product routes | Prisma schema, catalogue API client |
| Customer/account/loyalty | `modules/customers`, account routes | Prisma schema, customer proxy |
| Seller onboarding/orders/products | `modules/sellers` | `sellers.module.ts`, Prisma schema |
| Admin operations | `modules/sellers/admin-*` today | `sellers.module.ts`, Admin proxies |
| Social Studio | `modules/social-studio`, `app/social`, `app/api/social` | Prisma schema, auth helpers, root layout |
| Media safety | `services/social-media-worker` and Social Studio storage adapter | Docker Compose, API config, S3 policy |
| Platform/health | `modules/health`, `database`, root config | `app.module.ts`, CI, Prisma schema |
| Durable events | `modules/outbox`, `database/outbox.service.ts` | `app.module.ts`, `outbox.module.ts`, Prisma schema, every producer's transaction |

The physical `sellers` and `customers` folders contain multiple logical domains. Treat this as existing technical debt, not a reason for a big-bang rewrite. Feature agents should declare owned paths, schema impact, acceptance criteria and out-of-scope work before coding. See [agents.md](../../agents.md).
