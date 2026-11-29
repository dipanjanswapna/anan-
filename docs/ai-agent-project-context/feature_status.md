# AI agent quick status

This is a short orientation, not an independent source of truth. The canonical status is [root feature_status.md](../../feature_status.md); risks are [known_issues.md](../../known_issues.md); rules are [agents.md](../../agents.md).

## Read before coding

1. `/agents.md`
2. `/project_spec.md`
3. `/feature_status.md`
4. `/known_issues.md`
5. [Repository map](../architecture/repository-map.md)
6. The owning feature's source, Prisma migration, tests and docs.

## Current implementation snapshot (2026-11-29)

- Next.js storefront with customer, seller and Admin route areas.
- NestJS API modules: auth, catalog, customers, health, sellers and social-studio.
- PostgreSQL/Prisma schema and append-only migration directory.
- FastAPI social media safety worker.
- Membership/loyalty earn and tier dashboard (PR #49), Admin retention segments (PR #50), Admin membership dashboard (PR #51).
- Horizontal runtime hardening (PR #53) merged: PostgreSQL advisory lock for seller-order expiry scheduler and API liveness probe.
- Transactional outbox foundation is proposed in PR #54; not yet merged in this snapshot and no dispatcher exists.

## Evidence discipline

- PR #53 merged as `bf824351cfa64232303cf607d614e022d92848cf`; CI run `46252291265` completed successfully.
- PR #54 is open on branch `feat/durable-outbox-foundation-20261129`; inspect current head/base and exact-head CI before action.
- No production deployment, live AWS/S3 verification, production migration, load test, broad browser E2E or UAT is established by this snapshot.

For detailed feature states and next steps, use the canonical root ledger rather than copying this quick summary into code changes.
