# Authentication rate limiting

Distributed limits for the anonymous OTP and demo sign-in endpoints. Counters live
in PostgreSQL, so every API replica shares them; no Redis, no in-process counters.

## Policy (initial values, all configurable)

| Scope | Subject | Default limit | Window | Env var |
|---|---|---|---|---|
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
with a unique index on `(scope, subjectKey, windowStart)`. Each request runs one
statement:

```sql
INSERT INTO "AuthRateLimitBucket" (...) VALUES (...)
ON CONFLICT ("scope", "subjectKey", "windowStart")
DO UPDATE SET "count" = "AuthRateLimitBucket"."count" + 1, "updatedAt" = now()
RETURNING "count";
```

The increment and the read are the same statement, so concurrent requests and
multiple replicas cannot lose increments. Windows are aligned to absolute time
(`floor(now / window) * window`), so replicas agree on bucket boundaries without
coordination.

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
- Edge-level (WAF/CDN) limits are still recommended in front of the application
  limits for volumetric attacks.
