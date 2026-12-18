# Authentication rate limiting

The API has two layers:

- **Global API middleware** (`api.general.ip` and `api.auth.ip`) counts in each
  API process's memory. It runs on every request, so it makes **no database
  query**. Each replica has its own window; the limit is a coarse flood shield,
  not an account lockout.
- **Authentication actions** (`otp.*`, `password.*`, `admin.login.ip`,
  `demo.signin.ip`) use PostgreSQL counters. These endpoints are low volume and
  need one shared budget across replicas, so a lockout holds on every instance.

Counters for authentication actions live in PostgreSQL, so every API replica
shares them; no Redis.

## Policy (initial values, all configurable)

| Scope | Subject | Default limit | Window | Env var |
|---|---|---|---|---|
| `api.general.ip` | client IP | 200 | 15 min | `API_GENERAL_IP_LIMIT` (per API process, in memory) |
| `api.auth.ip` | client IP | 20 | 15 min | `API_AUTH_IP_LIMIT` (per API process, in memory) |
| `otp.request.ip` | client IP | 10 | 15 min | `AUTH_OTP_REQUEST_IP_LIMIT` |
| OTP request | phone number | 6 | 15 min | `AUTH_OTP_REQUEST_PHONE_LIMIT` |
| OTP request | phone + purpose | 3 | 15 min | `AUTH_OTP_REQUEST_PURPOSE_LIMIT` |
| `otp.verify.ip` | client IP | 20 | 15 min | `AUTH_OTP_VERIFY_IP_LIMIT` |
| OTP challenge | wrong codes | 5 | challenge lifetime | `AUTH_OTP_MAX_ATTEMPTS` |
| `demo.signin.ip` | client IP | 10 | 15 min | `AUTH_DEMO_LOGIN_IP_LIMIT` |
| window size | — | 900000 ms | — | `AUTH_RATE_LIMIT_WINDOW_MS` |
| master switch | — | on | — | `AUTH_RATE_LIMIT_ENABLED` |

`AUTH_RATE_LIMIT_MAX_*` style tuning is intentionally not exposed: the file above
lists every knob the code reads. Values are validated by Joi at boot
(`apps/api/src/app.module.ts`), so an invalid value stops the process instead of
silently disabling a limit.

## How the counter works

`AuthRateLimitBucket` (`scope`, `subjectKey`, `windowStart`, `count`, `expiresAt`)
with a unique index on `(scope, subjectKey, windowStart)`. Each authentication
action check runs **one** statement — there is no separate `SELECT` first:

```sql
INSERT INTO "AuthRateLimitBucket" (...) VALUES (...)
ON CONFLICT ("scope", "subjectKey", "windowStart")
DO UPDATE SET
  "count" = CASE
    WHEN "AuthRateLimitBucket"."count" > $limit THEN "AuthRateLimitBucket"."count"
    ELSE LEAST("AuthRateLimitBucket"."count" + 1, $limit + 1)
  END,
  "updatedAt" = now()
RETURNING "count";
```

The check and the increment are the same statement, so concurrent requests and
multiple replicas cannot lose increments. A spent bucket returns its count
unchanged, so a blocked retry never feeds its own lockout. Windows are aligned to
absolute time (`floor(now / window) * window`), so replicas agree on bucket
boundaries without coordination.

Subject keys are HMAC-SHA256 (`OTP_HASH_SECRET`, with a fixed local fallback), so
the table never stores a raw IP address. Expired windows are pruned when the first
request of a new window lands; the prune is fire-and-forget so it never adds
latency to a sign-in.

Responses: HTTP `429` with `Retry-After: <seconds>` and the generic body
`{"message":"Too many attempts. Please wait a little and try again.","retryAfterSeconds":N}`.
The message never mentions phone numbers, accounts or OTP state.

## Client IP and trusted proxies

The API never trusts `X-Forwarded-For` by default. The client address is:

1. the socket peer, unless
2. `AUTH_TRUSTED_PROXY_HOPS` > 0 **and** `AUTH_TRUSTED_PROXY_CIDRS` is set, and the
   last `hops` addresses of `[X-Forwarded-For…, peer]` all fall inside those CIDRs.

If any trusted hop is outside the declared networks, or the chain is shorter or
malformed, the socket peer wins. Values that are not IP literals are rejected.

Example behind one reverse proxy on `10.0.0.0/8`:

```
AUTH_TRUSTED_PROXY_CIDRS=10.0.0.0/8
AUTH_TRUSTED_PROXY_HOPS=1
```

Misconfigured trust fails closed (limits key on the proxy address, which is
strictly less usable, never more permissive).

### Vercel web proxy deployment (live 2026-12-18)

The web app's Next.js auth proxies call the API server-to-server and do not
forward the browser's address, so the API sees the Vercel egress address for
every visitor. Per-IP limits then act as one shared budget and real customers
can get `429 Too many requests. Please try again later.`. The production API
keeps the flood shield but raises the shared IP budgets:

| Env var | Value | Why |
|---|---|---|
| `API_AUTH_IP_LIMIT` | 2000 | shared Vercel egress flood shield per 15 min |
| `AUTH_OTP_REQUEST_IP_LIMIT` | 1000 | shared IP request budget; per-phone 6 and per-purpose 3 stay strict |
| `AUTH_OTP_VERIFY_IP_LIMIT` | 1000 | shared IP verify budget; 5 wrong codes per challenge stays strict |
| `AUTH_PASSWORD_LOGIN_IP_LIMIT` | 1000 | shared IP failures; per-account 5-failure lockout stays strict |
| `AUTH_PASSWORD_SIGNUP_IP_LIMIT` | 500 | shared IP |
| `AUTH_PASSWORD_RESET_IP_LIMIT` | 500 | shared IP; per-phone OTP limits stay strict |

Per-phone, per-purpose, per-challenge and per-account limits remain the real
abuse controls. If the web proxy later forwards a trustworthy client address
(trusted proxy CIDRs), these raised IP budgets can return to defaults.

## Migration

`apps/api/prisma/migrations/20261201120000_auth_rate_limit_bucket/migration.sql`
creates one new table, two indexes and no changes to existing tables. It is
additive and safe to apply to a live database:

```bash
DATABASE_URL=... npx prisma migrate deploy --schema prisma/schema.prisma
```

## Reproducing the integration tests locally

The integration suites need any PostgreSQL database that has the migrations applied.
They never truncate tables globally; each test owns unique rows.

```bash
cd apps/api
export DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5432/anan_auth_test'
npx prisma migrate deploy --schema prisma/schema.prisma
pnpm test:auth               # unit + proxy-header tests, no database needed
pnpm test:auth:integration   # real PostgreSQL: atomicity, expiry, replicas, 429
```

The rate-limit suite was verified on PostgreSQL 16.16 started from the official
`embedded-postgres-binaries-linux-amd64` archive (a non-root `initdb` + `pg_ctl`
cluster on a loopback port), with all 44 migrations applied to an empty database.

## Monitoring

Every decision emits a structured audit line through `auth-audit.ts`:

- `rate_limit.exceeded` (scope, limit, retryAfterSeconds) — alert when the deny
  rate for `otp.request.ip` jumps, which indicates SMS-bombing or a proxy
  misconfiguration.
- `rate_limit.check` with `reason: counter-unavailable` — the limiter failed open
  because PostgreSQL was unreachable. Alert on any occurrence.

Watch `AuthRateLimitBucket` row count and the `expiresAt` index; the table should
hold roughly (active subjects per window) rows and never grow unbounded.

## Known limitations

- Limits are per IP address, so a large NAT/campus network shares one budget.
  Raise `AUTH_OTP_REQUEST_IP_LIMIT` for such deployments rather than removing the
  limit.
- A database outage fails the limiter open (sign-in must not depend on the
  counter). OTP delivery and session creation still fail closed.
- There is no per-account login throttle yet because the platform has no password
  authentication; add one alongside it.
- The global API limit (`api.general.ip` / `api.auth.ip`) is per API process.
  With N replicas, one IP can send up to N × the limit in one window. That is
  deliberate: it keeps the database out of every ordinary request. Authentication
  action limits stay shared in PostgreSQL.
- Edge-level (WAF/CDN) limits are still recommended in front of the application
  limits for volumetric attacks.

## Load test

The repeatable script `scripts/load/api-rate-limit-load.mjs` (Node built-ins
only) measures requests/second, latency percentiles and status counts against a
running API:

```bash
node scripts/load/api-rate-limit-load.mjs \
  --url http://localhost:4000/api/v1/health/ready --requests 2000 --concurrency 50
```

A real load test against staging with the database attached is still open
(KI-002); the in-process middleware was measured on its own (KI-075).
