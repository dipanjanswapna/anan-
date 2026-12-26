# Uptime monitoring — Better Stack

Status: **live**. Two Better Stack uptime monitors check the deployed ANAN
services from outside, and a repo script keeps the monitor definitions
repeatable from environment variables.

## Live monitors

| Monitor | Better Stack id | URL | Type | Every | Confirms after |
|---|---|---|---|---|---|
| ANAN Web — Homepage | `5442378` | `https://anan-web.vercel.app/` | HTTP 2xx status | 180 s | 120 s |
| ANAN API — Readiness | `5443495` | `https://anan-api.onrender.com/api/v1/health/ready` | Keyword `"database":"ok"` | 300 s | 120 s |

Regions: web checks from `eu`, `us`, `as`, `au`; API checks from `as`, `eu`,
`us`. Recovery period is 180 s on both. Email alerts are on and check the
status from all regions. Both monitors run in the team `Your team` (`t656516`).

The readiness monitor is a keyword check, not only a status check: the API
returns `503` and `"database":"unavailable"` when PostgreSQL is down, so a
database outage opens an incident even when the process is alive.

## Dynamic sync

`scripts/better-stack-uptime.mjs` builds the same two monitors from
`ANAN_PUBLIC_WEB_URL` and `ANAN_PUBLIC_API_URL`, lists the team's existing
monitors, matches each by URL or name, then creates the missing ones and
sends only the fields that differ. Run it after a URL change or on a new
Better Stack account:

```bash
BETTER_STACK_API_TOKEN=... node scripts/better-stack-uptime.mjs
UPTIME_DRY_RUN=true BETTER_STACK_API_TOKEN=... node scripts/better-stack-uptime.mjs
```

Environment:

| Variable | Default | Purpose |
|---|---|---|
| `BETTER_STACK_API_TOKEN` | — (required) | Better Stack Uptime API token, sent as `Authorization: Bearer` |
| `BETTER_STACK_API_URL` | `https://uptime.betterstack.com/api/v2` | Uptime API base URL |
| `ANAN_PUBLIC_WEB_URL` | `https://anan-web.vercel.app` | Storefront origin |
| `ANAN_PUBLIC_API_URL` | `https://anan-api.onrender.com/api/v1` | Public API base |
| `UPTIME_DRY_RUN` | off | `true` prints the plan and writes nothing |

The token stays in the environment and is never stored in the repository.

## Notes and limits

- Render free instances sleep after 15 minutes idle. The 300 s API check keeps
  the API awake and absorbs a cold start (60 s request timeout, 120 s
  confirmation).
- Alerts go to the Better Stack account email only. SMS, phone call and push
  are off; a shared on-call escalation policy is not configured yet.
- There is no public status page yet.
- Sentry error tracking is separate; see
  [sentry.md](sentry.md).

## Incident log

- **2026-12-26 23:02–23:06 GMT+6 (17:02–17:06 UTC):** `ANAN Web — Homepage`
  (monitor `5442378`) timed out at 30s with no headers from Australia, North
  America and Europe. The site owner acknowledged and resolved the monitor.
  Root cause in code: the homepage `getJson` helper and 14 other server-side
  fetches had no timeout, so a slow Render API could stall SSR past the 30s
  limit. Fix: `apps/web/src/lib/server-fetch.ts` (`AbortSignal.timeout(8000)`)
  applied to those fetches (KI-111). Local verification: with a 30s-stalling
  API, the homepage returned HTTP 200 in 16.2s. Post-deploy monitor recovery
  and Vercel logs still need confirmation.

## Evidence

- Script tests: `node --test scripts/better-stack-uptime.test.mjs` (6 cases).
- Live check: both monitors exist in the Better Stack team and report `up`
  after the first checks.
