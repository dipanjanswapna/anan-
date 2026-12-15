# OTP verification system

Phone OTP is the only sign-in method for customers, sellers and admins. Codes
are generated, hashed, rate-limited and verified inside the API
(`apps/api/src/modules/auth`). Sending them is a separate, switchable step, so
development needs no paid SMS account and production needs no shared secret in
code.

## Architecture

```
Customer / Seller / Admin screen
        │  POST /api/v1/auth/otp/request  { phone, purpose }
        ▼
Next.js proxy  /api/auth/otp/request   (same-origin check, HttpOnly cookie)
        ▼
OtpService.request
  · cooldown + per-purpose + per-phone window
  · 6-digit code from crypto.randomInt
  · HMAC-SHA256 digest stored in OtpChallenge (raw code never stored)
        ▼
OtpDeliveryService  ── OTP_PROVIDER=mock ──────────► in-process mock inbox (free)
                    ── OTP_PROVIDER=bulksmsbd ─────► https://bulksmsbd.net (paid)
        ▼
OtpService.verify
  · attempt counter, expiry, one-time consumption
  · creates the account if the customer is new
  · issues the 30-day session (HttpOnly `anan_session` cookie)
```

## Purposes

| Purpose | Used by | Who can receive it |
|---|---|---|
| `CUSTOMER_LOGIN` | `/login` | customers only; a non-customer number is refused |
| `CUSTOMER_SIGNUP` | `/signup` | new or existing customer |
| `SELLER_PHONE_VERIFICATION` | `/seller/login` | active sellers with an `APPROVED` profile |
| `ADMIN_LOGIN` | `/admin/login` | active `ADMIN` or `STAFF` users |

A code issued for one purpose can never be verified as another purpose.
`/auth/otp/request`, `/auth/otp/send` and `/auth/otp/resend` are aliases: the
same cooldown and window rules apply, so "resend" cannot dodge the limits.
The whole request decision (cooldown, budget, create) runs in one transaction
behind a number-scoped advisory lock, so two concurrent resends cannot both
issue a code. Once a code is delivered, every older unconsumed challenge for
that number and purpose is closed, so only one code is live at a time.

## Free development setup

`OTP_PROVIDER=mock` sends no SMS and costs nothing.

```bash
cd apps/api
export OTP_PROVIDER=mock
export OTP_HASH_SECRET="replace-with-32-or-more-random-characters"
export OTP_MOCK_FIXED_CODE=123456          # optional
npm run build && node dist/main.js
```

Read the mocked message (development only):

```bash
curl -X POST http://localhost:4000/api/v1/auth/otp/request \
  -H 'content-type: application/json' \
  -d '{"phone":"+8801700000000","purpose":"CUSTOMER_LOGIN"}'

curl 'http://localhost:4000/api/v1/auth/otp/dev-inbox?phone=%2B8801700000000'
# { "mocked": true, "phone": "+8801700000000",
#   "message": "Your ANAN verification code is 482913. It expires in 5 minutes.", ... }
```

Rules that keep the mock harmless:

- `OTP_PROVIDER=mock` is refused in production; the API does not start
  (`Config validation error: "OTP_PROVIDER" must be one of [bulksmsbd, generic, none, auto]`).
- `GET /auth/otp/dev-inbox` answers `404` unless the mock provider is active.
- The mock message lives in process memory only. Restarting the API clears it.
- Logs say `"event":"otp.delivery","reason":"mock"` with a masked phone
  (`***0000`) and never contain the code.
- `OTP_MOCK_FIXED_CODE` is accepted only when the mock provider is active, the
  environment is not production, and the phone is on
  `OTP_MOCK_ALLOWED_PHONES` (default: the three seeded demo numbers
  `+8801700000000`, `+8801700000001`, `+8801700000002`). A real challenge must
  still exist, so expiry and single use still apply.

`auto` (the default) uses real credentials when they exist and the mock
otherwise; in production it resolves to `none` and OTP requests answer `503`.

## BulkSMSBD (real SMS)

Set both values on the API process:

```bash
OTP_PROVIDER=bulksmsbd
BULKSMSBD_API_KEY=<rotated key>
BULKSMSBD_SENDER_ID=<approved sender id>
# optional: BULKSMSBD_API_URL=https://bulksmsbd.net/api/smsapi
```

- `POST https://bulksmsbd.net/api/smsapi`, `application/x-www-form-urlencoded`:
  `api_key`, `senderid`, `number`, `message`, `type=text`.
- Numbers are sent as `88017XXXXXXXX`; stored numbers are E.164 (`+88017…`).
- TLS certificates are verified. The documented plain-HTTP example and the
  `CURLOPT_SSL_VERIFYPEER=false` PHP sample are deliberately not copied. A
  non-HTTPS endpoint is refused, except a loopback URL outside production so
  tests can drive a local server.
- `response_code: 202` means the gateway accepted the message. HTTP 200 alone is
  not delivery confirmation; the customer proves delivery by entering the code.
- Every other code (`1001` invalid number … `1032` IP not whitelisted) answers
  `503`, logs the code and its meaning, and deletes the challenge row so no
  usable code survives a failed send.
- Timeout 10 s. Network errors answer `503`.

Provider response codes are mapped in `otp-delivery.service.ts`. Common ones:
`1002` sender ID wrong/disabled, `1007` no balance, `1012` Bengali mask required,
`1032` server IP not whitelisted in the BulkSMSBD panel.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `OTP_PROVIDER` | `auto` | `mock`, `bulksmsbd`, `generic`, `none`, `auto` |
| `OTP_EXPIRY_SECONDS` | `300` | code lifetime, 60–1800 |
| `OTP_RESEND_COOLDOWN_SECONDS` | `60` | minimum gap between sends, 30–600 |
| `OTP_MAX_ATTEMPTS` | `5` | wrong guesses before the code is burned |
| `OTP_MOCK_FIXED_CODE` | unset | six digits; mock + development only |
| `OTP_MOCK_ALLOWED_PHONES` | demo numbers | comma list for the fixed code |
| `AUTH_OTP_MAX_ATTEMPTS` | unset | older name; wins over `OTP_MAX_ATTEMPTS` |
| `AUTH_OTP_REQUEST_IP_LIMIT` | `10` | requests per IP per 15 min |
| `AUTH_OTP_REQUEST_PHONE_LIMIT` | `6` | requests per phone per 15 min |
| `AUTH_OTP_REQUEST_PURPOSE_LIMIT` | `3` | requests per phone+purpose per 15 min |
| `AUTH_OTP_VERIFY_IP_LIMIT` | `20` | verifies per IP per 15 min |
| `OTP_HASH_SECRET` | required in production | HMAC key, 32+ characters |
| `BULKSMSBD_API_KEY` / `BULKSMSBD_SENDER_ID` | unset | real SMS |
| `BULKSMSBD_API_URL` | `https://bulksmsbd.net/api/smsapi` | endpoint override |
| `OTP_DELIVERY_URL` / `OTP_DELIVERY_TOKEN` | unset | generic JSON adapter |

`OTP_DELIVERY_URL` is the fallback path: a JSON endpoint that takes
`{ "to", "message" }` with `Authorization: Bearer <token>` and returns 2xx.
`OTP_PROVIDER=bulksmsbd` wins only when its own credentials are set.

## API

| Method | Path | Body / query | Result |
|---|---|---|---|
| POST | `/api/v1/auth/otp/request` | `{ phone, purpose }` | `202`, generic message, `Retry-After` on 429 |
| POST | `/api/v1/auth/otp/send` | same | alias of `request` |
| POST | `/api/v1/auth/otp/resend` | same | alias of `request` |
| POST | `/api/v1/auth/otp/verify` | `{ phone, purpose, code }` | `200 { authenticated, sessionToken, expiresAt, user }` |
| GET | `/api/v1/auth/otp/dev-inbox` | `?phone=+880…` | mock mode only, `404` otherwise |
| GET | `/api/v1/auth/session` | `Authorization: Bearer …` | current user |
| POST | `/api/v1/auth/logout` | bearer token | revokes the session |

Web clients call `/api/auth/otp/{request,verify,logout}`, which applies the
same-origin check and sets the HttpOnly `anan_session` cookie.

Errors: `400` invalid phone, wrong code or bad JSON; `401` expired, consumed or
missing code; `403` purpose not allowed or cross-site request; `429` IP, phone
or cooldown limit; `503` no provider, provider rejection or timeout.

## Database

`OtpChallenge`:

| Column | Notes |
|---|---|
| `id` | cuid, used inside the HMAC digest |
| `phone` | E.164, e.g. `+8801700000000` |
| `purpose` | `OtpPurpose` enum |
| `codeHash` | HMAC-SHA256 of `id:code` |
| `expiresAt`, `createdAt` | code lifetime |
| `consumedAt` | set on success, on attempt exhaustion and on purpose misuse |
| `attempts` | wrong guesses, incremented atomically |
| `provider` | `mock`, `bulksmsbd`, `generic` |
| `providerStatus` | `PENDING`, `ACCEPTED` or `MOCKED` |
| `sentAt` | when the provider accepted (or mocked) the message |

Indexes: `(phone, purpose, createdAt)` and `(expiresAt)`.
Migration: `apps/api/prisma/migrations/20261209130000_otp_provider_tracking`.

## Security rules

- Codes from `crypto.randomInt`; digests with HMAC-SHA256 and `OTP_HASH_SECRET`.
- No plaintext code in the database, API responses (except the mock-only
  dev-inbox), logs or audit trail.
- Comparisons use `timingSafeEqual`.
- Expiry, single use, attempt cap and atomic consumption are inside one
  transaction; a consumed code answers `401` on replay.
- Lookups use both `+880…` and `0…` shapes, so seeded demo accounts (stored
  locally) and OTP-created accounts (stored as E.164) resolve to one user.
- Anti-enumeration: a request always answers the same `202` message, including
  for an ineligible seller or admin number.
- IP rate limits are stored in PostgreSQL (`AuthRateLimitBucket`) and shared by
  replicas. Trusted-proxy settings decide the real client IP.
- Production refuses `OTP_PROVIDER=mock`; the mock inbox endpoint is dead there.

## Tests

```bash
cd apps/api && npx jest src/modules/auth/otp-system.spec.ts
```

21 cases: provider resolution (mock refused in production, credentials win),
fixed-code rules, mock inbox, BulkSMSBD form body and number conversion, every
error code, HTTP failure, non-JSON body, plain-HTTP refusal, generic adapter
fallback.

End-to-end checks against a disposable PostgreSQL database with the mock
provider: request → dev-inbox → verify (customer, seller, admin), wrong code,
replayed code, expired code, five wrong attempts, purpose mismatch, resend
cooldown `429`, and the same flow with `OTP_PROVIDER=bulksmsbd` pointed at a
local fake gateway (accepted `202` path and `1007` failure path).

## Production checklist

1. Rotate the BulkSMSBD key. Treat any key shared in chat as compromised.
2. Save `BULKSMSBD_API_KEY` and `BULKSMSBD_SENDER_ID` as environment secrets on
   the API service; never commit them.
3. Set `OTP_PROVIDER=bulksmsbd`, a strong `OTP_HASH_SECRET`, and
   `AUTH_TRUSTED_PROXY_CIDRS`/`HOP` for the real proxy.
4. Apply migrations (`prisma migrate deploy`).
5. Send one code to an authorised test number, verify it, then watch the first
   real day of delivery logs for `reason":"provider-rejected"` and its code.
6. If the gateway answers `1012`, switch the message text to Bengali; if `1032`,
   whitelist the API egress IP.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `503 Phone verification is not configured yet.` | No provider: set `OTP_PROVIDER` and its credentials |
| `503 Unable to deliver…` + log `code=1002` | Sender ID not approved or disabled |
| `503 …` + `code=1007` | BulkSMSBD balance is empty |
| `503 …` + `code=1032` | API egress IP is not whitelisted |
| `429 Please wait before requesting another code.` | 60 s cooldown; wait, or lower `OTP_RESEND_COOLDOWN_SECONDS` locally |
| `429 Too many verification requests…` | 15-minute window; clear `AuthRateLimitBucket` locally |
| Login says code invalid for a demo number | Ensure `OTP_PROVIDER=mock`; demo numbers use `01700000000/1/2` or `+8801700000000/1/2` |
| Sender ID gives `1012` | Masking sender requires a Bengali body |
