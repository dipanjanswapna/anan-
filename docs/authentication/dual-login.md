# Dual login: email or mobile number + password, with phone OTP before purchase

One ANAN account has one `User` row. That row can carry an email address, a
mobile number, or both. Either identity signs in to the same account, so the
cart, wishlist, addresses, order history, loyalty points and wallet never split.

## Identity

| Field | Purpose |
| --- | --- |
| `email` / `normalizedEmail` | Stored value and the lower-case lookup key. `normalizedEmail` is unique. |
| `phone` / `normalizedPhone` | Stored value and the E.164 lookup key (`+8801XXXXXXXXX`). `normalizedPhone` is unique. |
| `passwordHash` | `scrypt$N$r$p$salt$hash`. Never returned by an API. |
| `emailVerifiedAt` / `phoneVerifiedAt` | Ownership timestamps. A new or changed identity starts unverified. |
| `failedLoginCount` / `lockedUntil` | Progressive throttle: 5 wrong passwords lock the account for 15 minutes. |

Bangladesh numbers are normalised from `01712345678`, `8801712345678`,
`+8801712345678` and `008801712345678` to one key. Other numbers stay in E.164.

The migration `20261209150000_dual_identity_password_auth` creates the unique
indexes. It fails on purpose if two existing rows share a number in different
shapes: merging two real accounts is a business decision, so an operator must
resolve it first.

## Roles

Public sign-up always creates a `CUSTOMER`. `User.role` stays the only role
authority.

| Role | Sign-up path | Sign-in |
| --- | --- | --- |
| Customer | `POST /auth/signup` | Email or phone + password, or SMS code |
| Seller | Seller application, then admin approval | Email or phone + password, or SMS code |
| Admin / Staff | Founder seed or `pnpm admin:create` only | Email or phone + password, or SMS code |

`POST /auth/signup` ignores any `role` field in the body.

## Verification policy

`OTP_VERIFICATION_POLICY` chooses when the code is requested:

- `ON_SIGNUP`: sign-up sends the code at once. If delivery fails, the account
  still exists and the shopper can ask for another code.
- `BEFORE_FIRST_PURCHASE` (default): sign-up needs no code; the first checkout
  asks for one.

In both policies the **server** refuses a payable order while
`phoneVerifiedAt` is null. The check runs inside `POST /customers/me/checkout`
before any order row is created and again inside `POST /payments/initiate`, so a
hidden button or a client flag cannot bypass it. The refusal is:

```json
{ "statusCode": 403, "code": "PHONE_UNVERIFIED", "hasPhone": true, "phone": "+88017..." }
```

The checkout screen then shows a code form and retries the same checkout. The
idempotency key is stable, so a retry cannot create two orders.

Changing the number through `POST /auth/phone/change` stores it unverified, so
the next order asks for a code again. Accounts with a password must include it
in that request. Accounts created through Google One Tap have no password, so
their signed-in session is enough to add a number; the number still starts
unverified and needs an SMS code before a purchase.

## Session revocation and parallel requests

Every route checks the session once, from the database, before it does its
work; no session is cached. A request that passed that check just before the
owner signed out would still finish, so checkout repeats the check inside the
writing transaction (`lockSessionForWrite` in
`apps/api/src/modules/customers/customer-session.ts`). The check takes a
per-session PostgreSQL advisory lock that every revoke (`logout`,
`POST /auth/sessions/:id/revoke`, the Admin revoke) takes first. Either the
revoke commits first and the write refuses with `401`, or the write finishes
before the revoke can land. There is no state where a revoked session's order
commits. Other state-changing routes still use the single pre-work check.

## API

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `POST /auth/signup` | public | Create a CUSTOMER with email or phone + password. Returns a session. |
| `POST /auth/login` | public | Email or phone + password. Optional `workspace` (`CUSTOMER`, `SELLER`, `ADMIN`); admin admits ADMIN and STAFF. |
| `POST /auth/password/reset/request` | public | `identifier` is an email address or a mobile number. Sends a reset code by SMS to the number on that account. |
| `POST /auth/password/reset` | public | Same `identifier`, the code and the new password. Revokes every existing session. |
| `POST /auth/phone/request` | session | Send a code to the signed-in account's own number. |
| `POST /auth/phone/verify` | session | Prove the number; sets `phoneVerifiedAt`. |
| `POST /auth/phone/change` | session + password | Save a new number, unverified. |
| `POST /auth/email/add` | session + password | Attach an email to an account that signed up with a phone. |
| `POST /auth/otp/{request,send,resend,verify}` | public | Existing one-time-code sign-in. |
| `POST /auth/admin/login` | public | Older email + password route for the admin console. |

Web bridge: `/api/auth/password/{signup,login,reset/request,reset,phone/*,email/add}`
keeps the opaque token in the `httpOnly` `anan_session` cookie.

## Admin SMS switch (2026-12-18)

SMS OTP is controlled from **Admin console → Platform readiness & policies →
SMS OTP sign-in and verification** (`PATCH /admin/platform/auth/sms`). The
value is stored in `PlatformPolicy` key `auth.sms_otp`; missing row means OFF.

- **OFF:** login/signup/seller login hide the SMS-code options and password
  reset by SMS shows a short off notice. Password sign-in and Google One Tap
  work normally. Phone sign-up signs in immediately without a code. Checkout
  requires a saved mobile number but does not require SMS verification, and
  the security page hides the SMS verify panel.
- **ON:** requires a configured SMS provider (`auth.sms_otp` cannot be turned
  on without `BULKSMSBD_API_KEY` + `BULKSMSBD_SENDER_ID`); then OTP sign-in,
  phone verification and SMS password reset are available again.
- Every change writes an `AUTH_SMS_OTP_UPDATED` Admin audit row and needs the
  `PLATFORM_MANAGE` permission. Public flag: `GET /auth/sms-policy`.

## OTP service

- Codes are 6 random digits from a CSPRNG, stored only as an HMAC-SHA256 hash
  keyed by `OTP_HASH_SECRET`.
- Default expiry 300 s, resend cooldown 60 s, 5 attempts (`OTP_EXPIRY_SECONDS`,
  `OTP_RESEND_COOLDOWN_SECONDS`, `OTP_MAX_ATTEMPTS`).
- Rate limits: per IP, per phone and per purpose; a request beyond a limit gets
  `429` with `Retry-After`.
- A successful resend closes every older unconsumed challenge for that number
  and purpose (`consumedAt`), so exactly one code is live and an old code can
  never come back after the newer one runs out of attempts. A failed send
  deletes only the new row, so the code the user already has keeps working.
- The cooldown, the budget check and the create run in one transaction behind
  a number-scoped advisory lock, so two concurrent resends cannot both issue a
  code. A consumed code cannot be replayed.
- `PHONE_VERIFICATION` and `PASSWORD_RESET` codes never create a session.
- Every attempt is written to `AuthIdentityLog` with a masked identifier. No
  code, password or token is ever logged or stored.

## BulkSMSBD

`OTP_PROVIDER=bulksmsbd` posts `api_key`, `type=text`, `number`, `senderid` and
`message=Your Anan OTP is XXXXXX` to `https://bulksmsbd.net/api/smsapi`. HTTPS
only. Provider code `202` means accepted; documented error codes 1001–1032 map
to safe messages. Keys live only in server-side environment variables.
`OTP_PROVIDER=mock` is refused when `NODE_ENV=production`.

A failed send deletes the challenge and returns an error, so checkout stays
blocked and the shopper can retry.

## Tests

- `apps/api/src/modules/auth/identity.spec.ts` — normalisation and masking.
- `apps/api/src/modules/auth/password-auth.spec.ts` — sign-up, duplicate
  refusal, one account through both identities, wrong password, suspended
  account, workspace separation, policy, failed delivery, phone change, and the
  checkout gate.
- `apps/api/test/dual-auth.e2e.mjs` — live checks against a running API with the
  mock provider: sign-up, duplicate refusal, add phone, both logins, blocked
  checkout, OTP verify, replay refusal, password reset, admin workspace, and a
  public sign-up that tries to ask for ADMIN.
