# Transactional email — Resend

Status: **code ready, Resend account connected and test email accepted; the live
API still needs `RESEND_API_KEY` and a verified sending domain** (see
`known_issues.md` KI-090).

## One provider for every system email

`EmailDeliveryService` (`apps/api/src/modules/outbox/email-delivery.service.ts`)
is the only place that sends email. It is env-driven and fail-closed:

| `EMAIL_PROVIDER` | Behaviour |
|---|---|
| `auto` (default) | Resend if `RESEND_API_KEY` and `EMAIL_FROM` exist; else SMTP if `SMTP_HOST` and `SMTP_FROM`/`EMAIL_FROM` exist; else unconfigured |
| `resend` | Resend HTTP API `POST https://api.resend.com/emails` (10 s timeout) |
| `smtp` | nodemailer SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) |
| `mock` | Stays in process for tests; refused when `NODE_ENV=production` |
| `none` | Unconfigured; `send()` throws `503` and outbox rows record `SKIPPED` |

When no provider is configured, verification email requests answer `503`
instead of pretending a link went out, and order notifications record `SKIPPED`
(never dead-letter). Secrets are read from the environment only. The Resend key
is never logged; a failed call logs only the HTTP status and the first 200
characters of the provider error.

Environment:

| Variable | Purpose |
|---|---|
| `EMAIL_PROVIDER` | `auto`, `resend`, `smtp`, `mock` or `none` |
| `RESEND_API_KEY` | Resend API key (`re_…`), sending access is enough |
| `EMAIL_FROM` | Sender, e.g. `ANAN <no-reply@your-verified-domain>` |
| `RESEND_API_URL` | Optional override, default `https://api.resend.com/emails` |
| `SMTP_*` | Optional SMTP fallback |

## What uses it

- **Email verification link** for a signed-in account
  (`EmailVerificationService`, `/account/security`).
- **Order placed notifications** for customers through the outbox
  (`CustomerNotificationHandler`, dedupe key per order and channel).
- **Seller commission rate notices** (`RateNoticeEmailService`), which now
  share this service instead of calling Resend directly.

Phone OTP (sign-in, password reset, phone verification) is SMS and stays on
`OTP_PROVIDER` (`bulksmsbd` / `mock` / `none`). Resend does not replace SMS OTP.

## Live setup

1. Verify a sending domain in Resend (Domains → add domain → DNS records), then
   set `EMAIL_FROM` to an address on that domain.
2. Create a sending API key in Resend (API Keys → Create) and set it as
   `RESEND_API_KEY` on Render for `anan-api`.
3. Set `EMAIL_PROVIDER=resend` on Render and redeploy. Until the key exists the
   provider stays unconfigured (fail-closed).

With only `onboarding@resend.dev` and no verified domain, Resend accepts mail
only to the account owner address. That is enough for a smoke test, not for
customers.

## Evidence

- API unit tests: `apps/api/src/modules/outbox/email-delivery.service.spec.ts`
  (provider resolution, Resend request shape, failure without key leakage,
  production fail-closed, mock inbox).
- Resend account check (2026-12-18): a test email from
  `ANAN <onboarding@resend.dev>` to the account owner was accepted
  (`id 01a289f2-41a4-7ccb-8f2b-6a3c0d598362`). Other recipients were refused
  with `403` until a domain is verified.
- Not verified: live API delivery (code not pushed; `RESEND_API_KEY` not set on
  Render yet), delivery to a verified-domain customer address.
