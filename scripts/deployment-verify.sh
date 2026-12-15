#!/usr/bin/env bash
# Run the checks that can be run without a provider or a browser.
set -euo pipefail

if [ -f .env.production ]; then
  node scripts/prod-preflight.mjs --file .env.production
else
  node scripts/prod-preflight.mjs
fi

node scripts/db-connection-budget.mjs
node scripts/worker-audit.mjs
node scripts/storage-check.mjs

if [ -n "${API_URL:-}" ]; then
  node scripts/ops-check.mjs --url "$API_URL"
fi

echo "Deployment verification checks finished."
