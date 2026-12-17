# Performance and analytics system

In-house, anonymous performance and traffic analytics for the whole web app.
No third-party analytics provider is used and no provider credential is
needed.

## What is collected

| Stream | Source | Stored as |
|---|---|---|
| Storefront page views | `AnalyticsTracker` in the root layout, on route change | Daily counters per `(day, path, referrerHost)`: views and unique visitors |
| Unique visitors | API hashes `day + client IP + user agent` to a 32-char SHA-256 prefix | `AnalyticsVisitorDaily` rows with a unique key per `(day, path, referrerHost, visitorHash)`; the raw IP and user agent are never stored |
| Core Web Vitals | Browser `PerformanceObserver` (LCP, INP, CLS, TTFB, FCP) | Daily counters per `(day, path, metric, rating)`: sample count and sum; rating is computed on the server from the official thresholds |
| API performance | Global `ApiMetricsInterceptor` on every Nest response | Daily counters per `(day, method, route, statusClass)`: request count, total duration, slow count (requests >= 1000 ms) |

`GET /api/v1/health*` appears like any other API route in the counters. The
Admin dashboard ranks routes by request count and shows 5xx rate and slow
requests. No p95 or p99 is stored: the data is an average and a slow count.

## Privacy rules

- Tracking starts only after the visitor accepts the **Analytics** cookie
  category (`lib/cookie-consent.ts`). Rejecting it or changing the choice
  stops tracking immediately through the `anan:cookie-consent` event.
- `Do Not Track` (`navigator.doNotTrack === "1"` / `"yes"`) disables tracking.
- Private paths are refused on both sides: `/admin`, `/seller`, `/api`,
  `/_next` never leave the browser and are rejected by the API too.
- Only the page path is stored: no query string, hash, full referrer URL or
  account id. The referrer is stored as a host name only.
- Path must be a single safe storefront path (leading `/`, max 200 chars, no
  control characters, no `//`). Anything else is refused.
- Metrics live in daily aggregate tables (`PageViewDaily`, `WebVitalDaily`,
  `ApiMetricDaily`) plus the visitor dedupe table. Rows older than
  `ANALYTICS_RETENTION_DAYS` (default 90) are deleted by the API flush.

## API endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/analytics/pageview` | anonymous | Accept `{ path, referrerHost? }`; 202 `{ accepted }` |
| `POST` | `/api/v1/analytics/vitals` | anonymous | Accept `{ path, metric, value }`; rating computed server-side; 202 `{ accepted }` |
| `GET` | `/api/v1/admin/analytics?days=7` | Admin/Staff session (Bearer) | Dashboard payload: traffic, vitals, API timings |

Web same-origin relays live at `apps/web/src/app/api/analytics/pageview`,
`apps/web/src/app/api/analytics/vitals` and `apps/web/src/app/api/admin/analytics`.
The existing middleware same-origin and body-size guard covers every `/api/*`
mutation, and the global API IP limit applies to the anonymous collection
routes.

## Write path and memory bounds

`AnalyticsService` buffers events in `AnalyticsAggregator` (memory maps) and
flushes every `ANALYTICS_FLUSH_INTERVAL_MS` (default 30000 ms) through the
shared `WorkerRunner`, and once more on shutdown. A normal request never waits
for an analytics write. Each stream is capped at 5000 groups and each page
group at 1000 visitor hashes per flush window; events beyond the cap are
dropped instead of growing process memory.

The visitor dedupe insert uses `createMany({ skipDuplicates: true })`, so two
API replicas flushing the same visitor still count it once. The page-view upsert
increments the counters by the number of newly created visitor rows.

## Admin dashboard

`/admin/analytics` (navigation: Platform → Performance & analytics) shows:

- page views and daily unique visitors, range 7 / 30 / 90 days,
- top pages and top external referrers,
- Core Web Vitals: average, sample count, good share and p75 rating per metric,
- API table: route, requests, 5xx rate, slow requests, average duration.

`p75Rating` is Good when at least 75% of samples are good, Needs improvement
when good + needs-improvement reaches 75%, otherwise Poor.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `ANALYTICS_ENABLED` | `true` | `false` turns off collection and flushing |
| `ANALYTICS_FLUSH_INTERVAL_MS` | `30000` | Flush interval (5000–300000 ms) |
| `ANALYTICS_RETENTION_DAYS` | `90` | Daily rows older than this are pruned (7–365) |

## Verification

- API: `analytics.spec.ts` (15 tests) covers input rules, vitals thresholds,
  route normalisation, memory cap, flush aggregation, unique visitors, vitals
  buckets, API timings, retention pruning, visitor hashing, both directions of
  the Admin guard and the interceptor.
- Web: `analytics-client.test.ts` (4 tests) covers path/referrer/consent rules.
- Migration: `apps/api/prisma/migrations/20261217120000_performance_analytics`.
  Apply with `pnpm --filter @anan/api exec prisma migrate deploy` on a real
  database before using the dashboard.
- PostgreSQL 16.2 replay (2026-12-17): 97 migrations applied from an empty
  database; `prisma migrate status` reported up to date; `prisma migrate diff`
  from the database URL and from the migration history with a shadow database
  both reported no difference. The four tables and their indexes exist.
- API runtime on that database: the API reported ready, accepted page views
  and an LCP vital, refused `/admin/secret`, rejected an unknown vital metric
  with 400, flushed rows into all four tables (two views by one visitor counted
  as one visitor), and `GET /admin/analytics?days=7` returned the totals with
  401 without a token and 403 for a customer token.
- Real browser check (2026-12-17, Playwright Chromium headless shell 159, web
  dev server on :3000, API on :4000, PostgreSQL 16.2): no consent decision and
  rejected analytics consent sent 0 analytics requests; clicking `Accept all`
  sent pageview 202 for `/`, navigating to `/categories` sent a second pageview
  202, and `pagehide` sent 3 vitals 202; with Do Not Track on and consent given
  there were 0 calls. Real LCP/FCP/TTFB/INP values were stored with server
  ratings, and `/admin/analytics` showed the totals and vitals table without
  sending a pageview for `/admin/analytics`.
- Not verified yet: two API replicas flushing at the same time, the full
  Playwright suite, Staging, Production.
