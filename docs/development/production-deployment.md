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
- `api` — NestJS on port 4000, binds to `127.0.0.1` only (put HTTPS in front).
- `web` — Next.js on port 3000 (`WEB_BIND`, default `0.0.0.0:3000`).
- `migrate` — one-shot job that runs reviewed Prisma migrations once.

The API image no longer migrates on start. This prevents several API copies
from racing to change the schema at the same time.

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
   curl -fsS http://127.0.0.1:4000/api/v1/health/ready
   curl -fsS http://127.0.0.1:3000/
   docker compose -f docker-compose.prod.yml ps
   ```

9. Put a reverse proxy (Caddy or Nginx) with HTTPS in front of the web port.
   Set `ANAN_TRUSTED_ORIGINS` to the public origin so cookie writes work
   behind the proxy, and set `AUTH_TRUSTED_PROXY_CIDRS` / `AUTH_TRUSTED_PROXY_HOPS`
   for the API if rate-limit client IPs must come from `X-Forwarded-For`.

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

## Ongoing rules

- Back up the `anan_postgres_prod_data` volume before every deploy and test
  restores regularly.
- Rotate any secret that was ever printed or shared.
- Deploy tagged commits only. Record the tag, applied migrations and backup
  time in the release ticket (see [release process](release-process.md)).
- Keep development, staging and production on different databases, different
  secret files and different domains. Demo sign-in stays off in production
  (`ANAN_DEMO_LOGIN=false` in both API and web services).
