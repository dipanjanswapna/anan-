# Production infrastructure: proven and unproven

This page is the honest status of the deployment checklist. It separates three
things that used to be mixed together:

1. **Built** — the file or script exists in the repository.
2. **Proven** — something ran it and the result was seen.
3. **Not proven** — it needs your server, domain or provider account.

No production, staging, DNS, TLS or provider account exists for this
repository. Nothing below that needs one is claimed as working.

## Backup scripts and Prisma URLs

`pg_dump`, `pg_restore` and `psql` are libpq tools. They reject the
`?schema=public` query string that Prisma application URLs carry. It is valid
to copy `DATABASE_URL` from the API environment: the scripts drop the query
string first, so a backup always covers the whole database.

## Status table

| Item | Status | Evidence or next step |
|---|---|---|
| Production Docker config | Built | `docker-compose.prod.yml`: postgres with no public port, one-shot `migrate` profile, API bound to `127.0.0.1:4000`, readiness healthchecks |
| Production environment template | Built | `.env.production.example` (not readable by tools; keep it secret-free) |
| Environment preflight | **Proven** | `node scripts/prod-preflight.mjs --file .env.production`. 8 tests, including refusal of `DATABASE_URL` on `127.0.0.1`, `CORS_ORIGINS=*`, HTTP public URLs and `OTP_PROVIDER=mock` |
| Real domain/DNS | Not proven | Needs your registrar: A/AAAA record for the web host, `api.` subdomain for the API, TTL 300 during cutover |
| HTTPS/SSL | Not proven | Needs a certificate. Caddy/`certbot` in front of `web:3000` and `api:4000`; preflight refuses non-HTTPS public URLs |
| Production PostgreSQL | Not proven | Managed PostgreSQL 16 with `sslmode=require`; `DATABASE_URL` plus `DIRECT_URL` for migrations |
| Staging deployment | Not proven | `render.staging.yaml` and `docs/development/staging-deployment.md`; needs a Render account and its own empty database |
| Production deployment | Not proven | `docs/development/production-deployment.md`; see "First deploy" below |
| Automated backup | Built; script logic tested | `scripts/backup-postgres.sh`: custom-format dump, `.sha256`, refuses a dump under 1 KB, `pg_restore --list` read-back, retention by age. Tested with stub `pg_dump`/`pg_restore` (success, dump failure, checksum). A real `pg_dump` has not run here: no PostgreSQL client binaries are installed in this workspace |
| Backup restore test | Built; first real run is the new CI job | `scripts/backup-restore-test.sh`: restores into a second database, compares 9 table counts plus applied migrations, refuses to overwrite its source. CI job `backup-restore` runs migrate → seed → dump → restore → compare. It has never finished on GitHub yet, so treat it as unproven until its first green run. The script's own logic was tested with stubs: matching counts pass, a differing count exits 1, and pointing the drill at its own source exits 2 |
| Monitoring/alerting | Partial | `scripts/watchdog.mjs` alerts to `WATCHDOG_ALERT_WEBHOOK` and stops after its restart budget; `/admin/platform` shows outbox backlog and dead letters. No external uptime monitor or database metric is configured |
| CDN/object storage | Configuration left | Set `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_ENDPOINT_URL` (R2), `MEDIA_PUBLIC_BASE_URL` (HTTPS). Preflight fails without storage because production has no durable local disk |
| Production SMS | Not proven | `OTP_PROVIDER=bulksmsbd` with `BULKSMSBD_API_KEY` and `BULKSMSBD_SENDER_ID`. One real OTP to one real phone is the proof |
| Payment gateway | Not proven | SSLCommerz sandbox credentials (`SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_LIVE=false`) and one sandbox payment with its IPN |
| Courier providers | Not proven | See `docs/shipping/phase4-courier-verification.md`; needs one merchant account per courier |
| Load testing | Not run | Plan below |
| Disaster recovery | Plan only | RPO/RTO and steps below |

## First deploy, in order

1. `cp .env.production.example .env.production && chmod 600 .env.production`
2. Fill the secrets, then run the preflight **before** any container starts:

   ```bash
   node scripts/prod-preflight.mjs --file .env.production
   ```

   Fix every `ERROR`. A `WARN` is a setting to accept on purpose.
3. Apply migrations once, on the empty database:

   ```bash
   docker compose -f docker-compose.prod.yml --profile migrate up migrate
   ```
4. Start the stack, then take the first backup **before** the first customer:

   ```bash
   DATABASE_URL="postgresql://…" ./scripts/backup-postgres.sh
   ```
5. Prove the backup restores into a scratch database on the same day:

   ```bash
   SOURCE_DATABASE_URL="postgresql://…/anan_prod" \
   DRILL_DATABASE_URL="postgresql://…/anan_restore_drill" \
   ./scripts/backup-restore-test.sh
   ```
6. Create the first admin with a one-time `ALLOW_INITIAL_ADMIN_SEED`, then
   remove that variable and re-run the preflight.

## Backup schedule

| What | How often | Where |
|---|---|---|
| `pg_dump -Fc` + checksum | every 6 hours | `BACKUP_DIR` on a different disk, then copied off the server (S3/R2) |
| Restore drill | weekly, on a scratch database | CI job `backup-restore`, or the same script on the server |
| Uploaded media | bucket versioning or provider replication | S3/R2 |

Crontab example (server time is UTC):

```cron
15 */6 * * * cd /srv/anan && DATABASE_URL="$(grep -m1 '^DATABASE_URL=' .env.production | cut -d= -f2-)" BACKUP_DIR=/srv/backups ./scripts/backup-postgres.sh >> /var/log/anan-backup.log 2>&1
```

Keep at least two weeks of dumps (`BACKUP_RETENTION_DAYS=14`). A backup that has
never been restored is a hope, not a backup: the weekly drill is the proof.

## Disaster recovery

Targets to agree before launch (values are placeholders, not measured):

- **RPO** — 6 hours, matching the backup interval. A shorter RPO needs
  continuous archiving (WAL), which this project does not configure.
- **RTO** — 2 hours: provision the host, restore the dump, run
  `prisma migrate status`, start the stack, point DNS.

Steps, in order:

1. Provision PostgreSQL 16 and a host that can run the compose file.
2. Recreate `.env.production` from the secret store (it is not in git).
3. Restore: `pg_restore --clean --if-exists --no-owner --dbname "$DATABASE_URL" anan-<stamp>.dump`
4. `pnpm --filter @anan/api exec prisma migrate status` — it must report no
   pending migration.
5. Start `migrate` then `api` then `web`; check `/api/v1/health/ready`.
6. Verify by hand: one product page, one checkout with COD, one admin sign-in.
7. Restore media from the bucket or its replica, then point
   `MEDIA_PUBLIC_BASE_URL` at the working endpoint.
8. Write down the real timestamps; that is your measured RPO/RTO.

## Monitoring and alerting

- `scripts/watchdog.mjs` (per host): health poll, restart, webhook alerts,
  restart budget.
- `/admin/platform`: outbox queue age, dead letters, digital review items.
- `/api/v1/health/ready` is the one endpoint an external monitor should poll.
  It reports `status: ready` only when the database answers.
- Not configured: APM traces, database connection/latency metrics, error
  aggregation and an external paging service. Until those exist, an alert
  reaches a webhook, not a person.

## Load test plan (not run)

Run against staging, never production, with the same provider keys disabled:

1. Tool: k6 or `autocannon`. Keep it in the repo next to `scripts/` if adopted.
2. Scenarios: home page, product page, search, add-to-cart, checkout with COD,
   admin order list.
3. Ramp: 10 → 50 → 100 virtual users for 5 minutes each, then hold.
4. Record for each step: p95 latency, requests per second, error rate, database
   connections, CPU and memory of `api` and `web`.
5. Pass criteria to agree before running. A starting point: p95 under 1 s for
   catalogue reads, no 5xx, no connection-pool exhaustion, outbox backlog flat.
6. Re-run after any index or query change; store the numbers with the release.

## What remains yours

DNS, TLS certificates, the hosting account, the managed database, the SMS
sender, the payment merchant account and the courier merchant accounts cannot
be created from this repository. Everything else above is a file plus a command
you can run.
