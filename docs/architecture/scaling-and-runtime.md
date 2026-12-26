# ANAN runtime and scaling architecture

## Runtime topology

ANAN is a modular monolith with independently deployable web, API and media-processing runtimes:

- **Web:** Next.js storefront and same-origin API proxy. Keep instances stateless; session state is held in the database-backed session records and the browser cookie.
- **API:** NestJS modules for auth, catalog, customers, sellers and Social Studio. The API is stateless apart from PostgreSQL and object storage dependencies and can be run behind a load balancer with multiple replicas.
- **PostgreSQL:** system of record for orders, inventory, accounts, moderation and audit history. Use managed PostgreSQL with automated backups, point-in-time recovery and tested restore procedures for production.
- **Media worker:** isolated service for untrusted image/video processing. Keep it private to the API network; do not expose its processing endpoint publicly.
- **Object storage/CDN:** keep media bytes out of API memory and local container disks. Use private quarantine/original objects and separately approved delivery objects behind a CDN.

The development Compose file (`docker-compose.yml`) is a **local development topology**, not a production deployment manifest. It uses a single PostgreSQL container, development commands and local credentials. A separate future production stack exists in `docker-compose.prod.yml` with an empty `anan_prod` database, server-only secrets and a one-shot migration service; see [production deployment](../development/production-deployment.md). It is prepared only and is not deployed.

## Web proxy timeouts

Next.js route handlers under `apps/web/src/app/api/` forward browser requests to
the NestJS API. Non-streaming handlers use `proxyFetch` from
`apps/web/src/lib/proxy-fetch.ts`, which applies a 30 s timeout by default
(`PROXY_FETCH_TIMEOUT_MS`) and keeps caller options and signals. Existing auth
login/OTP/password routes keep their 75 s timeout for Render cold starts, and
account, payment and session routes keep their explicit 30 s controllers.
Streaming upload/download and SSE routes (chat, media, direct image streams,
seller store upload, CMS/social media) do not use `proxyFetch` because a fixed
timeout would cut off an active transfer. `apps/web/src/lib/api-proxy-timeout.test.ts`
guards this rule.

## Horizontal scaling rules

1. Run multiple web and API replicas behind a reverse proxy/load balancer. Do not use local filesystem state or in-memory sessions as shared application state.
2. Give each API replica an explicit Prisma connection budget through PostgreSQL URL parameters. Total application connections must fit the database connection budget after reserving capacity for migrations, administration and workers. Example URL parameters: `connection_limit=10&pool_timeout=20`. Tune from measured concurrency and database capacity; do not copy the example blindly.
3. For PgBouncer transaction pooling, follow the Prisma version's PgBouncer compatibility guidance and configure the connection URL accordingly. Keep schema migrations on a direct database connection.
4. Keep expensive media processing in the isolated worker, not in API request handlers. Scale worker replicas independently based on queue depth and CPU/memory use when a durable queue is introduced.
5. Keep scheduled jobs safe under multiple API replicas. The seller-order expiry scheduler now acquires a PostgreSQL transaction-scoped advisory lock before claiming and processing a bounded batch. This prevents every API replica from executing the same scheduled sweep concurrently. Work is committed atomically and retried on the next poll after transaction failure.
6. Use idempotency keys and unique database constraints for payment, order, points and notification side effects. Never rely on in-process locks for cross-replica correctness.
7. Set resource requests/limits, autoscaling thresholds, deployment rollout limits and graceful termination windows in the deployment platform. Keep secrets in a secret manager, not Compose files or images.

## Health probes and operations

- `GET /api/v1/health`: process/service response; does not prove database availability.
- `GET /api/v1/health/live`: liveness probe; restart a process only when it cannot serve requests.
- `GET /api/v1/health/ready`: readiness probe; returns unavailable when PostgreSQL cannot execute a simple query. Remove unready instances from load balancing.

Monitor at minimum:

- API request rate, latency percentiles, 4xx/5xx rate and process restarts.
- PostgreSQL connections, CPU, storage, locks, slow queries, replication lag and backup/restore status.
- Seller-order expiry sweep duration, batch size and failures.
- Media worker queue depth, processing duration, failure/quarantine rates and disk usage.
- Object storage errors and CDN origin errors.

Alert on sustained error-rate/latency increases, low database connection headroom, failed backups, growing media backlog and repeated scheduled-job failures. Logs should include request/correlation IDs and avoid access tokens, OTPs, payment secrets and unnecessary personal data.

## Release and migration strategy

- Build immutable web/API/worker images once and promote the same image digest through environments.
- Run Prisma migrations as a single release job before or during a backward-compatible rollout; do not run migrations independently in every API replica.
- Prefer expand-and-contract schema changes: add nullable/new structures, deploy code compatible with old and new schema, backfill in bounded batches, then enforce constraints/remove old structures in a later release.
- Use rolling deployments with readiness checks and graceful shutdown. Keep rollback plans compatible with already-applied migrations.
- Validate backup restoration and disaster-recovery procedures regularly.

## Current gaps before production-scale launch

The repository now includes a production Compose stack with an `nginx` load balancer and multi-replica `api`/`web`, plus backup scripts (`scripts/backup-postgres.sh`, `scripts/backup-restore-test.sh`), a host watchdog (`scripts/watchdog.mjs`) and an operations check (`scripts/ops-check.mjs`) with cron/systemd templates under `deploy/`. It still does not include production Kubernetes/ECS manifests, a configured cloud load balancer, managed database, PgBouncer deployment, distributed cache, durable general-purpose queue/dead-letter workflow, centralized metrics/tracing, an external paging service or a production secrets manager. These require infrastructure/provider choices and credentials. Do not treat a green repository CI run or local Compose startup as proof that production infrastructure is deployed or load-tested.
