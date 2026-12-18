# Error tracking — Sentry

Status: **deployed live** in PR #68 (`bcd2ecb`): Render deploy
`dep-dcim0td9fdbs73cbco1g` and Vercel deployment
`dpl_8vBx2LtweqMKkmqjXrT9svqU4Qrn` serve the Sentry build. A post-deploy
production error event has not been observed yet.

## Projects

| Sentry project | Used by | DSN env vars |
|---|---|---|
| `anan-web` (org `anan-49`) | Next.js web (browser + Node server) | `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_DSN` on Vercel |
| `anan-api` (org `anan-49`) | NestJS API on Render | `SENTRY_DSN` on Render |

`SENTRY_ENVIRONMENT=production` is set on both hosts. Traces and replays are
off (`tracesSampleRate: 0`, `replays*SampleRate: 0`); `SENTRY_TRACES_SAMPLE_RATE`
can raise API tracing later (0–1).

## Dynamic switching

Nothing is hardcoded: when the DSN env var is empty, the SDK is never
initialised and errors are not sent. The browser SDK is imported lazily on the
client after hydration (`SentryInit` in the root layout), and the server SDK is
loaded from `src/instrumentation.ts` only in the Node runtime
(`NEXT_RUNTIME === "nodejs"`). API `initSentry()` runs at the top of
`bootstrap()` before Nest starts.

## What is captured

- **API:** unexpected 5xx errors in the global `ServerErrorFilter`
  (`captureServerError`), fatal startup errors, uncaught exceptions and
  unhandled rejections (flushed for up to 2 s before exit).
- **Web client:** browser errors and unhandled rejections from the Sentry
  Next.js SDK, plus the React error boundary (`apps/web/src/app/error.tsx`).
- **Web server:** route/render errors through Next `onRequestError` and
  `@sentry/nextjs` Node instrumentation.

## Privacy and scrubbing

Both sides set `dataCollection: { userInfo: false, cookies: false, httpBodies: [] }`
and run a `beforeSend` scrubber: any key matching
authorization/cookie/password/secret/token/otp/credential/dsn/api-key becomes
`[Filtered]`; request cookies are dropped; `event.user` keeps only `id`; long
strings are capped at 4000 chars. No session token, OTP or password should reach
Sentry.

## Evidence

- API unit tests: `apps/api/src/observability/sentry.spec.ts` 4/4 (off with no
  DSN, init options, scrubbed capture, nested header/body scrubbing).
- API `tsc --noEmit` and `nest build` pass; web `tsc --noEmit` and `next build`
  pass.
- Smoke delivery: `@sentry/node` initialised with the `anan-api` DSN and
  flushed one test exception (`event_id c963cf2610d347b781c8647a53c78b2f`,
  `flushed true`).
- Not verified: live web/API event delivery after deploy, source map upload
  (intentionally off — no Sentry auth token configured).
