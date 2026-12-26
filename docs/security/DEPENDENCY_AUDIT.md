# Dependency Audit

Date: 2026-12-15

Command: `pnpm audit --prod`

Result: 5 vulnerabilities found (1 low, 3 moderate, 1 high, 0 critical) across 508 production dependencies. Exit code 1.

## Applied overrides (this branch)
Root `package.json` `pnpm.overrides` now pins patched releases. This reduced the audit from 20 advisories (2 low, 10 moderate, 8 high) to 5.

- `body-parser` `1.20.9` (was `1.20.4`; high DoS via trailing bytes after a compressed body).
- `lodash` `4.18.1` (was `4.17.21`; high code injection via `_.template` and prototype pollution).
- `form-data@<3` `2.5.6` (was `2.5.5` under `sslcommerz-lts`; high CRLF injection). The `@<3` selector leaves the `form-data@4` path used elsewhere unchanged.
- `postcss` `8.5.35` (was `8.4.31` under Next; high arbitrary file read/path traversal and moderate XSS/source-map advisories).
- `qs` `6.17.2` (was `6.14.3`; four moderate DoS advisories).
- `deepmerge-ts` `8.0.2` (was `7.1.5`; high stack exhaustion in Prisma config tooling).
- `effect` `3.22.1` (was `3.21.0`; high ReDoS in Prisma config tooling).

Verified with `pnpm install --frozen-lockfile`, `prisma validate`, API typecheck/build, API Jest 83 suites / 652 tests, auth tests 17/17, web typecheck/lint, Vitest 51/51, and `next build`.

## Remaining advisories
- **High — `zod` 3.25.76** (`<4.6.6`, GHSA-mrhx-c7xc-m3w5): memory exhaustion while validating oversized constrained collections. Path: `@openuidev/react-ui@0.20.6 > @openuidev/react-headless@0.20.6 > @ag-ui/core@0.0.53 > zod@3.25.76`. A forced zod 4 override can break `@ag-ui/core`; wait for a compatible upstream release or test a major upgrade in the browser.
- **Moderate — `file-type` 20.4.1** (2 advisories): infinite loop in the ASF parser and ZIP decompression bomb DoS. Path: `@nestjs/common@10.4.22 > file-type@20.4.1`. Fixed versions are `>=21.3.2` (major); review Nest `FileTypeValidator` compatibility before forcing it.
- **Moderate — `@nestjs/core` 10.4.22** (`<=11.1.17`): improper neutralization of special elements used by a downstream component. Fixed `>=11.1.18` requires a NestJS 11+ major upgrade.
- **Low — `katex` 0.16.47** (`<0.18.2`): prototype-pollution trust bypass. Path through `@openuidev/react-ui`; upgrade with the OpenUI dependency refresh.

## Recommendation
- Keep the overrides; do not downgrade them.
- Plan a dedicated framework/OpenUI upgrade PR for the remaining 1 high and 3 moderate advisories (`zod`/AG-UI, NestJS 11 + `file-type`, `katex`). Test OpenUI assistant rendering and all API auth/storage flows.
- Do not deploy with the remaining high advisory unmitigated without accepting and tracking the risk.

## 2026-12-26 — critical/high remediation after the new Dependabot alerts

New Dependabot alerts (17:31 UTC) reported critical/high advisories for `Pillow`, `python-multipart`, `vitest`, `vite`, `tinypool`, `picomatch`, `tmp` and `glob`, plus moderate advisories for `@nestjs/core`, `file-type` and `requests`.

### Changes
- Python (both services): `Pillow==11.0.0 -> 13.0.0`, `python-multipart==0.0.20 -> 0.0.31`; `services/anan-admin-tools/requirements.txt` also `requests==2.32.3 -> 2.33.0`.
- npm: `apps/web` `vitest ^2.1.8 -> ^4.1.12` and new `vite ^6.4.6` devDependency; root `pnpm.overrides` pinned `vite 6.4.6`, `tinypool 2.1.2`, `minimatch@>=11.0.6 <=11.0.9 -> 11.0.10`, `katex@>=0.11.0 <0.18.2 -> 0.18.2`. Vitest 4 no longer pulls `tinypool`; `@vitest/mocker` is 4.1.12; `esbuild` is 0.25.12/0.28.2.
- NestJS family upgrade: `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express` 10.4.22 -> 11.2.15, `@nestjs/config` 3.3.0 -> 4.0.4, `@nestjs/testing` 11.2.15, `@nestjs/cli` 10.4.9 -> 11.0.24, `@nestjs/schematics` 11.1.0. Nest 11 pulls `file-type` 21.3.4 (fixes both file-type advisories) and Express 5.2.1; the direct `express` dependency was aligned from 4.22.1 to 5.2.1 too. The only Express 5 route syntax change needed was `@Get("media/*")` -> `@Get("media/*splat")` in `apps/api/src/modules/sellers/product-images.controller.ts` (smoke-tested on Express 5: `GET /api/v1/media/products/a/b.jpg` returned 200 with the full path).
- `webpack` resolved to 5.106.2 (>=5.104.1) and `picomatch` resolved to 4.0.4/4.0.7 (>=4.0.4); `tmp` 0.0.33 and `glob` 10.4.5 are no longer in the tree after the Nest CLI 11 upgrade.

### Results
- `pnpm audit --prod`: **1 high, 0 critical** (only `zod@3.25.76` via `@openuidev/react-ui > @openuidev/react-headless > @ag-ui/core@0.0.53`, which requires `zod ^3.22.4`).
- `pnpm audit` (all): **1 high, 4 moderate, 0 critical**. The 4 moderate advisories are dev-only (`glob@13.0.6` and `minimatch@10.2.6` under `@nestjs/cli@11.0.24`).
- Python: no Dependabot critical/high remains for `Pillow` and `python-multipart` at the pinned versions. Two moderate `Pillow` advisories (`<=13.0.0`) have no patched release yet.
- Checks: `pnpm install` exit 0; API `tsc --noEmit` 0, `nest build` 0, Jest 57 suites / 344 tests pass; web `tsc --noEmit` 0, Vitest 37/37; Python `unittest` 17/17 (Pillow 13.0.0, python-multipart 0.0.31); admin-tools `pytest` 16/16 (Pillow 13.0.0, python-multipart 0.0.31, requests 2.33.0).

### Follow-up after CI (same day)
- The `Digital provider API boot check` failed on Nest 11: `PathaoHttp` and `SteadfastHttp` declared a plain numeric timeout as a constructor parameter, so the Nest 11 injector treated the emitted `Object` design type as a provider token and the API exited before ready. Both constructors now mark it `@Optional()`; `apps/api/src/modules/delivery/http-clients-di.spec.ts` is the regression test (Nest 11 injector resolves both providers).
- API boot with the CI mock-supplier environment against a freshly migrated PostgreSQL 19 database: `/api/v1/health/ready` 200, `/api/v1/health/live` alive, 0 ERROR lines.
- Migration drift closed with `20270111000000_align_courier_mapping_index_name`; a database built from empty with `prisma migrate deploy` now passes `prisma migrate diff --exit-code` (exit 0, "No difference detected").

### Remaining risk
- `zod` high via `@ag-ui/core` needs an upstream upgrade (do not force zod 4 into a `^3.22.4` dependency without testing the OpenUI assistant).
- Dev-only `glob`/`minimatch` moderate advisories come from the Nest CLI toolchain.
- Live Python service deploy/Docker rebuild was not run here (no Docker); the pins are verified by installing them locally and running both test suites.

## 2026-12-26 — second advisory pass (zod, glob, minimatch, Pillow)

The next Dependabot scan opened #31 `zod` high, #32/#34 `minimatch`
moderate, #33/#167 `glob` moderate, and #166/#102 `Pillow` moderate. The
`.github/dependabot.yml` draft had an empty `package-ecosystem` and the file
was absent from `main`, so version-update PRs could not run.

### Changes
- Root override `zod@3.25.76 -> 4.6.7`: the only 3.x copy came from
  `@openuidev/react-ui > @openuidev/react-headless > @ag-ui/core@0.0.53`.
  `@ag-ui/core` now resolves zod 4.6.7; its compiled schemas loaded and
  `RunAgentInputSchema` parsed a valid sample in a Node smoke check.
- Root override `glob@13.0.6 -> 14.0.6`: this removes the vulnerable glob 13
  copy and its `minimatch@10.2.6` from `@nestjs/cli`. The tree already had
  `glob@14.0.9` and `minimatch@11.0.10`.
- New valid `.github/dependabot.yml` for the npm root, both pip service
  directories and GitHub Actions.

### Results
- `pnpm install` exit 0; `pnpm audit --prod` and `pnpm audit` both report
  "No known vulnerabilities found".
- API `tsc --noEmit` 0 and `nest build` 0; web `tsc --noEmit` 0, Vitest 45/45,
  `next build` 0.

### Remaining
- Pillow `<=13.0.0` (GHSA-rr9w-vmjp-9cg9): `ImageMath` divide/modulo can crash
  on a crafted mode-I image. The fix is in Pillow 13.1.0, scheduled for
  2027-01-02 and not on PyPI on 2026-12-26. Both services pin 13.0.0, but this
  repository does not call `ImageMath` anywhere. Keep alerts #166/#102 open
  until a stable patched release is installed; do not dismiss them here.
- Not verified: Dependabot auto-close after the merged lockfile is scanned;
  live OpenUI assistant browser flow with zod 4.
