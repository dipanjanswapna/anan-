# Storefront and Social end-to-end tests

Playwright suites that drive the real Next.js storefront against the real NestJS API and PostgreSQL. They assert data that comes from the database — category names, artwork URLs, product prices, stock badges, filter counts and the cart — not hardcoded copy.

| File | Covers |
|---|---|
| `catalog.spec.ts` | home rails, category tiles, listing (search, sort, category / price / stock / sale filters, pagination, mobile filter sheet), deals, product detail, variant choice, demo login and add-to-cart |
| `api.spec.ts` | the catalogue contract the storefront renders from: approved-only products, absolute image URLs, server-side filters and sorting, English + Bangla search, pagination stability, product detail with variants |
| `social.spec.ts` | Social Studio: seeded feed/explore/reels/creator/search content, the appearance menu (light, dark, system) painting real dark surfaces and persisting, comment sheet scroll lock, tablet icon navigation, phone tab bar, and removing dark hints when leaving Social |

Projects: `storefront-desktop` (Desktop Chrome) and `storefront-mobile` (Pixel 7). The mobile-only filter sheet test is skipped on desktop, the Social tablet/phone-shell describes set their own viewports, and the storefront-link test is skipped on phones.

## Run locally

```bash
# 1. Database, API and storefront data
pnpm --filter @anan/api prisma:generate
pnpm --filter @anan/api exec prisma migrate deploy
pnpm --filter @anan/api prisma:seed          # 9 categories, 4 stores, 33 products, 5 creators, 12 posts, 5 stories

# 2. Servers (separate terminals)
pnpm --filter @anan/api start                # http://127.0.0.1:4000
pnpm --filter @anan/web dev -- --port 3001   # http://127.0.0.1:3001

# CI runs the suite against the production build instead:
#   pnpm --filter @anan/web build && pnpm --filter @anan/web exec next start -p 3001

# 3. Browser + suite
pnpm --filter @anan/web exec playwright install --with-deps chromium
pnpm --filter @anan/web test:e2e
```

Environment overrides: `E2E_BASE_URL` (default `http://127.0.0.1:3001`), `E2E_API_URL` (default `http://127.0.0.1:4000/api/v1`). Each browser context starts with the cookie-consent decision already stored so the bottom consent banner does not cover mobile action bars or the Social rail; clear `anan_cookie_consent` from localStorage in a test that exercises the banner itself.

The API needs `ANAN_DEMO_LOGIN=true` for the demo-sign-in test, and `DATABASE_URL` pointing at the seeded database.

## Debugging

```bash
pnpm --filter @anan/web exec playwright test --project=storefront-desktop --ui
pnpm --filter @anan/web exec playwright show-report
```

Failures keep a trace and a screenshot under `test-results/`. Both directories are git-ignored.

Minimal containers (no root, no Chromium system libraries) need extra setup before the browser launches: Chromium's shared libraries plus a fontconfig file, exported as `LD_LIBRARY_PATH` and `FONTCONFIG_FILE`. The CI workflow installs both through `playwright install --with-deps`.
