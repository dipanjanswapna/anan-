# Customer OTP foundation

## Endpoints

- `POST /api/v1/auth/otp/request` — accepts an E.164 Bangladesh phone number and an OTP purpose.
- `POST /api/v1/auth/otp/verify` — verifies a six-digit code for the latest unconsumed challenge.

## Screens

`components/auth-layout.tsx` is the shared two-column shell for `/login`,
`/signup` and `/admin/login`; `components/customer-auth-form.tsx` is the
mobile-number → 6-digit-code flow inside it, and `components/seller-otp-form.tsx`
handles `/seller/login`. All four follow `docs/brand/brand-guidelines.md`: white
canvas, pink `#FF3F6C` primary with uppercase CTAs, charcoal `#282C3F` text,
`#EAEAEC` / `#D4D5D9` borders, 4px radii and the shared `0 2px 16px 4px` card
shadow. Field-level and form-level errors use the error token; notices use the
pink tint. No password fields exist — the flow is OTP only.

## Controls

- Six-digit codes generated with Node's cryptographic random generator.
- HMAC-SHA256 code digests; raw codes are never stored.
- Five-minute expiry, 60-second resend cooldown, three requests per 15 minutes, and five verification attempts.
- Atomic attempt increments and one-time challenge consumption.
- SMS delivery goes through `OtpDeliveryService`. Provider selection is by environment only; no credential is committed.

## SMS provider

The complete OTP contract — free mock provider, BulkSMSBD, environment
variables, API, database and troubleshooting — is in
[../authentication/otp-system.md](../authentication/otp-system.md). The short
version:

`apps/api/src/modules/auth/otp-delivery.service.ts` supports three providers
selected by `OTP_PROVIDER`:

0. **mock** (default outside production) — no SMS, no cost. Read the last mocked
   message with `GET /auth/otp/dev-inbox?phone=+880…`; the API refuses to start
   with `OTP_PROVIDER=mock` when `NODE_ENV=production`.
1. **BulkSMSBD** (`https://bulksmsbd.net/api/smsapi`) — set `BULKSMSBD_API_KEY`
   and `BULKSMSBD_SENDER_ID`. BulkSMSBD wins when both providers are set.
2. **Generic JSON adapter** — set `OTP_DELIVERY_URL` and `OTP_DELIVERY_TOKEN`;
   it must accept `{ "to": "+880...", "message": "..." }` with a Bearer token
   and return 2xx.

With neither configured, `POST /auth/otp/request` answers 503 and no challenge
row is written. The code inside the stored challenge is deleted when delivery
fails, so a failed SMS never leaves a usable code behind.

BulkSMSBD details:

- Request: `POST` with `application/x-www-form-urlencoded` and fields
  `api_key`, `senderid`, `number`, `message`, `type=text`.
- Number format: `88017XXXXXXXX` (country code, no plus). Stored E.164 numbers
  are converted automatically.
- Success is `response_code: 202`. Every other code (1002 wrong sender ID,
  1007 no balance, 1032 IP not whitelisted, ...) answers 503 to the customer
  and logs a warning with the provider code and message. The raw OTP is never
  logged.
- `BULKSMSBD_API_URL` overrides the endpoint if BulkSMSBD changes it.
- The message body is exactly `Your ANAN verification code is 123456. It
  expires in 5 minutes.` BulkSMSBD masking rules may require a Bengali body for
  some Sender IDs; if the API answers 1012, change the text in
  `otp-delivery.service.ts`.

Send one test to a real number after you set the values, then verify with the
code. Keep the 60-second resend cooldown in mind when you retry.

## Local configuration

Set a random `OTP_HASH_SECRET` of at least 32 characters in the API environment. Configure an SMS adapter endpoint and token before requesting codes. The adapter must accept JSON `{ "to": "+880...", "message": "..." }` with a Bearer token and return a 2xx response.

## Explicit limitations

OTP verification creates (or updates) the customer/admin/seller account and issues a 30-day session token carried in the HttpOnly `anan_session` cookie by the Next.js auth proxy. The login screen reports the verified number and redirects to the requested destination. Add IP/device-level throttling, provider-specific delivery integration, monitoring, and tests before production.


## Development demo login

`POST /auth/demo` (and the web bridge `POST /api/auth/demo`) issue a normal
30-day session for a seeded demo account so local development and review do not
need a working SMS adapter. It accepts `{ "role": "CUSTOMER" | "ADMIN" | "SELLER" }`
and returns the same `{ sessionToken, expiresAt, user }` shape as OTP verification,
so every screen behaves exactly as it does for a real user.

- Refused with 404 in production unless `DEMO_LOGIN_ENABLED=true` is set deliberately.
- Only the three seeded phone numbers (`01700000000`, `01700000001`, `01700000002`)
  can ever receive a session through this route; arbitrary numbers are rejected.
- The demo card on `/login`, `/admin/login` and `/seller/login` is rendered only when
  `ANAN_DEMO_LOGIN` is not explicitly false in non-production builds.
- Seeded accounts are created by `apps/api/prisma/seed.ts` (`seedDemoAccounts`).

## Proxied and non-localhost origins

Cookie-authenticated writes (OTP request/verify, demo sign-in, cart, addresses,
checkout) accept the browser `Origin` only when it matches the request `Host` or
an entry in `ANAN_APP_ORIGIN` / `ANAN_TRUSTED_ORIGINS` on the **web** process.
Behind a reverse proxy, or on any hostname that is not `localhost:3000`, set
these variables, or every write answers `403 Cross-site request rejected.` All
web proxies now use the single check in `apps/web/src/lib/same-origin.ts`.
