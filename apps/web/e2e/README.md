# Storefront smoke suite

`smoke.spec.ts` is the only Playwright suite. The demo-era suites
(catalogue, accessibility, account, social) were removed with the demo data
cleanup; any doc claiming they still run is stale.

## What it covers

- Home renders (brand title plus a product link, or the honest
  "catalogue is being prepared" empty state on an empty database).
- Product detail: picks a non-default size when offered, clicks **Add to
  Bag**, and asserts the bag request carries the selected `variantId`. The
  request is intercepted and answered `401`, so the test also proves a guest
  is routed to `/login?next=...` instead of failing silently. No test
  account is needed and nothing is written to the API.
- `/search?q=...` redirects to `/products?q=...` (not 404).
- Customer, seller and admin sign-in pages render.
- `/social` renders with no hydration error in the console.
- Signed-in account wallet/payment sections render honest copy with **mocked
  auth**: every `/api/**` request is intercepted and answered from fixtures,
  so no test account is created and nothing is written to the API. This
  proves the signed-in UI only; the real session cookie, same-origin proxy
  and API authorisation still need a disposable local stack with a seeded
  test account (not the live site).

The product-detail test discovers the first product from
`GET $E2E_API_URL/catalog/products`. On an empty catalogue (for example the
fresh CI database) it skips with that stated reason; every other test still
runs. Against an API that has products it runs in full.

## Run it

Against a local production build pointed at the live API (demo catalogue):

```bash
pnpm --filter @anan/web build
ANAN_API_URL=https://anan-api.onrender.com/api/v1 \
  pnpm --filter @anan/web exec next start -p 3001 &
E2E_BASE_URL=http://127.0.0.1:3001 \
E2E_API_URL=https://anan-api.onrender.com/api/v1 \
  pnpm --filter @anan/web test:e2e
```

Against a fully local stack, start the API on `:4000` and the production web
build on `:3001` (the defaults in `playwright.config.ts`), then run
`pnpm --filter @anan/web test:e2e`.

Browser: `pnpm --filter @anan/web exec playwright install chromium` once, or
set `PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome` to use an existing Chromium
binary instead of downloading one.

CI (`.github/workflows/e2e.yml`) builds the API and storefront against a
disposable PostgreSQL, then runs this suite. The CI catalogue is empty, so
the product-detail test skips there; it is only proven against an API with
real catalogue rows.
