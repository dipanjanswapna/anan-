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
- SMS delivery is an adapter contract configured with `OTP_DELIVERY_URL` and `OTP_DELIVERY_TOKEN`; no provider is selected or credentials committed.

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
