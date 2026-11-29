# ANAN Web — `@anan/web`

Next.js 15 App Router customer storefront plus customer account, seller portal, Admin operations and same-origin API proxies.

## Source map

- `src/app/`: route/page composition, layouts, loading/error states, metadata and route handlers.
- Public routes: home, products, product detail, categories, deals, stores, help and seller application.
- Customer routes: login/signup, account, membership, cart, checkout, orders and wishlist.
- Seller routes: login, dashboard, product list/editor and product image management.
- Admin routes: login, operations index, seller applications, products/media, orders, returns, notifications, membership and Social Studio moderation.
- `src/app/api/`: server-side same-origin proxies for API auth/account/seller/Admin/social paths.
- `src/components/`: reusable UI and feature components.
- `src/lib/`: server API clients, auth/session helpers, cart/product actions and shared utilities.
- `public/`: static assets.

See [the repository map](../../docs/architecture/repository-map.md) and [UI/UX foundation](../../docs/web/ui-ux-foundation.md).

## Development

From repository root:

```powershell
pnpm install
pnpm dev:web
```

Or run the complete local stack with `docker compose up --build -d`.

Storefront: http://localhost:3000

## Validation

```powershell
pnpm --filter @anan/web typecheck
pnpm --filter @anan/web build
```

Keep Server Components as the default. Client components are for interaction. Pages and route handlers must call API boundaries; never import Prisma or NestJS internals into web code. Keep auth/session secrets server-side and use HttpOnly cookie patterns.
