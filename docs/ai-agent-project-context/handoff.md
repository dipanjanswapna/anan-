# Current repository handoff

> Snapshot date: 2026-12-26. Re-check GitHub before acting; this file is a handoff pointer, not a substitute for live source/PR inspection.

## Repository and branch state

- Repository: `dipanjanswapna/anan-`
- `main` HEAD: `c79b82d449684ff83ab700a88656dd239544f81c` (PR #109 merged 2026-12-26T21:19:36Z; all checks green on PR head `1e1b0bc9affd9ec67487cbdf1887cea785b776ab`)
- Working branch: `freebuff/418b6db79c0a9ee1b4324115` at `c79b82d`; this handoff refresh is a docs-only follow-up PR.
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

## Merged on main (PR #107, head `0988a48`, merge `f04cd92`) — handoff refresh

- PR #107 is a docs-only update that recorded the PR #106 merge at `bf8f887` in the handoff. Merge verified: `merged=true`, `mergedAt=2026-12-26T20:29:13Z`, merge commit `f04cd92f9e59e5375359c480d72b1d815dd7eafe`; all checks SUCCESS on head `0988a48`.

## Merged on main (PR #108, head `07b97b3`, merge `eea033f`) — API proxy timeouts (KI-112)

- Merge verified: PR #108 `merged=true`, merge commit `eea033f3764dc958b431a9afb25157b98bbc20e6`; all checks (repository-checks, Playwright, backup drill, empty-database migration, API boot, secrets scan, PR title, Vercel comments) SUCCESS on head `07b97b3`.
- Note: PR #108 was merged before this handoff update; the fix details below remain accurate.

- Problem: 113 non-streaming `apps/web/src/app/api/**/route.ts` files made 123
  upstream API fetches without a timeout, so a stalled API could hold a browser
  action open until the platform limit.
- Fix: new `apps/web/src/lib/proxy-fetch.ts` (`proxyFetch`, default
  `PROXY_FETCH_TIMEOUT_MS = 30000`, delegates to `serverFetch`) applied to all
  113 non-streaming route files. 12 streaming chat/media/upload routes stay
  unchanged; existing 30s/75s auth/payment/account timeouts were not changed.
- Regression tests: `apps/web/src/lib/proxy-fetch.test.ts` (2) and
  `apps/web/src/lib/api-proxy-timeout.test.ts` (3, scans every route file and
  allows only the streaming list).
- Docs: `known_issues.md` KI-112, `feature_status.md`,
  `docs/architecture/scaling-and-runtime.md`.

## Merged on main (PR #109, head `1e1b0bc`, merge `c79b82d`) — dependency advisories (KI-113)

- Merge verified: PR #109 `merged=true`, `mergedAt=2026-12-26T21:19:36Z`, merge commit `c79b82d449684ff83ab700a88656dd239544f81c`; all checks (repository-checks, Playwright, backup drill, empty-database migration, API boot, secrets scan, PR title, Vercel comments, Dependabot config) SUCCESS on head `1e1b0bc`.
- After merge, the open Dependabot alerts for zod/glob/minimatch are closed; only #166/#102 Pillow remain.
- Dependabot alerts: #31 `zod` high, #32/#34 `minimatch` moderate,
  #33/#167 `glob` moderate, #166/#102 `Pillow` moderate. The
  `.github/dependabot.yml` draft had an empty `package-ecosystem` and the file
  was absent from `main`.
- Fix: root overrides `zod@3.25.76 -> 4.6.7` (removes the `@ag-ui/core` zod 3
  path) and `glob@13.0.6 -> 14.0.6` (removes `glob@13.0.6` and
  `minimatch@10.2.6` under `@nestjs/cli`). New valid `.github/dependabot.yml`
  covers npm root, both pip service dirs and GitHub Actions.
- Regression / verification: `pnpm audit --prod` and `pnpm audit` both say
  "No known vulnerabilities found". API `tsc --noEmit` 0, `nest build` 0; web
  `tsc --noEmit` 0, Vitest 45/45, `next build` 0. `@ag-ui/core@0.0.53` loaded
  with zod 4.6.7 and `RunAgentInputSchema` parsed a valid sample.
- Remaining: Pillow `<=13.0.0` ImageMath SIGFPE (GHSA-rr9w-vmjp-9cg9). The fix
  is in Pillow 13.1.0, scheduled for 2027-01-02 and not on PyPI on 2026-12-26.
  The repository does not call `ImageMath`; alerts #166/#102 stay open.
- Docs: `known_issues.md` KI-113, `feature_status.md`,
  `docs/security/DEPENDENCY_AUDIT.md`, `docs/security/SECURITY_AUDIT.md`.

## Verification evidence

This round (local VM):

- `pnpm install` exit 0; `pnpm audit --prod` 0 and `pnpm audit` 0 (no known
  vulnerabilities).
- API `tsc --noEmit` 0 and `nest build` 0.
- Web `tsc --noEmit` 0, full Vitest 45/45, `next build` 0.
- `@ag-ui/core@0.0.53` zod 4 schema smoke: module loaded, `RunAgentInputSchema`
  parsed a valid sample.
- Previous PR #108 (head `07b97b3`): web tsc 0, Vitest 8/8 focused, ESLint 0,
  runtime proxy fallback 32.4s with a 30s-stalling API, all CI checks SUCCESS.
- Previous PR #106 (head `40760b3`): web tsc 0, Vitest 3/3, ESLint 0, all CI
  checks SUCCESS, merged `bf8f887`.

## Not verified / blocked

- Live OpenUI assistant browser flow with zod 4 (only a Node schema smoke check).
- Pillow 13.1.0 is not on PyPI yet; bump both requirements pins after release.
  Dependabot alerts #166/#102 remain open until then.
- CI on PR #109 head `1e1b0bc`: all checks SUCCESS; alerts #31/#32/#33/#34/#167
  closed after the merge scan.
- Post-merge Vercel production deploy of `c79b82d`; Better Stack homepage
  monitor recovery; real production slow-API test.
- Real long-running admin operations (analytics, exports, AI moderation, bulk
  booking) under a >30s API response; browser UI error handling when a proxy
  timeout fires.
- Vercel runtime logs for the 23:02 GMT+6 incident.
- Previous PR #107 (head `0988a48`) and PR #106 (head `40760b3`): all checks
  SUCCESS; PR #105 (head `0dafb58`): all checks SUCCESS.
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

1. Check the live OpenUI assistant flow with zod 4.
2. Review long-running admin/AI proxy operations (analytics, exports, image
   moderation, bulk booking) for a justified longer timeout or async job.
3. Bump both Pillow pins to 13.1.0 after it is published (scheduled 2027-01-02)
   and close alerts #166/#102 after the scan.
4. Continue KI-091 Phase 1: social-media worker/preview R2 endpoint support,
   CMS media and chat attachment storage, sweep across public/private buckets,
   then live R2 smoke when R2 is enabled.
5. Deploy `20270111000000_align_courier_mapping_index_name` to the configured
   Supabase database with the migration runbook.
6. Continue KI-099 serviceability input only with a verified provider endpoint;
   never guess one.

## Verification limits

This handoff is based on local repository checks plus read-only checks against
the configured Supabase database and the accidental application of
`20270110000000_align_nullable_array_columns` described above. No Docker, live
deploy, R2 account or provider credential was used. Live behavior beyond the
local API boot check is not established.
