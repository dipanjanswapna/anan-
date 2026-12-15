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
