# Google One Tap sign-in

Status: **configured and deployed on Render and Vercel (2026-12-18).** The UI
shows the Google One Tap prompt/button and the API verifies ID tokens. A real
Google sign-in is not verified yet because the OAuth app test-user consent step
is manual.

## How it works

1. `/login` and `/signup` render `GoogleOneTap` only when
   `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set. The component loads Google Identity
   Services (`https://accounts.google.com/gsi/client`), shows the Google One
   Tap prompt and a "Continue with Google" button.
2. Google returns a short-lived RS256 ID token ("credential") to the browser.
3. The page posts it to the same-origin bridge
   `POST /api/auth/google/one-tap`. The bridge checks same-origin and body size,
   forwards it to the Nest API `POST /api/v1/auth/google/one-tap`, and stores the
   returned opaque session token in the httpOnly `anan_session` cookie.
4. `GoogleOneTapService` verifies the token signature against Google's published
   keys (`https://www.googleapis.com/oauth2/v3/certs`), checks issuer
   (`accounts.google.com`), audience (client id), expiry, and that the Google
   email is verified. It then finds the one `User` row by normalised email or
   creates a CUSTOMER account (email marked verified), and issues the same
   30-day `CustomerSession` row as password login. Sessions and users live in
   the Supabase Postgres database.
5. `AuthIdentityLog` records `GOOGLE_ONE_TAP` with a masked email and the client
   IP. The IP rate limit is shared with password login.

A customer who signs in with Google still needs a verified mobile number
before their first checkout, like any other account.

## Setup

1. In Google Cloud Console → APIs & Services → Credentials, create an
   **OAuth 2.0 Client ID** of type **Web application**.
2. Add authorised JavaScript origins:
   `https://anan-web.vercel.app` (and `http://localhost:3000` for local work).
3. Set the same client id in both places:
   - Render service `anan-api`: `GOOGLE_CLIENT_ID`
   - Vercel project `anan-web`: `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (production,
     preview and development), then redeploy.
4. No client secret is needed: the server verifies the signed ID token, not an
   OAuth code exchange.

## Security notes

- CSP `script-src` allows only `https://accounts.google.com` in addition to
  self; no other third-party script origin is opened.
- The client never sees a session token; the cookie is httpOnly, SameSite=Lax
  and Secure on HTTPS.
- Tokens with a wrong key id, bad signature, wrong audience, wrong issuer,
  expired time or unverified email are refused; new accounts are always
  CUSTOMER, never ADMIN or SELLER.
- Existing ADMIN and STAFF accounts are always refused and must use the admin
  sign-in path with its MFA step; One Tap never creates a privileged session.
- Existing SELLER accounts that are not yet approved and inactive accounts are
  refused, matching password login.
- Concurrent first sign-ins for the same email are safe: the unique email
  constraint picks the winner and the other request reuses that account.

## Evidence

- API unit tests: `apps/api/src/modules/auth/google-one-tap.service.spec.ts`
  (11 tests: valid token creates account and session; existing account linked;
  inactive refused; ADMIN/STAFF refused; concurrent first sign-in reuses the
  raced account; wrong audience, expired token, bad signature, unverified email
  refused; unconfigured returns 503).
- Live deployment check (2026-12-18): Render `anan-api` deploy
  `dep-dcinpqflot8c73ah0eu0` is live; `POST /api/v1/auth/google/one-tap` with an
  invalid 120-char token answers 401 (before the client id it answered 503).
  Vercel production `/login` HTML contains the configured Google client id.
- Live checks (2026-12-18, repeat): Vercel production `/login` returns 200 and
  contains the configured Google client id and the One Tap bridge;
  `POST /api/auth/google/one-tap` on both the web bridge and the API answers
  401 for an invalid token (`Google sign-in could not be verified. Try again.`)
  instead of 503. The auth bridge timeout is 75 s so a Render free-tier cold
  start does not turn into "The authentication service is temporarily
  unavailable".
- Not verified: a real Google account One Tap prompt and session creation. The
  Google OAuth app is in testing mode, so test users must be added under
  Google Auth Platform → Audience → Test users before trying sign-in. Note that
  an ADMIN/STAFF email is refused by One Tap by design; use the admin sign-in
  page for those accounts and a customer Google account for One Tap.
