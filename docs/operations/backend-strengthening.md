# Backend strengthening + smart operation (2027-01-03)

## Already in place (verified in code)
- Helmet headers, strict credentialed CORS (wildcard refused at boot),
  request body limits + upload concurrency cap, API rate limiting,
  DTO validation pipe, session revocation checks on writes, audit logs,
  outbox + recovery jobs + incidents with admin pages, worker advisory
  locks, graceful worker shutdown, Sentry hook, health live/ready.
- Money/permission shared utils: `finance/money-invariants.ts`,
  `stores/staff-rules.ts`; server-side authz incl. shop staff membership.

## Added in this phase
- `x-request-id` on every API response (log/incident correlation).
- `GET /api/v1/health/deep`: DB latency, open incidents, pending recovery
  jobs, media driver — no secrets.
- Indexes for new hot paths: delivery confirmation queue
  (status, courierDeliveredAt), staff invites (storeId, status),
  canned replies (sellerId), existing SellerOrder/Order indexes kept.
- Daily reconciliation + auto-confirm + loyalty-expiry workers with
  deduped admin alerts; dead-letter via recovery jobs/incidents admin UI.

## Honest Render free-tier limits
- Free web service sleeps when idle: first request cold-starts (tens of
  seconds); in-process workers only run while the instance is awake, so
  daily jobs are best-effort, not guaranteed-time. Single instance: no
  horizontal scale, advisory locks still protect correctness.
- Local-disk media is lost on redeploy unless object storage env is set
  (health/ready reports `local_only_degraded`).
- Paid-tier needs before real scale: always-on API instance(s), managed
  Postgres with PITR backups, Redis/queue for jobs+rate limits, CDN +
  object storage for media, separate worker service, log/metrics drain.
  No fake scale claim is made for the free tier.

## Backup / migration safety
- Migrations append-only, replayed on empty Postgres in CI with drift
  check (`migrate diff --exit-code`); backup/restore drill job in CI.
- Restore drill: restore latest backup to a scratch DB, run
  `prisma migrate status`, boot API against it, check /health/deep.
