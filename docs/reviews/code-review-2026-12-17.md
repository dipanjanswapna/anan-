# Full-app code review — 2026-12-17

Branch: `freebuff/889c84308aabaff5792a6729` on HEAD `283e365`.
Scope: repository-wide automated review of the web app, API, worker and
auxiliary Python services, plus a static route/fetch/secret audit. No source
code was changed because no check failed.

## Commands run and results

| Step | Command | Result |
|---|---|---|
| API typecheck | `pnpm --filter @anan/api typecheck` | exit 0 |
| API unit/integration tests | `pnpm --filter @anan/api exec jest --runInBand` | 83 suites, 652 tests pass |
| API build | `pnpm --filter @anan/api build` | exit 0 |
| Web typecheck | `pnpm --filter @anan/web typecheck` | exit 0 |
| Web lint | `pnpm --filter @anan/web lint` | exit 0 |
| Web tests | `pnpm --filter @anan/web test` | 51/51 pass |
| Web build | `pnpm --filter @anan/web build` | exit 0, two warnings (KI-081) |
| Security scan | `node scripts/security-scan.mjs` | exit 0 |
| Ops script tests | `node --test scripts/*.test.mjs` (10 files) | 36/36 pass |
| Social media worker | `python -m unittest discover -s tests` | 17 pass |
| Social AI service | `python -m unittest discover -s tests` | 11 pass |
| Auto-promotion service | `python -m unittest discover -s tests` | 12 pass |

Python packages were installed into a throwaway virtual environment for this
run; they are not part of the repository.

## Static audit findings

- 97 page routes in `apps/web/src/app`; every literal internal `href="/..."`
  resolves to a route (0 broken links).
- 89 API route handlers in `apps/web/src/app/api`; every literal `/api/...`
  fetch path resolves to a handler or catch-all proxy (0 unmatched paths).
- 97 Prisma migrations; one duplicate timestamp pair
  (`20261210120000_courier_delivery` and
  `20261210120000_hybrid_delivery_free_rules`) is already tracked as KI-074
  and needs an owner decision. Do not rename it here.
- No secret-looking patterns (`sk-...`, `ghp_...`, `AKIA...`) in `apps` or
  `services` source files.
- No `TODO`, `FIXME` or `console.log` calls in production web/API source.

## Warnings raised during the review

- `@openuidev/react-headless` imports `ai`, which is not installed; the web
  build still compiles because the path is not executed at build time. Tracked
  as KI-081 with the Next.js ESLint plugin warning.
- `next build` reports that the Next.js ESLint plugin was not detected in
  `apps/web/eslint.config.js`. Tracked as KI-081.

## Repeatable tracking

`node scripts/auto-review.mjs` runs the same steps and writes
`docs/reviews/auto-review-last.json` with the timestamp, git HEAD, exit code
and output tail of every step. Use `--no-build` to skip the two long builds.
`PNPM_BIN` selects the pnpm binary when `pnpm` is not on PATH, and
`PYTHON_BIN` selects the Python interpreter. The runner was executed with
`--no-build PYTHON_BIN=/tmp/pyvenv/bin/python`: every executed step passed and
the JSON report was written. The two build steps passed earlier as direct
commands.

## Not verified in this environment

- PostgreSQL migrations and PostgreSQL-backed integration suites (no database
  server here).
- Playwright browser suite (needs a running web server plus Chromium).
- Docker Compose, nginx and the media worker container.
- Staging, Production, real payment/SMS/courier providers.
