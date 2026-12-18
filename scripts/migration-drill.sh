#!/usr/bin/env bash
# Apply reviewed migrations to a scratch database and prove the result is clean.
#
#   DRILL_DATABASE_URL=postgresql://.../anan_restore_drill ./scripts/migration-drill.sh
#
# Use a scratch database only. The script never touches production.
set -euo pipefail

: "${DRILL_DATABASE_URL:?Set DRILL_DATABASE_URL to a scratch database.}"
DRILL_DATABASE_URL="${DRILL_DATABASE_URL%%\?*}"

echo "Applying migrations to the scratch database"
DATABASE_URL="$DRILL_DATABASE_URL" DIRECT_URL="$DRILL_DATABASE_URL" pnpm --filter @anan/api exec prisma migrate deploy

echo "Checking migration status"
status_output="$(DATABASE_URL="$DRILL_DATABASE_URL" DIRECT_URL="$DRILL_DATABASE_URL" pnpm --filter @anan/api exec prisma migrate status)"
echo "$status_output"
if ! printf '%s' "$status_output" | grep -q "Database schema is up to date"; then
  echo "Migration drill FAILED: schema is not up to date." >&2
  exit 1
fi

echo "Migration drill passed."
