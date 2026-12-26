# Current repository handoff

> Snapshot date: 2026-12-26. Re-check GitHub before acting; this file is a handoff pointer, not a substitute for live source/PR inspection.

## Repository and branch state

- Repository: `dipanjanswapna/anan-`
- Working branch: `freebuff/418b6db79c0a9ee1b4324115` (PR #104, open against `main`)
- Branch head at this snapshot: `37a13f9`
- Architecture: Next.js 15 web app + NestJS 11 modular-monolith API (Express 5) + PostgreSQL/Prisma + isolated FastAPI workers.
- Read [repository map](../architecture/repository-map.md) for physical structure and ownership.

## Work completed on this branch (2026-12-26)

1. **Migration drift fix** — commits `1ca7e15` and this round:
   - `20270110000000_align_nullable_array_columns` drops `NOT NULL` on six array
     columns that Prisma generates as nullable (`DiscountCampaign.eligibleEmails`,
     `eligiblePhones`, `paymentMethods`, `tags`; `Product.tags`;
     `SellerPickupAddress.pickupDays`).
   - `20270111000000_align_courier_mapping_index_name` renames the
     PostgreSQL-truncated 63-character unique index on `CourierLocationMapping`
     (`...providerStoreId`) to Prisma's 63-character `_key` name
     (`...providerSto_key`) with a guarded `DO` block.
   - Verified on a real PostgreSQL 19 instance started from the npm
     `embedded-postgres` package in `/tmp`: replay from empty with
     `prisma migrate deploy` + `prisma migrate diff --exit-code` = 0
     ("No difference detected").
2. **Critical dependency security remediation** — commits `3a11a8f`, `37a13f9`:
   - Python pins: `Pillow==13.0.0`, `python-multipart==0.0.31`, `requests==2.33.0`
     (admin-tools only).
   - Web: `vitest ^4.1.12` + `vite ^6.4.6`; Vitest 4 removes `tinypool`,
     `@vitest/mocker` is 4.1.12, `esbuild` 0.25.12/0.28.2.
   - Root `pnpm.overrides`: `vite 6.4.6`, `tinypool 2.1.2`, `minimatch 11.0.10`,
     `katex 0.18.2`.
   - NestJS family 10.x -> 11.2.15 (`@nestjs/config` 4.0.4, CLI 11.0.24,
     `file-type` 21.3.4); direct `express` 4.22.1 -> 5.2.1.
   - Express 5 route fix: `@Get("media/*")` -> `@Get("media/*splat")` in
     `apps/api/src/modules/sellers/product-images.controller.ts` (smoke-tested
     on Express 5: `GET /api/v1/media/products/a/b.jpg` -> 200 with full path).
   - `pnpm audit --prod`: **1 high, 0 critical** (only `zod@3.25.76` via
     `@openuidev/react-ui > @ag-ui/core@0.0.53`, which requires `zod ^3.22.4`).
   - `pnpm audit` (all): 1 high + 4 moderate (dev-only `glob@13.0.6` and
     `minimatch@10.2.6` under `@nestjs/cli`).
   - Two moderate `Pillow` advisories (`<=13.0.0`) have no patched release yet.
3. Docs updated: `feature_status.md`, `known_issues.md` (KI-079, KI-097,
   KI-102, KI-104, KI-099), `docs/security/DEPENDENCY_AUDIT.md`,
   `docs/security/SECURITY_AUDIT.md`.
4. **CI blocker fix (this round)**:
   - `Digital provider API boot check` failed on Nest 11 because `PathaoHttp`
     and `SteadfastHttp` take a plain numeric timeout in their constructor; the
     Nest 11 injector treated the emitted `Object` design type as a provider
     token and the API exited before ready. Both constructors now mark the
     timeout `@Optional()`; `apps/api/src/modules/delivery/http-clients-di.spec.ts`
     is the regression test (Nest injector resolves both providers).
   - API boot with the CI mock-supplier environment against the freshly
     migrated database: `/api/v1/health/ready` -> 200, `/api/v1/health/live`
     alive, 0 ERROR lines in the boot log.
   - Operational note: during local verification Prisma CLI auto-loaded the
     workspace `.env.local` and `prisma migrate deploy` applied
     `20270110000000_align_nullable_array_columns` to the configured Supabase
     database at 2026-12-26T19:11Z. Read-only checks confirmed the six columns
     are nullable there and its `CourierLocationMapping` index still has the
     old truncated name. `20270111000000_align_courier_mapping_index_name` has
     NOT been applied to any shared database; apply it on the next deploy.

## Verification evidence (this session, local VM)

- `pnpm install --frozen-lockfile` exit 0; `node scripts/security-scan.mjs` exit 0.
- API `tsc --noEmit` exit 0; `nest build` exit 0. Previous full run: Jest 57 suites / 344 tests pass; this round: focused delivery Jest **7 suites / 60 tests pass** including the new DI test.
- PostgreSQL 19 (embedded-postgres in `/tmp`): `prisma migrate deploy` from empty, then `prisma migrate diff --exit-code` -> exit 0 ("No difference detected").
- API boot with CI mock-supplier env: `/api/v1/health/ready` 200, `/api/v1/health/live` alive, 0 ERROR lines.
- Web `tsc --noEmit` exit 0; Vitest **37/37 pass** (Vitest 4.1.12) — unchanged this round.
- Python worker `unittest` **17/17 pass** with Pillow 13.0.0 and python-multipart 0.0.31 — unchanged this round.
- Admin tools `pytest` **16/16 pass** with Pillow 13.0.0, python-multipart 0.0.31, requests 2.33.0 — unchanged this round.
- `pnpm audit --prod` exit 1 with 1 high (zod), 0 critical.

## Not verified / blocked

- CI on the new head after push (full workflow run).
- Shadow-database `prisma migrate diff --from-migrations` locally (only `--from-url` was run; CI runs the shadow-database step).
- `next build` after the devDependency changes (web runtime dependencies did not change).
- Docker images for the two Python services and a live deploy.
- Signed-in browser flows and any live provider (courier, payment, email, SMS, storage).
- Staging/production deploy of `20270111000000_align_courier_mapping_index_name`.

## Next best tasks

1. Watch PR #104 CI on the new head; when green, merge into `main` and record the merge commit SHA here. Then let Dependabot re-evaluate the remaining alerts.
2. Deploy `20270111000000_align_courier_mapping_index_name` to the configured Supabase database so its index name matches Prisma (and record the deploy).
3. When `@ag-ui/core` supports zod 4, upgrade and remove the remaining high `zod` advisory; then revisit dev-only `glob`/`minimatch` in `@nestjs/cli`.
4. Apply pending migrations and run the signed-in browser proof for KI-096/KI-097/KI-099/KI-109 where credentials/session are available.
5. Continue KI-099 serviceability input only with a verified provider endpoint; never guess one.

## Verification limits

This handoff is based on local repository checks plus read-only checks against the configured Supabase database and the accidental application of `20270110000000_align_nullable_array_columns` described above. No Docker, live deploy, or provider credential was used. Live behavior beyond the local API boot check is not established.
