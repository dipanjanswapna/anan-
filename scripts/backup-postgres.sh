#!/usr/bin/env bash
# Take one PostgreSQL backup and prune old ones.
#
#   DATABASE_URL=postgresql://... ./scripts/backup-postgres.sh
#
# Environment:
#   DATABASE_URL            required; the database to dump
#   BACKUP_DIR              default ./backups
#   BACKUP_RETENTION_DAYS   default 14 (0 keeps everything)
#
# The dump is the custom format (`pg_dump -Fc`), which `pg_restore` can read
# selectively and which is compressed on its own. Every dump gets a `.sha256`
# file, so a restore can prove it read the exact bytes that were written.
# A dump smaller than MIN_BYTES (default 1024) is treated as a failure: an empty
# file must never look like a successful nightly backup.
#
# This script proves a file was written. It does not prove the file restores;
# that is `scripts/backup-restore-test.sh`, which must run on a schedule too.
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to the database to back up.}"
# Prisma URLs carry `?schema=public`. libpq (pg_dump/pg_restore/psql) rejects an
# unknown query parameter, so a copied application URL fails instantly. Drop the
# query string: the backup always covers the whole database.
DATABASE_URL="${DATABASE_URL%%\?*}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
MIN_BYTES="${MIN_BYTES:-1024}"

for tool in pg_dump pg_restore; do
  command -v "$tool" >/dev/null 2>&1 || { echo "$tool is not installed." >&2; exit 1; }
done

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET="$BACKUP_DIR/anan-$STAMP.dump"
PARTIAL="$TARGET.partial"

echo "Dumping to $TARGET"
# --no-owner/--no-privileges keep the dump restorable by a different role, and
# --format=custom allows a single-table restore when only one table is lost.
if ! pg_dump --format=custom --no-owner --no-privileges --file "$PARTIAL" "$DATABASE_URL"; then
  rm -f "$PARTIAL"
  echo "pg_dump failed; no backup was written." >&2
  exit 1
fi

SIZE="$(wc -c < "$PARTIAL" | tr -d ' ')"
if [ "$SIZE" -lt "$MIN_BYTES" ]; then
  rm -f "$PARTIAL"
  echo "Backup is $SIZE bytes (minimum $MIN_BYTES); refusing to keep it." >&2
  exit 1
fi

mv "$PARTIAL" "$TARGET"
( cd "$BACKUP_DIR" && sha256sum "$(basename "$TARGET")" > "$(basename "$TARGET").sha256" )
pg_restore --list "$TARGET" > /dev/null || { echo "The dump cannot be read by pg_restore." >&2; exit 1; }

echo "Wrote $TARGET ($SIZE bytes) and its checksum."

if [ "$RETENTION_DAYS" -gt 0 ]; then
  find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'anan-*.dump' -o -name 'anan-*.dump.sha256' \) \
    -mtime "+$RETENTION_DAYS" -print -delete
fi

echo "Backup finished at $(date -u +%Y-%m-%dT%H:%M:%SZ)."
