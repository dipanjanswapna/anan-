#!/usr/bin/env bash
# Record one backup/restore drill with a timestamp.
#
#   SOURCE_DATABASE_URL=... DRILL_DATABASE_URL=... ./scripts/backup-restore-drill.sh
set -euo pipefail

: "${SOURCE_DATABASE_URL:?Set SOURCE_DATABASE_URL.}"
: "${DRILL_DATABASE_URL:?Set DRILL_DATABASE_URL.}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
LOG_DIR="${DRILL_LOG_DIR:-./drill-logs}"
mkdir -p "$LOG_DIR"
LOG_FILE="$LOG_DIR/restore-drill-$STAMP.log"

echo "Starting restore drill at $STAMP" | tee "$LOG_FILE"
if ./scripts/backup-restore-test.sh >>"$LOG_FILE" 2>&1; then
  echo "Restore drill PASSED at $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG_FILE"
else
  echo "Restore drill FAILED at $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$LOG_FILE"
  exit 1
fi
