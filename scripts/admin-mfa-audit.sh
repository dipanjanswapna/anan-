#!/usr/bin/env bash
# Run the admin MFA audit SQL against DATABASE_URL.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL.}"
psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/admin-mfa-audit.sql
