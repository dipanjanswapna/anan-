# Priority audit — 12 areas

Date: 2026-12-14. Branch: `fix/order-cancel-payment-callback`.

This is a code audit of the 12 areas the owner named first. "Audited" means the
code and its tests were read and checked. It does not mean the area was run
against a real database, a real provider or production. Each row says what is
still unverified.

| # | Area | Status | Evidence |
|---|---|---|---|
| 1 | `apps/api/prisma/schema.prisma` | Audited | Every money column is `BigInt` (`…Paisa BigInt`, 0 `Float`/`Decimal`). Check constraints exist for non-negative price, stock, cart quantity and order amounts. |
| 2 | `apps/api/prisma/migrations/` | Audited, 1 open finding | 97 migrations. Two share the timestamp `20261210120000` (`courier_delivery`, `hybrid_delivery_free_rules`); Prisma applies them in name order, so it is deterministic but ambiguous. `hybrid_delivery_free_rules` says in its own header that it was applied with `prisma db push` on dev. See KI-074. |
| 3 | `.github/workflows/ci.yml` | Audited, no change | Replays every migration on an empty database, checks drift with a shadow database, checks 10 validated constraints and 4 indexes, runs Jest, typecheck, API build, storefront typecheck/lint/test/build, Docker builds, Python service tests. |
| 4 | `.github/workflows/e2e.yml` | Audited, no change | Migrates, seeds with `prisma:seed` (the script exists), builds the API and the storefront, runs Playwright against the production build. |
| 5 | `apps/api/prisma/seed.ts` | **Fixed this pass** | `seed-digital.ts` called `main()` at import time, so `seed-all.ts` started a second seed pass in parallel with the orchestrated one — a race on unique rows and on foreign keys on a fresh database. It now runs only behind `require.main === module`, like the other seeds. New `apps/api/src/database/seed-entry-guard.spec.ts` (6 tests) keeps every seed module honest. |
| 6 | `apps/api/src/modules/payments/` | Audited | SSLCommerz confirms with a server-side `validate(val_id)` call, never the browser payload. bKash merchant and MFS verify server-side. PAID claims are conditional (`claimOrderPaymentPaid`, KI-063). |
| 7 | `apps/api/src/modules/finance/` | Audited | One seller-scoped advisory lock orders payout, refund and settle (KI-067); PAID requires payout coverage; COD parcels already held in a payout are refused (KI-068). |
| 8 | `apps/api/src/modules/auth/` | Audited | MFA fails closed when no crypto secret is set; OTP request is decided in one transaction behind a phone lock (KI-070); a revoked session cannot finish a parallel checkout (KI-071). |
| 9 | `apps/api/src/modules/outbox/` | Audited | Claim writes a lease, an expired lease returns to PENDING, `markProcessed`/retry/dead-letter are conditional on `lockedBy`, and shutdown waits for the in-flight dispatch (KI-072). |
| 10 | `apps/api/src/modules/digital/` | Audited | Every item is claimed with one atomic update and a claim token; `recoverExpiredClaims` and the stalled-queue sweep settle a paid order after a crash. |
| 11 | `apps/api/src/modules/delivery/` | Audited | A replayed courier webhook is retried instead of dropped, and a late DELIVERED cannot pay a RETURNED parcel (KI-069). |
| 12 | `apps/api/src/modules/social-studio/` | Audited | Uploads are quarantined and previewed with short signed URLs; the open local media route now refuses private keys (KI-061). |

## Follow-up 2026-12-15 — rate-limit database load (KI-075)

Finding: the global API middleware called PostgreSQL on every request, and
`AuthRateLimitService.consume()` ran a SELECT before the upsert (two queries per
auth request).

Fix:

- Global API middleware (`api.general.ip`, `api.auth.ip`) counts in process
  memory with a bounded fixed-window map (`apps/api/src/modules/auth/api-rate-limit.ts`).
  No database query per ordinary request. It is a per-replica flood shield.
- Auth action limits keep the shared PostgreSQL counters. `consume()` is now one
  statement with a `CASE` cap, so blocked retries still do not inflate the count.
- `scripts/load/api-rate-limit-load.mjs` measures requests/second, latency and
  status counts against a running API (Node built-ins only).

Proof: `auth-rate-limit.spec.ts` 6 tests, `api-rate-limit.spec.ts` 6 tests;
re-adding the pre-check SELECT fails 5 tests. Full Jest 77 suites / 624 tests
PASS, `tsc --noEmit` 0, `nest build` 0. Local in-process micro-benchmark:
1,000,000 middleware calls in 418 ms (about 2.39 million calls/s). Load script
smoke-tested on a local stub (40×200, 20×429). Not verified: the PostgreSQL
integration test on a real database this pass, a real API + database load test
(KI-002), Staging, Production.

## Follow-up 2026-12-15 — web route/link audit and Admin product edit

- Automated scan of every `/api/...` fetch and internal page link in `apps/web/src` (route files, catch-all proxies and page routes): one broken page link found. `preorder-reserve.tsx` linked to `/account/addresses`, which is not a page; it now links to `/account?section=addresses`, and `AccountPortal` reads the `?section=` query and opens that section on load.
- Feature gap (KI-015 follow-up): Admin had no editor for an existing listing. Added `GET`/`PATCH /api/admin/products/:id` (`AdminProductsController` → `AdminProductsService` → `SellerProductsService.getOnBehalfOf` / `updateOnBehalfOf`) and `/admin/products/[productId]` (`AdminProductEditor`: shared ProductBuilder + picture uploader through `/api/admin/products/:id/images/direct/stream`). Admin edits reuse the seller validation and variant rules but leave the status unchanged (only `review` changes status) and write `ProductChangeLog` (role ADMIN) + `AdminAuditLog` `PRODUCT_UPDATED`.
- Proof: `apps/api/src/modules/sellers/admin-product-update.spec.ts` 2 tests (Admin edit keeps a live listing APPROVED and writes audit rows; seller content edit still pauses a live listing); full API Jest 82 suites / 648 tests pass; API `tsc --noEmit` 0; `nest build` 0; web `tsc` 0; web ESLint 0 on changed files; web vitest 28/28; `next build` exit 0 with `/admin/products/[productId]` and `/api/admin/products/[id]`. Browser check (Playwright Chromium + `next start` + stub API): the editor rendered, uploaded a JPEG picture, and saved a name change through the real ProductBuilder and proxy route (200). Not verified: the real NestJS API with PostgreSQL, live UAT.

## Follow-up 2026-12-15 — product picture default and remove controls

- Gap found: a product had no way to change its default picture or remove a picture after upload, and catalogue card queries picked the first picture by `sortOrder` only (not `isPrimary`).
- Added `PATCH`/`DELETE /api/v1/sellers/me/products/:productId/images/:imageId` and `PATCH`/`DELETE /api/v1/admin/products/:productId/images/:imageId` plus web proxies; added `Set default` and remove buttons in the seller media uploader (`MediaStudio`) and `AdminProductEditor`. A live or submitted listing keeps at least one picture; removing the default promotes the next picture. Catalogue queries now order by `isPrimary` first, then `sortOrder`.
- Proof: `product-image-manage.spec.ts` 4 tests; full API Jest 83 suites / 652 tests; API `tsc` 0; `nest build` 0; web `tsc` 0; ESLint 0; vitest 28/28; `next build` 0. Browser check with stub API: Admin editor `Set default` (`PATCH /api/admin/products/p1/images/img-2`, 200) and remove default (`DELETE /api/admin/products/p1/images/img-1`, 200, remaining picture promoted, "Picture removed." shown); Seller Centre editor at `/seller/products/p1`: `Set default` (`PATCH /api/seller/products/p1/images/img-2`, 200, DEFAULT badge moved) and remove default (`DELETE /api/seller/products/p1/images/img-2`, 200, remaining picture kept as default, success message shown). Not verified: real API + PostgreSQL, S3 mode, media sweep after delete.

## Progress

- Audited: 12 of 12.
- Fixed in this pass: 1 (fresh database seed race).
- Fixed in follow-up: 1 (rate-limit database load, KI-075).
- Fixed in follow-up 2026-12-15: broken `/account/addresses` link + Admin product editor (KI-015).
- Open findings: 1 (duplicate migration timestamp, KI-074).

## Not verified in this pass

- No PostgreSQL server was available in this environment, so nothing was
  replayed: no `prisma migrate deploy`, no `migrate diff`, no seed run, no
  constraint check. CI runs all of those.
- No provider was called: no SSLCommerz, bKash, courier or Meta request.
- No browser flow was opened.
- Staging and Production were not touched.

## Next

1. Replay migrations and the seed on a real PostgreSQL 16 database
   (`pnpm --filter @anan/api exec prisma migrate deploy` then
   `prisma db seed`) and confirm the seed finishes once, not twice.
2. Decide the duplicate migration timestamp with the owner: leave it (it is
   deterministic) or add a note in `docs/database/migration-workflow.md`.
3. Confirm on the dev database that `hybrid_delivery_free_rules` is recorded in
   `_prisma_migrations`; if it is not, apply it through `migrate deploy`.
