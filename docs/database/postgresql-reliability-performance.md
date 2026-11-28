# ANAN PostgreSQL reliability, performance and operations standard

**Scope:** PostgreSQL 16 + Prisma 6. This is an engineering baseline, not a claim that production infrastructure or backups are already provisioned.

## 1. Query performance

### Indexes added for observed access patterns

- Seller product dashboard: filter by `sellerId`, optionally by `status`, and sort by `updatedAt DESC` with a stable `id` tie-breaker.
- Social public feed: filter by `status = PUBLISHED`, sort by `createdAt DESC, id DESC`.
- Creator profile feed: filter by `creatorProfileId` and `status`, sort by `createdAt DESC, id DESC`.

The corresponding indexes are declared in `apps/api/prisma/schema.prisma` and created by the `20261129100000_query_performance_indexes` migration. This early-stage migration uses ordinary PostgreSQL `CREATE INDEX` statements because Prisma applies migration SQL transactionally; `CREATE INDEX CONCURRENTLY` cannot run inside that transaction. For a future large, live table, use a separately planned non-transactional index deployment (outside the ordinary Prisma migration transaction) with an explicit failure/retry procedure. The indexes are deliberately limited to query patterns observed in the service code. Do not add indexes speculatively: every index consumes storage and increases insert/update/delete work.

### Performance review procedure

1. Capture representative SQL and parameters from a staging-like dataset; never copy production customer data into CI.
2. Run `EXPLAIN (ANALYZE, BUFFERS)` on read-only representative queries in staging. `ANALYZE` executes the query, so do not use it casually against expensive production queries.
3. Compare estimated vs actual rows, buffer reads, sort spills, sequential scans and execution time.
4. Use `pg_stat_statements` on managed PostgreSQL to identify high-total-time and high-mean-time statements. Keep query logging parameter-safe; do not log OTPs, tokens, addresses or customer payloads.
5. Recheck index usage and write overhead after realistic traffic. Remove redundant indexes only through a reviewed migration.

Do not partition tables or introduce Redis/cache until measurements show the need. For very large feeds, consider a dedicated feed read model only after measuring the current indexed query.

## 2. Connection management

- Use a bounded connection budget across every API replica, background worker and migration job. Total possible application connections must remain below the database connection budget, leaving capacity for administration and failover.
- Do not multiply Prisma's default connection pool by simply increasing replicas. Set and load-test an explicit `connection_limit` appropriate to the selected database tier.
- For many API replicas, use a managed connection pooler (for example PgBouncer or the cloud provider's pooler) and follow Prisma's version-specific pooling guidance. Use a direct database connection for schema migrations where the provider requires it.
- Keep migration execution to one controlled deployment job; application replicas must not race to deploy schema changes.
- Add load tests before increasing concurrency. Watch connection saturation, pool wait time, CPU, memory, I/O latency and lock waits.

## 3. Data integrity

- Keep unique constraints for identity, idempotency and social relationships at the database layer.
- Keep money in integer paisa / `BigInt`; never use floating-point currency arithmetic.
- Keep checkout, stock deduction/restoration and order state transitions transactional. Use bounded retries for serialization conflicts and make external side effects idempotent/outbox-driven.
- Validate quantity, stock and monetary invariants in DTOs and transaction logic. Add database CHECK constraints only with a reviewed SQL migration and a preflight scan proving existing rows satisfy them; Prisma's schema model does not express every PostgreSQL constraint.
- Do not use cascading deletes for financial/order/audit history. Preserve records and use explicit lifecycle states.

## 4. Backups and disaster recovery

Production should use a managed PostgreSQL service with:
- automated encrypted backups and point-in-time recovery (PITR);
- multi-zone/high-availability failover where the chosen tier supports it;
- backup retention selected from legal/business requirements;
- periodic restore drills into an isolated instance;
- alerts for failed backups, low storage, replication lag and failed failover.

Initial operational targets to approve before launch (not current guarantees):
- **RPO:** 15 minutes or better using PITR.
- **RTO:** 2 hours or better for a documented restore/failover path.

A backup is not proven until a restore has succeeded and application smoke tests have passed. Keep backup credentials and encryption keys outside the application repository.

## 5. Security and operations

- Never expose PostgreSQL port 5432 publicly. Restrict ingress to the API, migration runner and approved admin network.
- Use separate least-privilege runtime and migration roles. Runtime role should not own the database or have DDL privileges.
- Require TLS for remote database connections; rotate credentials and store them in the deployment secret manager.
- Enable managed storage encryption and encrypted backups.
- Keep production secrets out of `.env.example`, Compose defaults, GitHub logs and screenshots.
- Monitor database availability, replication/failover, CPU, memory, storage, connections, deadlocks, long transactions, lock waits, slow queries and backup age.
- Set alert thresholds from the actual database tier and baseline load; do not copy arbitrary fixed thresholds.

## 6. Release gates

Before production:
1. PostgreSQL 16 migration replay passes on an empty disposable database.
2. Existing-environment migration adoption is rehearsed on a restored backup.
3. Schema changes have rollback/forward-fix plans and independent review.
4. Query plans are reviewed with realistic data volumes.
5. Connection budget and load test are approved.
6. Backup restore drill and monitoring alerts are demonstrated.
7. No production DB is modified by local Compose startup or by application replicas.

## Current implementation boundary

The repository includes a local PostgreSQL Compose service and a CI-only disposable PostgreSQL migration test. This does **not** provision managed production PostgreSQL, PITR, HA, pooler, monitoring, backup retention or a restore drill. Those require infrastructure configuration and credentials in the deployment environment; never claim them as enabled until verified there.


## 1A. Database-enforced marketplace invariants

Migration `20261129110000_data_integrity_checks` adds and validates PostgreSQL CHECK constraints for:

- non-negative product price, optional compare-at price and stock;
- positive cart quantity;
- non-negative order and seller-order amounts;
- positive order-item quantity and non-negative unit price/line total, with line total equal to quantity × unit price;
- product image size greater than zero and no more than 10 MiB;
- non-negative OTP attempt count and social rate-limit count.

Each constraint is added as `NOT VALID` and then explicitly validated. This makes PostgreSQL enforce it for new writes immediately while checking existing rows before the migration completes. On a populated environment, a violation intentionally fails the migration rather than silently accepting inconsistent records. Investigate and reconcile invalid records through a reviewed data repair before retrying; do not drop the constraint or bypass migration history.

CI now asserts that all ten named constraints exist and are validated after a fresh PostgreSQL migration replay. Prisma's schema language does not express these PostgreSQL CHECK constraints; the SQL migration is the authoritative source for them. Keep the names and the CI assertion synchronized when changing this set.

These checks complement, not replace, API validation and transactional business logic. In particular, they do not prove that order totals match the sum of all order items or that stock changes are correct across concurrent transactions; those require transaction-level tests and reconciliation jobs.


## 7. Migration authoring and history policy

- Treat every migration that has reached a shared environment as immutable. Fix forward with a new migration; never edit an applied SQL file to make a later deployment pass.
- Keep each migration focused and review its generated SQL. Avoid mixing schema changes, large backfills and unrelated indexes in one release.
- Use an expand/contract rollout for changes that need application compatibility: add nullable/new structures first, deploy code that can read both shapes, backfill in bounded batches, switch reads/writes, then remove obsolete structures in a later release.
- Large-table index creation needs a separately designed non-transactional operation when lock duration matters. Prisma's normal migration transaction cannot execute `CREATE INDEX CONCURRENTLY`; do not add it to a normal migration without configuring and testing an explicit non-transactional migration process.
- Avoid long table rewrites and unbounded backfills during peak traffic. Set lock and statement timeouts for controlled production migration jobs, monitor blockers, and have a cancellation/forward-fix plan.
- Run migrations once per release using a dedicated migration identity. The runtime API identity should not have schema-owner privileges.
- Test both an empty-database replay and an upgrade from a restored copy of the previous release. Fresh replay alone does not prove safe upgrade of a populated database.
- Before release, compare the migration directory with `_prisma_migrations` from every target environment. Investigate failed, rolled-back, missing or checksum-mismatched records; never resolve them by guesswork.
- Keep schema backups, restore logs and migration output as release evidence, but exclude personal data and secrets.


CI also verifies that all four query-pattern indexes are present and marked valid in PostgreSQL's catalog after migration replay. This checks that the indexes were actually created by the migration, not merely declared in the Prisma model.
