# Current repository handoff

> Snapshot date: 2026-12-26. Re-check GitHub before acting; this file is a handoff pointer, not a substitute for live source/PR inspection.

## Repository and branch state

- Repository: `dipanjanswapna/anan-`
- `main` HEAD: `bf8f887305eded75690faa9296070169f4d556fa` (PR #106 merged 2026-12-26T20:19:43Z; all checks green on PR head `40760b30da59445db80aa222eb714202d6d3b353`)
- Working branch: `freebuff/418b6db79c0a9ee1b4324115` at `bf8f887`; this handoff refresh is a docs-only follow-up PR.
- Architecture: Next.js 15 web app + NestJS 11 modular-monolith API (Express 5) + PostgreSQL/Prisma + isolated FastAPI workers.
- Read [repository map](../architecture/repository-map.md) for physical structure and ownership.

## Merged on main (PR #104, head `a84c648`)

1. **Migration drift closed** by two append-only migrations:
   - `20270110000000_align_nullable_array_columns` drops `NOT NULL` on six array
     columns that Prisma generates as nullable (`DiscountCampaign.eligibleEmails`,
     `eligiblePhones`, `paymentMethods`, `tags`; `Product.tags`;
     `SellerPickupAddress.pickupDays`).
   - `20270111000000_align_courier_mapping_index_name` renames the
     PostgreSQL-truncated 63-character unique index on `CourierLocationMapping`
     to Prisma's expected `_key` name with a guarded `DO` block.
   - Verified on PostgreSQL 19: replay from empty + `prisma migrate diff --exit-code`
     = 0 ("No difference detected").
2. **Critical dependency security remediation**:
   - Python pins `Pillow==13.0.0`, `python-multipart==0.0.31`, `requests==2.33.0`;
     web `vitest ^4.1.12` + `vite ^6.4.6`; overrides `vite 6.4.6`, `tinypool 2.1.2`,
     `minimatch 11.0.10`, `katex 0.18.2`; NestJS 11.2.15 (`@nestjs/config` 4.0.4,
     CLI 11.0.24, `file-type` 21.3.4); direct `express` 5.2.1 with
     `@Get("media/*splat")`.
   - `pnpm audit --prod`: 1 high, 0 critical (`zod@3.25.76` via
     `@openuidev/react-ui > @ag-ui/core@0.0.53`, which requires `zod ^3.22.4`).
     `pnpm audit` (all): 1 high + 4 moderate (dev-only `glob`/`minimatch` under
     `@nestjs/cli`). Two moderate `Pillow` advisories (`<=13.0.0`) have no patch.
3. **Nest 11 API boot fix**: `PathaoHttp` and `SteadfastHttp` numeric timeout
   constructor parameters now use `@Optional()` so the Nest injector does not
   resolve the emitted `Object` design type as a provider token; regression test
   `apps/api/src/modules/delivery/http-clients-di.spec.ts`.
4. Docs and status updated: `feature_status.md`, `known_issues.md` (KI-079 etc.),
   `docs/security/DEPENDENCY_AUDIT.md`, `docs/security/SECURITY_AUDIT.md`.

## Merged on main (PR #105, head `0dafb58`) — KI-091 R2 media storage slice

- `apps/api/src/modules/sellers/media-url.ts`: new `s3ObjectLocation` builder
  (path-style `/<bucket>/<key>` when `S3_ENDPOINT_URL` is set, virtual-hosted
  AWS otherwise). `publicMediaUrl` prefers `MEDIA_PUBLIC_BASE_URL` and no longer
  falls back to an AWS host when an R2/S3-compatible endpoint is configured.
- `apps/api/src/modules/sellers/product-images.service.ts`: signed upload URL,
  HEAD verification and public URL now use the configured endpoint host and
  path-style bucket path; invalid `S3_ENDPOINT_URL` is refused with 503.
- `apps/api/src/modules/stores/seller-store.service.ts`: `uploadMedia` now
  stores validated logo/banner bytes through `MediaSweepService.putObject`
  (local, Supabase Storage, S3/R2) instead of throwing 503 in non-local mode.
  `StoresModule` already imports `MediaModule`, which exports `MediaSweepService`.
- Regression tests: `apps/api/src/modules/sellers/media-url.spec.ts` (3),
  `apps/api/src/modules/sellers/product-images-r2.spec.ts` (4),
  `apps/api/src/modules/stores/seller-store-media.spec.ts` (2).
- Docs: `known_issues.md` KI-091, `feature_status.md`,
  `docs/cloudflare/implementation-plan.md` Phase 1 progress.

## Merged on main (PR #106, head `40760b3`, merge `bf8f887`) — homepage timeout incident (KI-111)

- Merge verified: PR #106 `merged=true`, `mergedAt=2026-12-26T20:19:43Z`, merge commit `bf8f887305eded75690faa9296070169f4d556fa`; all checks (repository-checks, Playwright, backup drill, empty-database migration, API boot, secrets scan, PR title, Vercel comments) SUCCESS on head `40760b3`.
- Incident: Better Stack monitor `ANAN Web — Homepage` (`https://anan-web.vercel.app/`,
  id `5442378`) reported `Timeout (no headers received)` at 30s from Australia,
  North America and Europe at 2026-12-26 23:02 GMT+6 (17:02 UTC). It was resolved
  by the site owner at 23:06 GMT+6. Vercel runtime logs were not available.
- Root cause: `apps/web/src/app/page.tsx` `getJson` called `fetch` with
  `{ cache: "no-store" }` and no timeout. The KI-110 timeout fix missed the
  homepage and 14 other server-side fetches, so a slow/cold Render API could
  stall `force-dynamic` homepage SSR past Vercel's 30s no-headers limit.
- Fix: new `apps/web/src/lib/server-fetch.ts` (`serverFetch`, default
  `AbortSignal.timeout(8000)`, caller options and signal preserved). Applied to
  the homepage, categories, category detail, deals, products list/detail,
  digital orders/subscriptions, admin and seller product forms, and
  `session.ts`, `auth-features.ts`, `openui-admin.ts`.
- Regression tests: `apps/web/src/lib/server-fetch.test.ts` (3 tests: signal
  passed, slow fetch aborts, caller signal kept).
- Docs: `known_issues.md` KI-111, `feature_status.md`,
  `docs/observability/uptime-monitoring.md` incident log, this handoff.

## Verification evidence

This round (local VM):

- Web `pnpm exec tsc --noEmit` exit 0.
- Vitest `src/lib/server-fetch.test.ts`: 3/3 pass.
- ESLint on the 17 changed web files: exit 0.
- Runtime check (`next dev`, `ANAN_API_URL` pointing at a local API that sleeps
  30s on every GET): homepage returned HTTP 200 after 16.2s steady state and
  rendered `<title>ANAN — Everyday shopping, made delightful</title>`. With the
  old unbounded fetch, the request never finished before the client timeout
  (run 1 hit the 25s curl max-time while compiling; later runs took ~16.2s).
  No pre-fix timing was measured with the same stalled API.
- Previous PR #105 (head `0dafb58`): API `tsc --noEmit` exit 0; `nest build`
  exit 0; focused Jest 3 suites / 9 tests pass; API boot against local
  PostgreSQL 19 with `/api/v1/health/ready` -> 200 and 0 ERROR lines.

Previous (PR #104, head `a84c648`):

- `pnpm install --frozen-lockfile` exit 0; `node scripts/security-scan.mjs` exit 0.
- API Jest 57 suites / 344 tests pass; web `tsc --noEmit` 0, Vitest 37/37;
  Python worker `unittest` 17/17; admin-tools `pytest` 16/16.
- GitHub Actions on `a84c648`: repository-checks, Digital provider API boot check,
  Empty-database migration deploy, Backup and restore drill, Playwright storefront
  and social suites, secret scan, PR title — all SUCCESS.

## Not verified / blocked

- Post-merge Vercel production deploy of `bf8f887`; Better Stack homepage
  monitor recovery on the deployed build; real production slow-API test.
- Vercel runtime logs for the 23:02 GMT+6 incident.
- CI on PR #106 head `40760b3`: all checks SUCCESS (repository-checks, Digital provider API boot check, Empty-database migration deploy, Backup and restore drill, Playwright storefront and social suites, secret scan, PR title, Vercel Preview Comments).
- Previous PR #105 head `0dafb58`: all checks SUCCESS (same workflow set).
- Live R2 smoke (R2 is not enabled in the Cloudflare account; API error `10042`).
- CMS media (`CmsMediaStorageService`), chat attachments (`ChatService`) and
  social-media worker / preview validation still lack R2 endpoint support.
- Signed-in browser upload of a seller logo/banner on R2; mobile view.
- Staging/production deploy of `20270111000000_align_courier_mapping_index_name`.
- Docker images and live deploy of the Python services; signed-in browser proofs
  for KI-096/KI-097/KI-099/KI-109.

## Operational note (important)

During local verification on 2026-12-26 Prisma CLI auto-loaded the workspace
`.env.local`; `prisma migrate deploy` applied `20270110000000_align_nullable_array_columns`
to the configured Supabase database at 2026-12-26T19:11Z. Read-only checks
confirmed the six columns are nullable there and its `CourierLocationMapping`
index still has the old truncated name. `20270111000000_align_courier_mapping_index_name`
has NOT been applied to any shared database; apply it on the next controlled
deploy and record the deploy.

## Next best tasks

1. Watch the Vercel production deploy of `bf8f887` and verify Better Stack
   homepage monitor stays `up`; reopen KI-111 only if it times out again.
2. Consider adding request timeouts to the Next.js API proxy route handlers under
   `apps/web/src/app/api/**/route.ts`; many still forward to the API without a
   timeout and can hang a browser action until the platform limit.
3. Continue KI-091 Phase 1: social-media worker/preview R2 endpoint support,
   CMS media and chat attachment storage, sweep across public/private buckets,
   then live R2 smoke when R2 is enabled.
4. Deploy `20270111000000_align_courier_mapping_index_name` to the configured
   Supabase database with the migration runbook.
5. Upgrade the remaining high `zod` advisory when `@ag-ui/core` supports zod 4;
   revisit dev-only `glob`/`minimatch` under `@nestjs/cli`.
6. Continue KI-099 serviceability input only with a verified provider endpoint;
   never guess one.

## Verification limits

This handoff is based on local repository checks plus read-only checks against
the configured Supabase database and the accidental application of
`20270110000000_align_nullable_array_columns` described above. No Docker, live
deploy, R2 account or provider credential was used. Live behavior beyond the
local API boot check is not established.
