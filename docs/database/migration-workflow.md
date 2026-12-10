# Prisma migration workflow

Operational guide for changing the ANAN database schema. The history in
`apps/api/prisma/migrations` is append-only and is the only supported way to build a
database outside throwaway local experiments. CI replays it on every pull request and
push to `main` (`.github/workflows/ci.yml`).

Related reading: [drift resolution incident](migration-drift-resolution.md),
[baseline remediation runbook](migration-baseline-remediation.md),
[PostgreSQL reliability](postgresql-reliability-performance.md).

## 1. Create a migration

1. Start a database that is **already** up to date with the committed history
   (`prisma migrate deploy`), never one created with `db push`.
2. Edit `apps/api/prisma/schema.prisma`.
3. Generate SQL without touching an already-migrated database:

   ```bash
   cd apps/api
   npx prisma migrate dev --create-only --name add_invoice_number
   ```

   `--create-only` writes `prisma/migrations/<timestamp>_add_invoice_number/migration.sql`
   and does not apply it, so the SQL can be reviewed first.
4. Review the SQL for the rules in §2, then apply it locally with
   `npx prisma migrate dev` (development only) or `npx prisma migrate deploy`.

Rules:

- **Never edit or delete an applied migration.** Fix forward with a new migration.
- A rename must be `RENAME COLUMN`/`ALTER INDEX … RENAME`, not Prisma's default
  `DROP COLUMN` + `ADD COLUMN`, so values survive.
- A new `NOT NULL` column on a populated table is added nullable, backfilled, then
  `SET NOT NULL` (see `20261201140000_schema_drift_alignment`).
- Do not add a long-lived `DEFAULT` just to satisfy `NOT NULL`; Prisma then expects
  the default on every insert.
- Constraints that can be violated by legacy rows should be validated: run the
  orphan pre-flight queries first, or add `NOT VALID` and `VALIDATE CONSTRAINT`
  separately so the lock is short.

## 2. Test it locally

Against a disposable PostgreSQL 16 (never a shared database):

```bash
# 1. empty replay — proves the whole chain, not just the new file
DATABASE_URL=postgresql://…/anan_replay npx prisma migrate deploy
DATABASE_URL=postgresql://…/anan_replay npx prisma migrate status

# 2. the replayed database must equal the schema
DATABASE_URL=… npx prisma migrate diff --from-url "$DATABASE_URL" \
  --to-schema-datamodel prisma/schema.prisma --exit-code

# 3. the migration directory alone must equal the schema (needs an empty shadow DB)
npx prisma migrate diff --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "postgresql://…/anan_shadow?schema=public" --exit-code
```

`--exit-code` prints nothing and exits `0` when there is no difference; it exits `2`
and prints the diff when there is. Add at least one row to the affected tables before
applying a data migration and re-read it afterwards — a rename or backfill that
silently loses a value is invisible to `migrate diff`.

## 3. What CI verifies

The `repository-checks` job of `.github/workflows/ci.yml` runs against a disposable
`postgres:16-alpine` service with throwaway credentials:

| Step | Command | Fails when |
|---|---|---|
| Validate | `prisma validate` | the schema is invalid |
| Generate | `prisma generate` | the client cannot be built |
| Replay | `prisma migrate deploy` on the empty service database | any migration cannot apply from empty |
| Baseline equality | regenerates the foundation baseline from `baseline.schema.prisma` and diffs it against the committed file | the historical baseline was edited |
| Drift (database) | `prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel … --exit-code` | the replayed database disagrees with the schema |
| Drift (history) | `prisma migrate diff --from-migrations … --shadow-database-url … --exit-code` | the migration directory alone does not rebuild the schema |
| Status | `prisma migrate status` | unapplied or failed migrations |
| Integrity | `psql` counts of the 10 validated check constraints and 4 performance indexes | a constraint or index disappeared |

The job runs on every pull request and on pushes to `main`, so schema, migration and
CI changes are covered without path filters. No production credential or customer
data is used; the service database is destroyed when the runner exits.

### Empty-database deploy and API start (`empty-database-migration` job)

A second job, `empty-database-migration`, proves the full manual check automatically:

1. Creates a brand-new `anan_replay_empty` database on a disposable
   `postgres:16-alpine` service and asserts it has 0 public tables.
2. Runs `prisma migrate deploy` from empty, then `migrate status` and the
   zero-drift `migrate diff` against that database.
3. Asserts the migrated schema holds 0 users and 0 `ADMIN` accounts, so no demo
   data or default admin can slip into a clean deploy.
4. Builds the API, starts it against the empty migrated database, and requires
   `GET /api/v1/health/ready` to return `status: ready` with
   `dependencies.database: ok`.

If any future migration cannot apply from empty, drifts from `schema.prisma`, creates
unexpected accounts, or leaves the API unable to start, this job fails before merge.

## 4. Inspect drift

```bash
cd apps/api
# What would it take to make the database match the schema?
npx prisma migrate diff --from-url "$DATABASE_URL" \
  --to-schema-datamodel prisma/schema.prisma --script

# Does the migration history reproduce the schema?
npx prisma migrate diff --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_URL" --script
```

An empty script means no drift. `migrate diff` compares tables, columns, types,
defaults, indexes, uniques and foreign keys; it does **not** see triggers, views or
check constraints written outside Prisma, so treat a clean diff as necessary, not
sufficient.

## 5. Handle a failed migration

1. `npx prisma migrate status` shows the failed migration.
2. Read the error; the transaction has been rolled back for that file, but earlier
   migrations in the same deploy stay applied.
3. Fix the cause **in a new migration** if the failed one was already applied
   anywhere. If it was never applied outside your machine, you may correct the file
   and run `prisma migrate resolve --rolled-back <name>` before redeploying.
4. Never run `prisma migrate reset` against a database that holds data you need.
5. If a migration failed halfway on a shared database, take a fresh backup before
   retrying and record the incident in `known_issues.md`.

## 6. Deploy migrations safely

1. Take a verified backup (see §7) and record its identifier.
2. Run the read-only pre-flight orphan queries from the migration's documentation or
   from `docs/database/migration-drift-resolution.md` §5 against a **restored copy**.
3. Rehearse the exact chain on that restored copy; confirm `migrate status` and an
   empty `migrate diff`.
4. Apply in a maintenance window with `prisma migrate deploy` (it applies pending
   files in order and never generates new SQL). Do not use `migrate dev` or `db push`
   outside local development.
5. Write-heavy tables: `ALTER TABLE … ADD CONSTRAINT` takes an `ACCESS EXCLUSIVE`
   lock and validates the whole table. For large tables prefer `NOT VALID` +
   `VALIDATE CONSTRAINT`, and build indexes with `CREATE INDEX CONCURRENTLY` outside
   the migration transaction.
6. Verify after deploy: `migrate status`, the health endpoint, and one read/write on
   each renamed or backfilled column.

Prisma migrations have no automatic `down`. Rolling back means restoring the backup
or writing a compensating forward migration; decide which **before** deploying.

## 7. Verify backups before a production migration

- Confirm the latest automated backup exists and its timestamp is after the last
  write you care about.
- Restore it into a separate instance and run `prisma migrate status`,
  `migrate diff` and the orphan queries there.
- Record the restore time (recovery time objective) and check the restore actually
  contains recent rows, not just a schema.
- Keep the backup until the post-deploy verification in §6 passes.

## 8. Why `prisma db push` must not replace migrations

`db push` makes the database match `schema.prisma` by diffing and applying changes
directly. It writes no migration file, so:

- there is no reviewable, reproducible record of what ran in production;
- a fresh environment cannot be built from the repository;
- it can drop or rewrite columns and data without a rollback path;
- it has no ordering, so two environments can end in different states;
- it hides drift: the schema matches while the history does not, which is exactly
  the incident described in [migration-drift-resolution.md](migration-drift-resolution.md).

`db push` remains acceptable only for the disposable local Compose database
(`docker-compose.yml`), where the data can be recreated. The production and staging
paths must use `prisma migrate deploy` with a reviewed migration directory.
