# ANAN production deployment (future)

Status: **not deployed**. ANAN is still in development. This guide prepares a
clean production setup for a future Linux server or cloud host. It creates no
accounts, copies no data, and exposes no secrets.

## Environments stay separate

| Environment | Database | Secrets file | Demo sign-in |
|---|---|---|---|
| Development | `anan_dev` (local) | `apps/api/.env` / dev compose | allowed |
| Staging (future) | its own empty database | its own server-side file | allowed only in staging |
| Production | `anan_prod` (empty at first deploy) | server-only `.env.production` | always off |

Rules:

- Never point a production `DATABASE_URL` at the development database.
- Never copy development demo data into production.
- Never commit `.env.production` or print its values in chat, logs or tickets.
- Use different random secrets for every environment.

## What production runs

- `postgres:16-alpine` — data volume `anan_postgres_prod_data`, no public port.
  For high availability use a managed PostgreSQL service (RDS, Supabase,
  Cloud SQL) or a self-hosted primary/standby pair; one container is not a
  failover setup.
- `api` — NestJS on port 4000, reached only through the `nginx` service.
  Run more than one replica with `docker compose up -d --scale api=N`.
- `web` — Next.js on port 3000, reached only through the `nginx` service.
  Run more than one replica with `docker compose up -d --scale web=M`.
- `nginx` — reverse proxy and load balancer on ports 80/443. It is the only
  service that publishes a host port in this stack. It sends `/api/v1/` to the
  API and `/api/*` plus storefront pages to the web app (see reverse-proxy
  hardening below).
- `migrate` — one-shot job that runs reviewed Prisma migrations once.

The API image no longer migrates on start. This prevents several API copies
from racing to change the schema at the same time.

## Before you start

Run the environment preflight on the secrets file and fix every `ERROR`:

```bash
node scripts/prod-preflight.mjs --file .env.production
```

[Production readiness](production-readiness.md) lists what is proven today, the
backup and restore scripts, the disaster-recovery steps and the load-test plan.

## Prepare the server (later, when you choose hosting)

1. Install Docker Engine + Compose plugin on a Linux server.
2. Clone the repository at the release tag or commit.
3. Create the production secrets file **on the server only**:

   ```bash
   cp .env.production.example .env.production
   chmod 600 .env.production
   ```

4. Fill every `REQUIRED` value with a new long random secret:
   `POSTGRES_PASSWORD`, `OTP_HASH_SECRET` (32+ characters) and
   `COURIER_CREDENTIAL_SECRET` (32+ characters). Set `CORS_ORIGINS` and the
   public URL variables to your real domain. Add provider keys only when ready
   (BulkSMSBD for OTP SMS, SSLCommerz, MFS webhook, courier fallbacks).
5. Create the empty production database by starting PostgreSQL:

   ```bash
   docker compose -f docker-compose.prod.yml up -d postgres
   ```

   The database starts empty. Do not import or copy development data.

6. Apply reviewed migrations **once**:

   ```bash
   docker compose -f docker-compose.prod.yml --profile migrate up migrate
   docker compose -f docker-compose.prod.yml --profile migrate run --rm migrate ./node_modules/.bin/prisma migrate status
   ```

   Never use `prisma db push` in production. A failed migration stops the
   deploy; fix forward with a new migration (see
   [migration workflow](../database/migration-workflow.md)).

7. Back up before the first start, then start the app:

   ```bash
   docker compose -f docker-compose.prod.yml exec postgres pg_dump \
     -U "$POSTGRES_USER" -d "$POSTGRES_DB" > backup-before-first-start.sql
   docker compose -f docker-compose.prod.yml up -d --build
   ```

8. Verify:

   ```bash
   curl -fsS http://127.0.0.1/api/v1/health/ready
   curl -fsS http://127.0.0.1/
   curl -sI http://127.0.0.1/ | grep -iE 'content-security-policy|x-content-type-options|x-frame-options|referrer-policy|permissions-policy|strict-transport-security'
   curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Origin: https://evil.example' -H 'Content-Type: application/json' --data '{}' http://127.0.0.1/api/auth/demo
   docker compose -f docker-compose.prod.yml ps
   ```

   The header check must list all six headers; the cross-origin POST must return
   `403` from the Next.js API guard, not `200`/`404` from the wrong service.

9. Put a reverse proxy (Caddy or Nginx) with HTTPS in front of the nginx service.
   The in-repo nginx config listens on port 80 only and relies on this outer
   proxy for TLS. Set `ANAN_TRUSTED_ORIGINS` to the public origin so cookie
   writes work behind the proxy, and set `AUTH_TRUSTED_PROXY_CIDRS` /
   `AUTH_TRUSTED_PROXY_HOPS` for the API if rate-limit client IPs must come
   from `X-Forwarded-For`.

### Reverse-proxy hardening (2026-12-15)

- `/api/v1/*` goes to the NestJS API; `/api/*` goes to the Next.js route
  handlers (cookie/session bridge, checkout/payment proxies, admin/seller
  proxies, Admin assistant); `/*` goes to the Next.js storefront.
- Direct product-image stream routes (`/api/admin/products/<id>/images/direct/stream`
  and `/api/seller/products/<id>/images/direct/stream`) allow up to 12 MB at
  the proxy and pass the body as a stream; the API still enforces its 10 MB
  image cap. Other `/api/` bodies cap at 1 MB.
- Next.js sends CSP, HSTS, `nosniff`, frame, referrer and permissions headers on
  every response. The Next middleware rejects cross-origin `/api/*` mutations
  and oversized Content-Length before any route handler reads the body; the
  public `/api/payments/mfs/webhook` forwarder is exempt because the API
  validates its shared secret.
- `deploy/nginx/nginx.conf` disables server-token output and defaults request
  bodies to 1 MB.

## First admin account (later, one-time)

Production starts with **no** admin account and compose never creates one.
When you are ready:

1. On the server only, set `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`
   (long, private) and `ALLOW_INITIAL_ADMIN_SEED=true` in `.env.production`.
2. Run the one-time seed inside the API container (see
   [admin provisioning](../authentication/admin-provisioning.md)).
3. Remove those three values again. The seed is idempotent and never resets
   an existing password.

Never create production credentials in chat or commit them.

## High availability topology (built, not proven)

The production Compose file now keeps one process from taking down the whole
stack on its own:

- `api` and `web` publish no host port. The `nginx` service load-balances
  across every replica of each service (`least_conn`, passive health checks,
  retry on 502/503/504). Scale with `docker compose up -d --scale api=N --scale web=M`.
- Each replica stops with a 30 second grace period so in-flight requests can
  finish before the container exits.
- `OUTBOX_DISPATCHER_ENABLED` and the seller-order expiry scheduler already
  use PostgreSQL advisory locks, so more than one API replica does not run the
  same sweep twice.
- The global API rate limit stays per replica by design (KI-075). With N
  replicas one IP can send up to N times the configured limit; the
  authentication-action limits stay shared in PostgreSQL.

What this does **not** solve:

- PostgreSQL is still a single container in `docker-compose.prod.yml`. For a
  database that survives host failure, use a managed PostgreSQL service or a
  self-hosted primary/standby pair with tested failover, and point
  `DATABASE_URL` at it.
- One host still runs every replica. For host-level failover, run the same
  stack on more than one host behind a DNS or cloud load balancer.
- Nginx is a single process here. Run it on more than one host, or replace it
  with a cloud load balancer, for proxy-level failover.
- No load test has measured the multi-replica stack (KI-002).

## Ongoing rules

- Back up the `anan_postgres_prod_data` volume before every deploy and test
  restores regularly.
- Rotate any secret that was ever printed or shared.
- Deploy tagged commits only. Record the tag, applied migrations and backup
  time in the release ticket (see [release process](release-process.md)).
- Keep development, staging and production on different databases, different
  secret files and different domains. Demo sign-in stays off in production
  (`ANAN_DEMO_LOGIN=false` in both API and web services).

## Singapore cloud setup (staging first, then production)

Chosen shape: **Vercel** (web) + **Render Singapore** (API) + **Supabase
PostgreSQL, Singapore (`ap-southeast-1`)** (database) + **Cloudflare R2**
(media) + **GitHub Actions** (CI). Start on free tiers; add a custom domain
later. Do not deploy production until staging passes the checks below.

### 1. Supabase (database)

- Create the project in **ap-southeast-1**. Free limits at time of writing:
  500 MB database quota, 2 GB disk, project pauses after a week idle.
- Use two URLs:
  - `DATABASE_URL`: the Supavisor **transaction pooler** URL with
    `?pgbouncer=true` (port 6543). This is what the running API uses.
  - `DIRECT_URL`: the session/direct URL (port 5432) used only for
    `prisma migrate deploy`. Migrations must not run through transaction
    pooling. If the direct host is IPv6-only in your account, use the
    session pooler URL (port 5432) as `DIRECT_URL`.
- `apps/api/prisma/schema.prisma` reads both URLs: Prisma Client uses
  `DATABASE_URL` at runtime, and `prisma migrate deploy` / `migrate status`
  automatically use `DIRECT_URL`, so migrations never go through transaction
  pooling.
- The app validates `DATABASE_URL` itself; without it in production the API
  refuses to start.

Run migrations from CI or a one-off job (never on every boot):

```bash
pnpm --filter @anan/api exec prisma migrate deploy
```

For older scripts or one-off shells that only set `DATABASE_URL`, you can still
override explicitly: `DATABASE_URL="$DIRECT_URL" pnpm --filter @anan/api exec prisma migrate deploy`.

### 2. Cloudflare R2 (media)

Social Studio uploads already speak S3 SigV4. Point the same service at R2
with an endpoint override (region `auto`):

```text
AWS_REGION=auto
AWS_S3_BUCKET=<your R2 bucket>
AWS_ACCESS_KEY_ID=<R2 access key>
AWS_SECRET_ACCESS_KEY=<R2 secret>
S3_ENDPOINT_URL=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
MEDIA_PUBLIC_BASE_URL=<public bucket base URL, e.g. the R2 public URL or a CDN domain>
```

R2 free tier at time of writing: 10 GB-month storage, 1M Class A and 10M
Class B requests/month, free egress. Direct browser uploads are
endpoint-style (`https://<account>.r2.cloudflarestorage.com/<bucket>/<key>`);
the code handles both AWS virtual-hosted style and this endpoint style.

Product photos uploaded through the local `.media` driver are
development-only: Render's free service has no persistent disk, so
production media must use R2.

### 3. Render (API, Singapore)

`render.yaml` at the repo root defines the service:

- Region `singapore`, plan `free` for staging. A free service spins down
  after ~15 minutes idle and takes about a minute to wake; instance is
  0.1 CPU / 512 MB RAM with no persistent disk.
- Build: `corepack enable && pnpm install --frozen-lockfile && pnpm --filter @anan/api build`
- Start: `pnpm --filter @anan/api start`; health check `/api/v1/health/ready`.
- Set every secret in the Render dashboard (never in git): `DATABASE_URL`,
  `DIRECT_URL`, `OTP_HASH_SECRET` (32+ chars), `OTP_PROVIDER=bulksmsbd`,
  `BULKSMSBD_API_KEY`, `BULKSMSBD_SENDER_ID`, R2 values above,
  `ANAN_TRUSTED_ORIGINS` / `ANAN_APP_ORIGIN` (the Vercel origin),
  `ANAN_PUBLIC_WEB_URL`, `ANAN_PUBLIC_API_URL`, courier/payment keys as
  needed. `ALLOW_INITIAL_ADMIN_SEED=true` only for the one bootstrap run.

Free-tier request quotas are workspace-wide and change; recheck before
launch and budget by outbound bandwidth (API responses count).

### 3b. Python admin tools service (Render, Singapore)

`render.yaml` also defines `anan-admin-tools` (`services/anan-admin-tools`):

- Runtime `python`, plan `free`, health check `/health/live` (public, no data).
- Build `pip install -r requirements.txt`; start `uvicorn app:app --host 0.0.0.0 --port $PORT`.
- `ANAN_ADMIN_TOOLS_TOKEN` is a shared secret. The same value must be set as
  `ANAN_ADMIN_TOOLS_TOKEN` on `anan-api`, and `anan-api` needs
  `ANAN_ADMIN_TOOLS_URL=https://anan-admin-tools.onrender.com`.
- AI image moderation: `ANAN_VISION_PROVIDER=cloudflare`,
  `ANAN_CLOUDFLARE_ACCOUNT_ID`, `ANAN_CLOUDFLARE_API_TOKEN` (Workers AI Read),
  `ANAN_VISION_MODEL=@cf/qwen/qwen3.8-27b` (Meta Llama vision models need a
  one-time license agreement first). Moderation returns
  503 until these are set; it is advisory only and never approves a product.
- Background image jobs: `REDIS_URL` from a Render Key Value (Redis) instance.
  Without `REDIS_URL` the service falls back to an in-memory queue that serves
  one process only and loses queued jobs on restart. `/health/live` reports
  `queueBackend` as `redis` or `memory`.
- The Python service never gets `DATABASE_URL`; NestJS sends product data in
token-authenticated internal requests.

### 4. Vercel (web)

`apps/web/vercel.json` pins the framework, build command and the Singapore
region (`sin1`). In the Vercel project set:

- Root Directory: `apps/web` is not required because the build command is
  scoped; keep the repo root and let `vercel.json` drive the build.
- Environment: `ANAN_API_URL` (Render public URL + `/api/v1`),
  `ANAN_TRUSTED_ORIGINS` and `ANAN_APP_ORIGIN` (your Vercel origin — the
  cookie write needs the exact browser origin), `NEXT_PUBLIC_SITE_URL`.
- Hobby limits at time of writing: 100 GB/month fast data transfer, no
  monthly build-minute pool (45 minutes per deployment). Custom domain can
  be attached later; until then the `*.vercel.app` origin works.

### 5. Staging acceptance checks (before production)

1. Migrations deploy cleanly on the empty Supabase database.
2. `GET /api/v1/health/ready` returns ready after the Render wake-up.
3. Storefront loads on Vercel; add-to-cart and COD checkout work end to end.
4. SMS OTP arrives from BulkSMSBD (test number only).
5. A product image uploads to R2 and is served from `MEDIA_PUBLIC_BASE_URL`.
6. `pnpm admin:bootstrap` creates the first super admin on staging; a second
   run is refused; admin password sign-in asks for the mobile code.
7. Demo sign-in returns 404 in production mode.

Only after staging passes: repeat with production projects, fresh secrets
everywhere, and run the production bootstrap once on the server. Never run
the bootstrap in CI, during development, or against the staging database.
