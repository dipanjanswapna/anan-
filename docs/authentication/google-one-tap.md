# Google One Tap sign-in

Status: **code merged; waiting for a Google OAuth client id.** The flow stays
hidden and the API answers 503 until `GOOGLE_CLIENT_ID` is set.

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
   - Vercel project `anan-web`: `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (production and
     preview), then redeploy.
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
- Live API check (2026-12-18): `POST /api/v1/auth/google/one-tap` with a short
  dummy credential answers 400 validation, so the route is deployed. The
  configured-client-id path answers 503 until the env keys exist.
- Not verified: a real Google account One Tap prompt, because no Google OAuth
  client id exists in this environment.
