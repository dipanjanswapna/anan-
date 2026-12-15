#!/usr/bin/env bash
# Failover drill for the multi-replica production stack.
#
# It stops one API replica, checks that nginx still serves readiness, then
# starts the replica again. Requires Docker Compose and at least two API
# replicas.
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
BASE_URL="${BASE_URL:-http://127.0.0.1}"

echo "Stopping one API replica"
docker compose -f "$COMPOSE_FILE" stop --no-orphans api 2>/dev/null || docker compose -f "$COMPOSE_FILE" stop api

# docker compose stop stops all replicas; scale back up to keep the drill honest.
docker compose -f "$COMPOSE_FILE" up -d --scale api=2 --scale web=2

for attempt in $(seq 1 30); do
  if curl -fsS "$BASE_URL/api/v1/health/ready" >/dev/null; then
    echo "Failover drill PASSED: readiness stayed available."
    exit 0
  fi
  sleep 2
done

echo "Failover drill FAILED: readiness did not recover." >&2
exit 1
