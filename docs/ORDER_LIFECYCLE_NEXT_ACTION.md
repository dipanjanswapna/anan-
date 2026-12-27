# ANAN — Order Lifecycle Next Action

Date: 2026-12-27  
Branch: `freebuff/418b6db79c0a9ee1b4324115`  
Base/reference main SHA: `32227652dcf127c338d7424896bb4df923e622ef`

## 1. Current completion

- Tracked tasks: 18
- Verified tasks: 18
- Completion: 18 / 18 = 100%
- Remaining: none

## 2. Verified task IDs

OL-01, OL-02, OL-03, OL-04, OL-05, OL-06, OL-07, OL-08, OL-09, OL-10, OL-11, OL-12, OL-13, OL-14, OL-15, OL-16, OL-17, OL-18.

## 3. Incomplete task IDs

None.

## 4. Work completed during this run

OL-15/16/17 (earlier run in this branch):

- Replayed all 132 Prisma migrations on a disposable local PostgreSQL 17.12 database.
- Added `apps/api/src/modules/finance/order-lifecycle-db.spec.ts` — real PostgreSQL integration tests for OL-15, OL-16 and OL-17. It runs only when `DATABASE_URL` points at localhost/127.0.0.1.
- Verified OL-15 partial refund reconciliation, OL-16 COD collection/remittance/settlement, and OL-17 seller ledger immutability.

OL-18 browser suite (this run):

- Extended `apps/api/scripts/e2e-seed-order-lifecycle.mjs` with:
  - a multi-seller order (seller A + seller B, one line of quantity 2 each);
  - one delivered paid return order per Playwright project (desktop and mobile);
  - one in-transit RedX shipment per project, plus a saved RedX webhook secret in `CourierSetting` (random test value, never a real credential).
- Extended `apps/web/e2e/order-lifecycle.spec.ts` to 10 scenarios:
  1. Customer sees their own order and cannot open another customer's order.
  2. Customer cannot cancel a paid order from the order list.
  3. Seller sees their own order and cannot open another seller's invoice.
  4. Admin sees the order in order management and opens its invoice.
  5. Customer is refused on the admin orders page.
  6. COD delivery shows collected cash but does not settle it.
  7. Customer sees both stores in one multi-seller order; a partial quantity cancel (real API call from the browser context) keeps the rest visible.
  8. Seller sees only their own seller order inside the multi-seller order.
  9. Duplicate signed RedX webhook is a no-op; the first delivery moves the shipment to DELIVERED.
  10. Item-level partial return (1 of 2 units) reaches the customer page, seller approval, and admin review.
- Kept the seed step in `.github/workflows/e2e.yml` before the API build.

## 5. Changed files

- `apps/api/src/modules/finance/order-lifecycle-db.spec.ts` (new)
- `apps/api/scripts/e2e-seed-order-lifecycle.mjs` (new)
- `apps/web/e2e/order-lifecycle.spec.ts` (new)
- `.github/workflows/e2e.yml`
- `.gitignore`
- `docs/ORDER_LIFECYCLE_COMPLETION_TRACKER.md`
- `docs/ORDER_LIFECYCLE_NEXT_ACTION.md`
- `docs/FAILURE_RECOVERY_STATUS.md`
- `feature_status.md`
- `known_issues.md`

## 6. Commands executed

```bash
# Disposable local PostgreSQL 17.12 on 127.0.0.1:55432 (embedded-postgres in .pgtest)
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:55432/anan_test?schema=public"
export DIRECT_URL="postgresql://postgres:postgres@127.0.0.1:55432/anan_test?schema=public"

pnpm --filter @anan/api exec prisma migrate deploy
pnpm --filter @anan/api prisma:generate
node apps/api/scripts/e2e-seed-order-lifecycle.mjs

PORT=4000 NODE_ENV=development API_GENERAL_IP_LIMIT=100000 API_AUTH_IP_LIMIT=100000 \
  node apps/api/dist/main.js

PORT=3001 NODE_ENV=production ANAN_API_URL=http://127.0.0.1:4000/api/v1 \
  pnpm --filter @anan/web exec next start -p 3001

E2E_BASE_URL=http://127.0.0.1:3001 E2E_API_URL=http://127.0.0.1:4000/api/v1 \
  pnpm --filter @anan/web exec playwright test --reporter=list

pnpm --filter @anan/web exec tsc --noEmit
git diff --check
```

Environment note: this VM has no root and lacks Chromium system libraries. I extracted the needed Ubuntu 24.04 `.deb` files into a throwaway `.pgtest/sysroot` and set `LD_LIBRARY_PATH` for the local run. CI uses `playwright install --with-deps chromium`, so the repository needs no workaround.

## 7. Actual test results

- `prisma migrate deploy` on disposable local PostgreSQL 17.12: all 132 migrations applied.
- `order-lifecycle-db.spec.ts`: 6/6 tests passed against real PostgreSQL (earlier run).
- API finance + delivery Jest: 32 suites / 221 tests passed (earlier run).
- API `tsc --noEmit`: 0 errors; API `nest build`: 0 errors (earlier run).
- Web production build: exit 0 (earlier run; no web source changed in this run).
- Playwright `order-lifecycle.spec.ts`: **20/20 passed (10 scenarios × desktop + mobile) in 36.8s** against the web production build, real API and local PostgreSQL.
- Web `tsc --noEmit`: 0 errors.
- `git diff --check`: 0.

## 8. Database verification results

Real PostgreSQL verified for OL-15, OL-16 and OL-17 on a disposable local database. Constraints and indexes from all migrations exist. Concurrency was exercised with concurrent delivery, concurrent partial refunds, and concurrent COD settlement.

Important environment note (KI-115): the first `prisma migrate deploy` run used the environment's `DIRECT_URL` (Supabase `hzexprsxswnzigbdskov`) because `schema.prisma` sets `directUrl = env("DIRECT_URL")`. That connection reported applying the last five additive migrations. The local rerun explicitly set both `DATABASE_URL` and `DIRECT_URL` to localhost. A human must confirm the remote database state before any production deploy.

## 9. Browser E2E results

20/20 passed on 2026-12-27 (desktop + mobile) with the real stack:

- Customer own order; another customer's order returns "Order not found".
- Paid order cancel is refused with "This order is already paid online…".
- Seller own order; another seller's invoice returns "Seller order not found".
- Admin sees the order card and opens the invoice.
- Customer session on `/admin/orders` gets "This action needs an admin session."
- COD settlement shows the seeded parcel as Collected with "Mark remitted" and no "Settle seller" button.
- Multi-seller order shows two seller sections with both product names; a partial cancel of 1 of 2 units returns `partial: true` and both products stay on the page.
- Seller A's list shows the multi-seller order's seller A section and not seller B's.
- RedX webhook: first call matches and delivers the shipment; the identical second call returns `duplicate: true`; the customer page shows Delivered.
- Partial return of 1 of 2 units: customer page shows "Return request · Requested"; seller approves; admin review shows Approved with "Confirm item received".

Sessions are real `CustomerSession` rows and every API call uses the real auth guard. The seed creates no passwords and no real credentials.

## 10. Known defects

None found in OL-01…OL-18 within the verified scope.

Scope note: the admin screen records a refund only after step-up authentication. That action is not in the browser suite; it stays covered by the OL-10/OL-11 service tests.

## 11. External blockers

- None for OL-18 or the other tracked tasks.
- No live payment, refund, or courier remittance provider was used.
- KI-115: remote database state needs human confirmation before production deploy.

## 12. Exact next task

Keep the browser suite green in CI, and confirm the remote migration state from KI-115 before any production deploy.

## 13. Exact next implementation steps

1. Open the PR from this branch and let `.github/workflows/e2e.yml` run the seed and both Playwright projects.
2. If CI fails, fix only the failing flow and re-run that suite.
3. Confirm the `hzexprsxswnzigbdskov` database role (staging or production) and its `_prisma_migrations` table.
4. Keep `DATABASE_URL` and `DIRECT_URL` both set to the intended database for any future migration run.

## 14. Required environment or credentials (no secret values)

- `DATABASE_URL` and `DIRECT_URL` for a local disposable PostgreSQL.
- `NODE_ENV=development` for the API (avoids the production-only `OTP_HASH_SECRET` requirement).
- `E2E_BASE_URL=http://127.0.0.1:3001`
- `E2E_API_URL=http://127.0.0.1:4000/api/v1`
- Optional `E2E_FIXTURES_FILE` to override the fixture JSON path.
- Playwright Chromium installed for the platform (`playwright install --with-deps chromium` in CI).
- No real payment, courier, or production credentials.
