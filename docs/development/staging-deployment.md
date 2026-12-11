# Staging deployment (Singapore, free tier)

Status: **prepared, not deployed**. Staging needs your own accounts (Vercel,
Render, Supabase, Cloudflare). This guide lists every step in order. It creates
no accounts and holds no secrets.

Staging exists to prove the production path with **separate** resources:

| Resource | Staging | Production |
|---|---|---|
| Web | its own Vercel project | its own Vercel project |
| API | Render service `anan-api-staging` (`render.staging.yaml`) | Render service `anan-api` (`render.yaml`) |
| Database | its own Supabase project (`ap-southeast-1`) | its own Supabase project |
| Media | its own R2 bucket (`anan-staging`) | its own R2 bucket |
| Demo sign-in | allowed (`ANAN_DEMO_LOGIN=true`) | off |

Never point staging at the production database or bucket. Never copy real
customer data into staging.

## 1. Create the resources

1. **Supabase**: new project in `ap-southeast-1`. Copy two URLs:
   - `DATABASE_URL`: transaction pooler (port 6543) with `?pgbouncer=true`.
   - `DIRECT_URL`: session/direct URL (port 5432). Migrations use this one.
2. **Cloudflare R2**: new bucket `anan-staging`, an API token with object
   read/write, and a public base URL (R2 public URL or a custom domain).
3. **Render**: New → Blueprint → select this repository → path
   `render.staging.yaml`. Set the environment variables from the table below in
   the Render dashboard.
4. **Vercel**: new project for the same repository. `apps/web/vercel.json`
   already pins the framework, build command and region `sin1`. Set
   `ANAN_API_URL` to the Render staging URL plus `/api/v1`, and the cookie
   origin variables to the Vercel staging origin.

## 2. Staging environment variables (Render)

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` (production-grade validation) |
| `ANAN_DEMO_LOGIN` | `true` (staging only; production leaves it off) |
| `DATABASE_URL` | Supabase transaction pooler URL |
| `DIRECT_URL` | Supabase direct/session URL |
| `OTP_HASH_SECRET` | new random value, 32+ characters |
| `OTP_PROVIDER` | `bulksmsbd` (or `mock` while there is no SMS key — staging only) |
| `BULKSMSBD_API_KEY`, `BULKSMSBD_SENDER_ID` | from the BulkSMSBD panel |
| `AWS_REGION` | `auto` for R2 |
| `AWS_S3_BUCKET` | `anan-staging` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | R2 token |
| `S3_ENDPOINT_URL` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `MEDIA_PUBLIC_BASE_URL` | the R2 public base URL |
| `ANAN_TRUSTED_ORIGINS`, `ANAN_APP_ORIGIN` | the Vercel staging origin |
| `ANAN_PUBLIC_WEB_URL`, `ANAN_PUBLIC_API_URL` | the staging public origins |
| `ALLOW_INITIAL_ADMIN_SEED` | unset normally; `true` only for the one bootstrap run |

`render.staging.yaml` already sets `NODE_ENV=production`,
`ANAN_DEMO_LOGIN=true` and the loyalty expiry window. Secrets stay in the
dashboard.

## 3. Apply migrations once

Run from a machine with the repository and `DIRECT_URL`:

```bash
DATABASE_URL="$DIRECT_URL" pnpm --filter @anan/api exec prisma migrate deploy
DATABASE_URL="$DIRECT_URL" pnpm --filter @anan/api exec prisma migrate status
```

Never use `prisma db push`. A failed migration stops here; fix forward with a
new migration.

## 4. First staging admin

On Render (Render Shell) with the staging database:

```bash
pnpm --filter @anan/api admin:bootstrap
```

The command refuses to run without `ALLOW_INITIAL_ADMIN_SEED=true`, a verified
phone and email, and a production database. Remove the flag after the run. A
second run is refused. Sign in at `/admin/login` and complete the mobile code.

## 5. Acceptance smoke

```bash
API_URL=https://<staging-api-host>/api/v1 pnpm --filter @anan/api staging:smoke
```

The script waits for a sleeping free instance, then checks `health/ready`,
`health/live`, the public platform read, and that demo sign-in is 404 when
`EXPECT_DEMO_DISABLED=true` (production parity). Run it a second time with
`EXPECT_DEMO_DISABLED=false` because staging intentionally allows demo accounts.

Then check by hand:

1. Storefront loads on Vercel; add to cart; COD checkout works end to end.
2. OTP SMS arrives (test number only) and sign-in succeeds.
3. A product image uploads to R2 and is served from `MEDIA_PUBLIC_BASE_URL`.
4. Admin sign-in, `/admin/payments-review` and `/admin/membership` load.
5. Loyalty: a delivered seller order earns points once; checkout redeems them;
   cancelling before acceptance returns the spent points.
6. Outbox: `GET /api/v1/admin/outbox/stats` shows no new `DEAD_LETTER` rows
   after a payment and a delivery. `PAYMENT_CONFIRMED` now has a handler.

## 6. Staging rules

- Staging data is disposable. Recreates are fine; production data is not.
- After every new migration, redeploy Render and rerun the smoke script.
- Record the commit SHA and the migration count in the release ticket.
- Production goes live only after every check above passes on staging.
