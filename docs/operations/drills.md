# Backup, media-inventory and load drills — owner runbook

Code added 2026-12-28 (batch-6 slice 3, local only). These scripts are the
guarded successors to the older shell drill (`scripts/backup-restore-test.sh`,
still present) and the unbounded load scripts in `scripts/load/`. **None of
them has been run against production or staging.** Dry-run output and local
stub runs are the only evidence so far (KI-001, KI-002, KI-091).

Shared guard logic lives in `scripts/drill-guards.mjs` (unit-tested by
`scripts/drill-guards.test.mjs`). No script prints a credential value; only
environment variable **names**, hosts and database names appear in output.

## 1. Database backup + restore drill — `scripts/db-backup-restore-drill.mjs`

Proves a backup restores: `pg_dump` the source, restore into a scratch
database, compare row counts (`User`, `Product`, `Order`, `SellerOrder`,
`OrderItem`, `DigitalOrder`, `DigitalOrderItem`, `OutboxEvent`,
`AdminAuditLog`, override with `DRILL_TABLES`) and applied
`_prisma_migrations` count.

Environment names: `SOURCE_DATABASE_URL` (database to dump; may be a backup
of production), `DRILL_DATABASE_URL` (scratch target; its `public` schema is
dropped and recreated), optional `DRILL_TABLES`. Requires `pg_dump`,
`pg_restore`, `psql` on PATH.

Owner steps:

1. Create an empty scratch PostgreSQL database you are willing to destroy
   (local Docker or a throwaway instance — **not** Supabase/Render/managed
   cloud; production-looking and managed-cloud targets are refused with no
   override, by design).
2. Dry-run first and read the plan:
   `SOURCE_DATABASE_URL=<...> DRILL_DATABASE_URL=<...> node scripts/db-backup-restore-drill.mjs`
3. Execute, typing the exact drill database name:
   `SOURCE_DATABASE_URL=<...> DRILL_DATABASE_URL=<...> node scripts/db-backup-restore-drill.mjs --execute --confirm-target <drill-db-name>`
4. Record the date, source, target and PASS/FAIL lines in the release notes.
   A drill that has never been run on the server does not close KI-001.

Guards: dry-run default; `--execute` requires `--confirm-target <name>`;
same-database source/target refused; production-looking/managed target
refused; dump under 1024 bytes fails; `pg_restore --exit-on-error` so a
partial restore cannot pass. Exit 0 pass/dry-run, 1 mismatch/tool failure,
2 refused/missing tool.

## 2. Media bucket inventory — `scripts/media-bucket-inventory.mjs`

Read-only counts/bytes per top-level prefix for the public and private media
buckets. Prints no individual object keys (chat/CMS keys are private),
downloads nothing, deletes nothing. Run it before/after creating the private
bucket, a backfill, or a sweep dry-run to prove what exists where.

Environment names (same as the API): `AWS_S3_BUCKET`, `AWS_REGION`,
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, optional `S3_ENDPOINT_URL`,
`PRIVATE_S3_BUCKET`, `PRIVATE_S3_ENDPOINT_URL` — or `SUPABASE_URL`,
`SUPABASE_MEDIA_BUCKET`, `SUPABASE_SERVICE_ROLE_KEY` (or
`SUPABASE_SECRET_KEY`), `SUPABASE_PRIVATE_MEDIA_BUCKET`. With no object
driver configured it inventories `MEDIA_LOCAL_DIR` and says so.

Owner steps:

1. `node scripts/media-bucket-inventory.mjs` (add `--json` for records).
2. Check `private` is not "same as public" once `PRIVATE_S3_BUCKET` /
   `SUPABASE_PRIVATE_MEDIA_BUCKET` is set, and that `chat/`, `cms/`,
   `social/` quarantine prefixes land in the private bucket after new
   uploads.

## 3. Load smoke — `scripts/load-smoke.mjs`

GET-only, public routes only, hard bounds: concurrency ≤ 50, duration
≤ 300 s, requests ≤ 20 000. Localhost by default; remote hosts need
`--allow-remote`; production-looking hosts (including the current Render/
Vercel hosts) additionally need `--allow-production`. Exits 1 on any network
error or 5xx.

Owner steps:

1. Local first: start the API, then `node scripts/load-smoke.mjs`
   (defaults: `http://localhost:4000/api/v1/health/ready`, 10 concurrent,
   30 s).
2. Staging when it exists:
   `node scripts/load-smoke.mjs --url https://<staging-host>/api/v1/health/ready --allow-remote --duration-seconds 60 --concurrency 20`
3. Store the JSON output with the release notes (KI-002 stays open until a
   staging run exists; a localhost stub run is not a load test).

## Production local-media preflight (KI-091 plan item 8)

If `NODE_ENV=production` and no object driver is configured (S3/R2 needs
`AWS_S3_BUCKET` + `AWS_REGION` + `AWS_ACCESS_KEY_ID` +
`AWS_SECRET_ACCESS_KEY`; Supabase needs `SUPABASE_URL` +
`SUPABASE_MEDIA_BUCKET` + `SUPABASE_SERVICE_ROLE_KEY`), the API now:

- logs a structured `media_storage_degraded` ERROR at boot naming the
  missing variable names (never values), and
- reports `degraded: true` + `dependencies.mediaStorage:
  "local_only_degraded"` on `GET /api/v1/health/ready` — still HTTP 200,
  because that route is the Render health check and failing it would take a
  service that legitimately lacks storage vars yet out of rotation.

It does **not** refuse to boot by default, so the current production env
cannot be crashed by this check. Once object storage is configured and
verified, set `MEDIA_STORAGE_STRICT=true` on the API service to make
local-only production media a boot refusal. `scripts/prod-preflight.mjs`
applies the same driver logic as a hard error before deploy
(`MEDIA_PUBLIC_BASE_URL` alone no longer satisfies it).
