#!/usr/bin/env bash
# Run the repository's HTTP load checks in one pass.
#
#   API_URL=http://127.0.0.1:4000/api/v1 ./scripts/load/stress-suite.sh
#
# Each script exits non-zero on a server error or network failure, so this
# suite stops at the first failing check.
set -euo pipefail

: "${API_URL:?Set API_URL to the API base URL, e.g. http://127.0.0.1:4000/api/v1.}"

echo "1/3 Rate-limit path"
node scripts/load/api-rate-limit-load.mjs --url "$API_URL/health/ready" --requests "${RATE_LIMIT_REQUESTS:-2000}" --concurrency "${RATE_LIMIT_CONCURRENCY:-50}"

echo "2/3 Body-parser and upload concurrency"
node scripts/load/body-memory.mjs --url "$API_URL" --concurrency "${BODY_CONCURRENCY:-4}" --requests "${BODY_REQUESTS:-20}" --size "${BODY_SIZE:-13000000}"

echo "3/3 Order concurrency"
if [ -n "${ORDER_BODY_FILE:-}" ]; then
  node scripts/load/order-concurrency.mjs --url "$API_URL" --path "${ORDER_PATH:-/checkout}" --body-file "$ORDER_BODY_FILE" --concurrency "${ORDER_CONCURRENCY:-20}" --requests "${ORDER_REQUESTS:-50}" ${ORDER_TOKEN:+--token "$ORDER_TOKEN"}
else
  echo "Skipped: set ORDER_BODY_FILE to run the order concurrency check."
fi

echo "Stress suite finished."
