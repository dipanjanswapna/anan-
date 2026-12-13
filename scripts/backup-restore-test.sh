#!/usr/bin/env bash
# Prove that a backup restores: dump one database, restore it into a scratch
# database, and compare row counts of the tables that matter.
#
#   SOURCE_DATABASE_URL=postgresql://.../anan_dev \
#   DRILL_DATABASE_URL=postgresql://.../anan_restore_drill \
#   ./scripts/backup-restore-test.sh
#
# Both URLs are required and must point at different databases. The scratch
# database may be emptied: the drill drops and recreates its public schema
# before restoring. Never point DRILL_DATABASE_URL at production.
#
# Exit codes: 0 the restore matches, 1 a mismatch or failure, 2 a tool is
# missing or a URL is not set.
set -euo pipefail

: "${SOURCE_DATABASE_URL:?Set SOURCE_DATABASE_URL (the database to dump).}"
: "${DRILL_DATABASE_URL:?Set DRILL_DATABASE_URL (a scratch database to restore into).}"

for tool in pg_dump pg_restore psql; do
  command -v "$tool" >/dev/null 2>&1 || { echo "$tool is not installed." >&2; exit 2; }
done

# libpq rejects Prisma's `?schema=public`, so strip the query string from both
# URLs. Limiting the dump to one schema is not supported by this drill anyway.
SOURCE_DATABASE_URL="${SOURCE_DATABASE_URL%%\?*}"
DRILL_DATABASE_URL="${DRILL_DATABASE_URL%%\?*}"

if [ "$SOURCE_DATABASE_URL" = "$DRILL_DATABASE_URL" ]; then
  echo "SOURCE_DATABASE_URL and DRILL_DATABASE_URL are the same database. Refusing to overwrite the source." >&2
  exit 2
fi

TABLES="${DRILL_TABLES:-User Product Order SellerOrder OrderItem DigitalOrder DigitalOrderItem OutboxEvent AdminAuditLog}"
TMP_DIR="$(mktemp -d)"
DUMP="$TMP_DIR/drill.dump"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "1/4 Dumping the source database"
pg_dump --format=custom --no-owner --no-privileges --file "$DUMP" "$SOURCE_DATABASE_URL"
SIZE="$(wc -c < "$DUMP" | tr -d ' ')"
[ "$SIZE" -gt 1023 ] || { echo "The dump is only $SIZE bytes; treating the backup as failed." >&2; exit 1; }

echo "2/4 Emptying the drill database"
psql "$DRILL_DATABASE_URL" -v ON_ERROR_STOP=1 -q -c 'DROP SCHEMA IF EXISTS public CASCADE' -c 'CREATE SCHEMA public'

echo "3/4 Restoring into the drill database"
# A dump made by a role that owns the database also carries `CREATE SCHEMA
# public`, which collides with the schema step 2 created. Drop that one entry
# from the restore list instead of weakening --exit-on-error: every other
# statement still has to succeed, so a partial restore cannot pass.
pg_restore --list "$DUMP" | grep -v ' SCHEMA - public ' > "$TMP_DIR/restore.list" || true
# --exit-on-error makes a partially restored database fail the drill instead of
# looking healthy with missing tables.
pg_restore --no-owner --no-privileges --exit-on-error \
  --use-list "$TMP_DIR/restore.list" --dbname "$DRILL_DATABASE_URL" "$DUMP"

echo "4/4 Comparing row counts"
failed=0
for table in $TABLES; do
  source_count="$(psql "$SOURCE_DATABASE_URL" -Atc "SELECT count(*) FROM \"$table\"" 2>/dev/null || echo missing)"
  drill_count="$(psql "$DRILL_DATABASE_URL" -Atc "SELECT count(*) FROM \"$table\"" 2>/dev/null || echo missing)"
  if [ "$source_count" = "missing" ] && [ "$drill_count" = "missing" ]; then
    echo "SKIP $table (not in this database)"
    continue
  fi
  if [ "$source_count" = "$drill_count" ]; then
    echo "PASS $table rows: $source_count"
  else
    echo "FAIL $table rows: source $source_count, restored $drill_count" >&2
    failed=1
  fi
done

# A restore that loses migrations cannot be deployed on top of.
source_migrations="$(psql "$SOURCE_DATABASE_URL" -Atc 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL' 2>/dev/null || echo 0)"
drill_migrations="$(psql "$DRILL_DATABASE_URL" -Atc 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL' 2>/dev/null || echo 0)"
if [ "$source_migrations" = "$drill_migrations" ]; then
  echo "PASS applied migrations: $source_migrations"
else
  echo "FAIL applied migrations: source $source_migrations, restored $drill_migrations" >&2
  failed=1
fi

if [ "$failed" -ne 0 ]; then
  echo "Restore drill FAILED." >&2
  exit 1
fi
echo "Restore drill passed. The backup restores and the counts match."
