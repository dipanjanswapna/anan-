# Roles, admin provisioning and admin sign-in

Anan has one role field, not three parallel account systems. `User.role` is the
`UserRole` enum in `apps/api/prisma/schema.prisma`:

| Role | Who | Sees | Created by |
|---|---|---|---|
| `CUSTOMER` | shopper | `/account`, cart, orders | public signup (OTP); the default for every new user |
| `SELLER` | vendor | `/seller/*`, own products, orders, earnings | approved seller application (Admin review) |
| `ADMIN` | platform staff | `/admin/*` | `pnpm admin:bootstrap` or `pnpm admin:create` |
| `STAFF` | limited platform staff | `/admin/*`, only where an `AdminPermission` row allows | existing ADMIN via the database/CLI |

`isSuperAdmin` marks the platform owner. Only a super admin may create another
administrator. A normal admin can do the day-to-day work but cannot mint or
demote administrators.

## How to identify each account

Database:

```sql
-- every account with its role
SELECT id, email, phone, role, "isSuperAdmin", "isActive" FROM "User";

-- administrators only
SELECT email, "isSuperAdmin", "isActive" FROM "User" WHERE role = 'ADMIN';

-- one seller
SELECT u.email, u.phone, s."storeName", s.status
FROM "User" u JOIN "SellerProfile" s ON s."userId" = u.id
WHERE u.role = 'SELLER';

-- promotion history
SELECT "createdAt", action, "targetId", metadata FROM "AdminAuditLog" ORDER BY "createdAt" DESC;
```

Admin console: the header shows `SUPER ADMIN` or `ADMIN` plus the signed-in
email, read from `GET /api/v1/auth/session`. The seller header shows `SELLER`.

Logins:

| Role | Route | Method |
|---|---|---|
| Customer | `/login` | phone OTP (`CUSTOMER_LOGIN`) |
| Seller | `/seller/login` | phone OTP (`SELLER_PHONE_VERIFICATION`), approved store required |
| Admin | `/admin/login` | email + password, or phone OTP (`ADMIN_LOGIN`) for existing staff |

After sign-in the browser goes to `/account` (customer), `/seller/dashboard`
(seller) or `/admin` (admin). The redirect is a convenience only: every API
route checks the role again on the server.

## Local first admin

Demo seed scripts no longer exist. The first administrator is created with the
CLI only (never by public signup):

```bash
pnpm --filter @anan/api admin:create
```

The CLI offers the bootstrap path when no super admin exists and asks for the
email, name and password interactively (password typed twice, never echoed).
In production use the SMS-verified `pnpm admin:bootstrap` flow below, then
`pnpm admin:create --actor <super-admin-email>` for later admins.

## Production first admin: `pnpm admin:bootstrap`

Run this **on the production server only**, once. There is no HTTP endpoint
for it, no default password, and nothing runs in CI.

1. On the server, with migrations already applied, set:

   ```bash
   NODE_ENV=production
   ALLOW_INITIAL_ADMIN_SEED=true   # this one run only; remove it right after
   DATABASE_URL=...               # the Supabase direct/session URL is fine
   OTP_HASH_SECRET=...            # 32+ chars (the API refuses to start without it)
   OTP_PROVIDER=bulksmsbd         # a real SMS provider must be configured
   BULKSMSBD_API_KEY=...
   BULKSMSBD_SENDER_ID=...
   ```

2. Run it in an interactive terminal:

   ```bash
   pnpm admin:bootstrap
   # optional pre-fill: --email you@site.com --phone 01712345678 --name "Your Name"
   ```

   It asks for email, phone and name, sends a 6-digit SMS code to the phone,
   then reads the code and the password (twice, never echoed, never a
   command-line argument). Passwords are never accepted as arguments.

3. What the command guarantees:

   - Refuses outside production, and in production unless
     `ALLOW_INITIAL_ADMIN_SEED=true` is set for this run.
   - Proves the phone with a live one-time code before creating anything;
     a wrong or expired code burns an attempt and creates nothing. If SMS
     is not configured, the run fails closed.
   - One transaction behind `pg_advisory_xact_lock`: the "no super admin
     exists" check and the insert cannot race a second run.
   - Never promotes or resets an existing customer, seller or admin: an
     email/phone collision fails the run.
   - `SUPER_ADMIN` account (`role=ADMIN`, `isSuperAdmin=true`) with
     Argon2id hash, `emailVerifiedAt` and `phoneVerifiedAt` both set, and an
     `ADMIN_PROVISION_BOOTSTRAP` audit row in the same transaction.
   - A second run, or any run when a super admin already exists, is refused.

4. Remove `ALLOW_INITIAL_ADMIN_SEED` from the server environment immediately
   after success. Bootstrap is then disabled for good; later administrators
   are added by `pnpm admin:create` (below) from an authenticated super admin.

5. Sign in at `/admin/login` with the email and password. Because the account
   has a verified phone, the password step sends a mobile code and only the
   correct code creates the session (5-minute, single-use challenge). If the
   code never arrives, check the SMS provider before retrying — the password
   was accepted, no session exists yet.

Troubleshooting: "Super admin bootstrap runs only in production" →
`NODE_ENV` is not `production` on this terminal. "SMS verification is not
available" → configure BulkSMSBD first. "A super admin already exists" →
bootstrap is finished; use `pnpm admin:create --actor <email>`.

For later administrators, an authenticated super admin runs
`pnpm admin:create --actor <your email>`: it re-checks that actor's password,
keeps least privilege (new admins are never created as super admins), and
records the role change in `AdminAuditLog`. Public registration cannot create
admins of any kind.

## Later admins: authorized CLI

```bash
pnpm admin:create                          # first run only: bootstrap prompt
pnpm admin:create --actor owner@example.com  # later runs
```

The CLI:

1. Checks whether a super admin exists. If none, it offers the bootstrap path.
2. Otherwise asks for the super admin email (`--actor`) and password, verifies
   the hash and requires `role=ADMIN` and `isSuperAdmin=true`.
3. Asks for the new email, name and the password twice. Nothing is echoed,
   stored or printed.
4. Refuses an email that is already used by any account.
5. Creates a normal `ADMIN` (not a super admin) and writes
   `ADMIN_PROVISION_CREATE` with `actorUserId` of the authorizing account.

Non-interactive use (automation, a scripted server run) works by piping lines:
super-admin password, email, name, password, password.

## Environment variables

| Variable | Purpose |
|---|---|
| `ALLOW_INITIAL_ADMIN_SEED` | must be `true` for a production bootstrap run |
| `AUTH_ADMIN_LOGIN_IP_LIMIT` | password sign-in attempts per IP per 15 min (default 10) |

`.env.example` lists the names with empty values. No secret is committed, logged
or returned by an API.

## Security rules

- Public signup can never produce `ADMIN` or `STAFF`: the OTP flow writes
  `CUSTOMER` (or `SELLER` only after approval).
- No endpoint accepts a role or `isSuperAdmin` value. The profile update
  endpoint accepts only `name` and `email`; the global validation pipe rejects
  extra fields.
- Passwords use **Argon2id** (64 MiB, 3 iterations, parallelism 4) for every
  admin account created by bootstrap, seed and CLI, stored as `$argon2id$...`.
  Customer and seller password sign-ups still use scrypt; `verifyPassword`
  recognises both formats, so existing accounts keep signing in.
- Login is timing-equalized: an unknown email still pays for one hash
  comparison, and every failure returns the same message.
- `isActive=false` blocks sign-in and existing sessions.
- Only `ADMIN`/`STAFF` accounts with a password can use `/auth/admin/login`.
  A customer with a password cannot enter the console.
- Every admin API re-checks the session role in the database; route protection
  in the browser is never the only barrier.
- Audit: `AdminAuditLog` rows record who did what. Authentication events go to
  the structured auth log with masked phones and no secrets.

## Production procedure

1. Migrate: `pnpm --filter @anan/api exec prisma migrate deploy`.
2. Set `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` as service secrets.
3. Run the seed once with `ALLOW_INITIAL_ADMIN_SEED=true`, then remove the flag
   and the two variables.
4. Sign in at `/admin/login`, then create further admins with
   `pnpm admin:create --actor <your email>` on an authorized server.
5. Keep at least two super admins in different hands before launch.

## Recovery

- Locked out, forgot the password: connect to the database server and run
  `pnpm --filter @anan/api admin:create --actor <another super admin>` to add a
  new administrator, or reset one hash deliberately with a small script that
  calls `hashPassword` from `apps/api/src/modules/auth/password.ts`. Never edit
  a hash by hand.
- Seed refuses because another super admin exists: that is expected; use the
  CLI.
- Admin account suspended by mistake: set `isActive=true` for that user id, then
  sign in again.
- Lost the only super admin account: promote an existing trusted ADMIN directly
  in the database (`UPDATE "User" SET "isSuperAdmin" = true WHERE email = ...`)
  as a break-glass step, then record the change.

## Tests

`apps/api/src/modules/auth/admin-provisioning.spec.ts`,
`apps/api/src/modules/auth/admin-bootstrap.spec.ts`,
`apps/api/src/modules/auth/password-auth.spec.ts` and
`apps/api/src/modules/auth/admin-login.spec.ts` cover: hash format and password
policy, seed create/idempotence, no promotion of a customer or seller, refusal
of a second bootstrap, production flag, additional-admin creation with the
actor recorded, non-super-admin and inactive actors refused, duplicate emails,
CLI actor authorization, correct/wrong/unknown/suspended password logins, and
role isolation for admin, seller and customer sessions. The bootstrap suite
also covers: production-only refusal without the flag, phone-proof failure
creating nothing, Argon2id storage with the plaintext password absent, second
bootstrap refused, and admin password sign-in issuing no session until the
mobile code is consumed (single-use challenge).

Verified locally against a disposable PostgreSQL database: seed ran twice
(second run created nothing), CLI created an administrator with an audit row,
`/auth/admin/login` answered 200 for the owner and 401 for a wrong password,
unknown email and suspended account, `/auth/session` returned `ADMIN` +
`isSuperAdmin`, and a customer session got 401 from `/admin/notifications`.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Seed prints "Skipped initial admin" | `INITIAL_ADMIN_EMAIL` / `INITIAL_ADMIN_PASSWORD` are empty |
| `Initial admin provisioning is disabled` | production run without `ALLOW_INITIAL_ADMIN_SEED=true` |
| "This email already belongs to a customer or seller" | pick another email; promotion is deliberately blocked |
| "A super admin already exists" | use `pnpm admin:create --actor <super admin email>` |
| "Only a super admin can create another administrator" | the actor is a normal ADMIN |
| Login says "Email or password is incorrect" | wrong password, unknown email, or the account has no password (OTP-only) |
| Login says "This account is suspended" | `User.isActive` is false |
| Login says "cannot open the admin console" | the account role is CUSTOMER or SELLER |
| 429 on login | IP limit; wait for the window (`AUTH_ADMIN_LOGIN_IP_LIMIT`) |

## First admin sign-in with no second factor (2026-12-18)

An ADMIN/STAFF account can exist with a password but no authenticator app and
no verified phone (for example the first seed account). Password login never
opens a session for such an account. When the deployment can encrypt TOTP
secrets (`MFA_ENCRYPTION_SECRET` or `OTP_HASH_SECRET` is set), the password
step returns a short-lived (10-minute) single-purpose setup token instead of a
session:

1. `/admin/login` posts the email and password to `/api/auth/password/login`
   with `workspace: "ADMIN"` and gets `mfaSetupRequired: true` plus
   `mfaSetupToken` (no `sessionToken`).
2. The form calls `POST /api/auth/admin/totp/setup/begin` with the setup token
   and the password again. The API stores an encrypted pending secret and
   returns the base32 secret and `otpauth://` URI.
3. The owner scans the QR code with Google Authenticator (or another TOTP app), or copies/enters the secret key with the Copy button, then the form calls
   `POST /api/auth/admin/totp/setup/confirm` with the setup token, password and
   the first 6-digit code. Only now is the session created (`anan_session`
   cookie), TOTP switched on (recovery codes shown once) and the setup token
   spent.

A verified phone is used as the second factor only when an SMS provider is
configured (`OTP_PROVIDER` is not `none`); otherwise the same TOTP setup step
is offered. If neither SMS nor TOTP encryption is configured, the login is
refused (fail closed) as before.

## Two-step sign-in (TOTP), recovery codes and staff permissions (2026-12-13)

MFA is no longer just two columns. An ADMIN/STAFF account enrols an
authenticator app from **Admin console → Two-step sign-in** (`/admin/security`):

- `POST /auth/admin/totp/begin` (password required) returns a base32 secret and
  an `otpauth://` link. The secret is stored AES-256-GCM encrypted with
  `MFA_ENCRYPTION_SECRET` (falls back to `OTP_HASH_SECRET` locally).
- `POST /auth/admin/totp/confirm` (password + first 6-digit code) turns TOTP
  on and returns 10 one-time recovery codes (`XXXX-XXXX`, SHA-256 hashed at
  rest, shown once). Other sessions are revoked.
- Login then challenges with `mfaMethod: "TOTP"`; a TOTP code (±1 step), a
  phone OTP (not enrolled) or a recovery code all work at
  `POST /auth/admin/login/mfa`. A challenge allows at most 5 wrong attempts.
- `POST /auth/admin/totp/disable` and `…/recovery-codes/regenerate` need the
  password plus a current code; every change revokes the other sessions and
  writes an `AdminAuditLog` row.

Staff permissions: `AdminPermission` rows grant named permissions
(`staff:manage`, `sessions:manage`, `payments:manage`, `finance:manage`,
`platform:manage`, `catalog:manage`, `content:manage`, `digital:manage`,
`social:moderation`, `membership:view`). A super admin and any ADMIN account
have all of them with no rows; a STAFF account needs the explicit row (the
canonical name, or a legacy alias such as `PAYMENTS_REVIEW`, `PLATFORM_WRITE`,
`PRODUCT_REVIEW` or `CMS_PUBLISH`, which `LEGACY_PERMISSION_ALIASES` in
`admin-permissions.ts` still honours). Enforcement is centralised in
`AdminAccessService` (`anyAdmin` / `require` / `anyOf` in
`apps/api/src/modules/auth/admin-access.service.ts`): every admin service
resolves its actor there instead of looking up the session and permission
rows itself, and a refusal is written to the structured auth log as
`session.admin_permission` / `missing-permission`.
`SessionService.requireAdminPermission(authorization, permission)` delegates
to the same guard; the admin session list/revoke uses `sessions:manage`.
Granting access is a super-admin row insert, never a code change.

| MFA state | What login asks for |
|---|---|
| Not enrolled | session immediately (verified phone) or phone-OTP challenge |
| Enrolled | TOTP code, or an unused recovery code |
| Code entered wrong 5 times | challenge is burnt; start login again |

RBAC unification (2026-12-13, uncommitted on this branch): the per-service
authorization checks were replaced by the central guard. Service → permission
map: reviews/categories/preorder-admin/admin-products/admin-seller-applications/
product-images/admin-notifications (returns + inbox)/admin-orders/chat →
`catalog:manage`; payments → `payments:manage`; mfs/platform-write/delivery/
meta-ads/outbox → `platform:manage`; digital → `digital:manage`; social →
`social:moderation`; membership → `membership:view`; CMS → `content:manage`
("canManage/canReview/canPublish" now derive from that one permission).
`StoreAuth.admin()` stays `anyAdmin` (read-only surfaces used by finance/payouts
and promotions) rather than a narrow catalog bind. One tightening: admin orders
now require `catalog:manage` (before, any ADMIN/STAFF session passed), and a
preorder admin with the row can now be STAFF (before, `role === "ADMIN"` only).
No migration or data backfill is needed: ADMIN/super-admin accounts pass with
no rows, and rows already granted keep working through the alias map.
Verified: full API Jest 52 suites / 485 tests, `nest build`, `tsc --noEmit`,
and live HTTP on the rebuilt local API (demo ADMIN with no rows → 200 on
`/admin/payments/review`, `/cms/admin/overview`, `/admin/platform`; CUSTOMER
token and missing token → 401). Not verified: a real STAFF account in
PostgreSQL (no seeded STAFF exists) and a green CI run on the exact head.
