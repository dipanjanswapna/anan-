# Disaster recovery

## Before a change

1. Run `node scripts/prod-preflight.mjs --file .env.production`.
2. Run `node scripts/db-connection-budget.mjs` with the planned replica and worker counts.
3. Take a database backup with `scripts/backup-postgres.sh`.
4. Record the migration name and the current main SHA.

## Restore drill

1. Set `SOURCE_DATABASE_URL` and `DRILL_DATABASE_URL` to different databases.
2. Run `./scripts/backup-restore-drill.sh`.
3. Apply migrations with `./scripts/migration-drill.sh`.
4. Run the API against the restored database.
5. Run `node scripts/ops-check.mjs` and the smoke scripts.

## Rollback

1. Stop new traffic at the load balancer.
2. Restore the last verified backup into a fresh database.
3. Point the API at the restored database.
4. Run migrations only if they are backward compatible.
5. Re-run health and smoke checks before restoring traffic.

## Evidence

Record the drill date, database sizes, migration count and smoke result in
`known_issues.md` or the release notes. A backup that has not been restored is
not verified.
