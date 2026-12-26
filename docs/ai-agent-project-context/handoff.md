# Current repository handoff

> Snapshot date: 2026-12-26. Re-check GitHub before acting; this file is a handoff pointer, not a substitute for live source/PR inspection.

## Repository and branch state

- Repository: `dipanjanswapna/anan-`
- `main` HEAD: `f24295376349599d0a76ef44d6c5205a0e40d34d` (PR #104 merged 2026-12-26T19:31:13Z; CI was green on PR head `a84c648`)
- Working branch: `freebuff/418b6db79c0a9ee1b4324115`, PR #105 open against `main` (`https://github.com/dipanjanswapna/anan-/pull/105`)
- PR #105 head: `5cd25eb1f49784fa4f351486bd69a142d4c18910` (plus this handoff refresh; CI was green on `5cd25eb`)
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

## This round on top of main — KI-091 R2 media storage slice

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

## Verification evidence

This round (local VM):

- API `tsc --noEmit` exit 0; `nest build` exit 0.
- Focused Jest: 3 suites / 9 tests pass (media URL, R2 product images, store media).
- API boot against local PostgreSQL 19 (`anan_fresh`, all migrations applied) with
  the CI mock-supplier environment: `/api/v1/health/ready` -> 200, 0 ERROR lines
  in the boot log.
- No web files changed this round; web checks were not rerun.

Previous (PR #104, head `a84c648`):

- `pnpm install --frozen-lockfile` exit 0; `node scripts/security-scan.mjs` exit 0.
- API Jest 57 suites / 344 tests pass; web `tsc --noEmit` 0, Vitest 37/37;
  Python worker `unittest` 17/17; admin-tools `pytest` 16/16.
- GitHub Actions on `a84c648`: repository-checks, Digital provider API boot check,
  Empty-database migration deploy, Backup and restore drill, Playwright storefront
  and social suites, secret scan, PR title — all SUCCESS.

## Not verified / blocked

- CI on PR #105 head `5cd25eb`: all checks SUCCESS (repository-checks, Digital provider API boot check, Empty-database migration deploy, Backup and restore drill, Playwright storefront and social suites, secret scan, PR title).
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

1. PR #105 is open, mergeable and CI-green on `5cd25eb`; merge it into `main`
   after the final docs-head CI run and record the merge commit SHA here.
2. Continue KI-091 Phase 1: social-media worker/preview R2 endpoint support,
   CMS media and chat attachment storage, sweep across public/private buckets,
   then live R2 smoke when R2 is enabled.
3. Deploy `20270111000000_align_courier_mapping_index_name` to the configured
   Supabase database with the migration runbook.
4. Upgrade the remaining high `zod` advisory when `@ag-ui/core` supports zod 4;
   revisit dev-only `glob`/`minimatch` under `@nestjs/cli`.
5. Continue KI-099 serviceability input only with a verified provider endpoint;
   never guess one.

## Verification limits

This handoff is based on local repository checks plus read-only checks against
the configured Supabase database and the accidental application of
`20270110000000_align_nullable_array_columns` described above. No Docker, live
deploy, R2 account or provider credential was used. Live behavior beyond the
local API boot check is not established.
