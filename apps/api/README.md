# ANAN API

NestJS 10 modular-monolith REST API. Local development requires Node.js 22+, pnpm 10+ and Docker Compose.

## Source map

- `src/main.ts`: bootstrap, global API prefix and middleware.
- `src/app.module.ts`: environment validation and root module imports.
- `src/database/`: Prisma service/module and DB helpers.
- `src/modules/auth/`: OTP challenge, delivery adapter boundary and session handling.
- `src/modules/catalog/`: public approved catalog, category, product and store endpoints.
- `src/modules/customers/`: profile/address, cart/wishlist/checkout, order and loyalty APIs.
- `src/modules/health/`: liveness and database readiness.
- `src/modules/sellers/`: seller application/order/product operations plus Admin review, products, images, orders, returns, notifications and membership operations. This is a mixed logical boundary.
- `src/modules/social-studio/`: creator, post, feed, engagement, report/block and moderation APIs.
- `prisma/schema.prisma`: database model source; `prisma/migrations/`: append-only migrations.

See [repository map](../../docs/architecture/repository-map.md) for ownership and shared-file cautions.

## Start PostgreSQL

From the repository root:

```powershell
docker compose up -d postgres
docker compose ps
```

Local-only database: `localhost:5432`. Credentials are disposable development values; never reuse them in production.

## Configure and run

```powershell
Copy-Item apps/api/.env.example apps/api/.env
pnpm install
pnpm --filter @anan/api prisma:generate
pnpm dev:api
``

- Liveness: `GET /api/v1/health/live`
- Legacy service health: `GET /api/v1/health`
- Database readiness: `GET /api/v1/health/ready`

## Public catalog

- `GET /api/v1/catalog/categories` — active categories with approved product counts.
- `GET /api/v1/catalog/products` — paginated approved products.
- `GET /api/v1/catalog/products/:slug` — approved product detail.
- `GET /api/v1/catalog/stores/:storeSlug` — approved seller storefront and products.
- Optional product query parameters: `search`, `category`, `page`, `limit` (1–48).
- Search supports English and Bangla product names/descriptions.
- Monetary values are paisa strings to preserve BigInt precision.

Only approved products from approved sellers and active categories are public.

## Seed and database changes

```powershell
pnpm --filter @anan/api prisma:seed
pnpm --filter @anan/api exec prisma migrate dev --name describe_change
``

Seed is repeatable and upserts launch categories. Review generated SQL before committing. Never edit an applied migration.

## Tests and builds

```powershell
pnpm --filter @anan/api test
pnpm --filter @anan/api typecheck
pnpm --filter @anan/api build
``

## Full-stack Docker development

From repository root: `docker compose up --build -d`. Compose waits for PostgreSQL, applies the Prisma schema to the disposable local DB, seeds categories and starts the API.

The automated `prisma db push` is local-development convenience only. Staging/production use reviewed `prisma migrate deploy` in one controlled release job, never from each API replica.
