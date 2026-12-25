# ANAN delivery infrastructure — repository audit and implementation roadmap

Date: 2026-12-25. Branch: `freebuff/418b6db79c0a9ee1b4324115`.
Scope: the brief "ANAN — Full Delivery & Courier Management System".
This document is the Phase 1 deliverable. No production code was changed to
produce it. Every statement below comes from the source, the Prisma schema, the
migrations or the existing docs; nothing is assumed.

Read with `agents.md`, `project_spec.md`, `feature_status.md` and
`known_issues.md`. Those files stay authoritative.

---

## 1. Existing architecture report

ANAN is a pnpm 10 monorepo on Node >= 22. It is a modular monolith, not
microservices:

| Part | Path | Technology |
|---|---|---|
| Web | `apps/web` | Next.js 15 App Router, React 19, TypeScript, Tailwind |
| API | `apps/api` | NestJS 10, class-validator DTOs, Joi config |
| Database | `apps/api/prisma` | PostgreSQL 16/17, Prisma 6, append-only migrations |
| Media worker | `services/social-media-worker` | Python/FastAPI (not used by delivery) |

Request path for every delivery action:

```
Browser (admin/seller/customer page)
  -> same-origin Next.js route handler (cookie -> Bearer)
  -> NestJS controller in modules/delivery
  -> DeliveryService / SellerCouriersService
  -> CourierClient (RouteXpress) or Prisma
```

Rules the existing code already follows, and that this work must keep:

- The browser never holds a raw session token. The Next.js proxy reads the
  HttpOnly `anan_session` cookie and sends `Authorization: Bearer <token>`.
- No Prisma call from web code.
- Money is integer paisa (`BigInt`).
- Role, ownership and state are enforced in the service, not the page.

### Delivery module today

`apps/api/src/modules/delivery` (12 files, about 7,500 lines):

| File | Responsibility |
|---|---|
| `courier-providers.ts` | Six provider keys, labels, slugs, env-var names, credential read, taka/paisa helpers, constant-time secret compare |
| `courier-client.ts` | RouteXpress wrapper: book, cancel, fetch status, probe connection, webhook verify/parse, RedX store/area/charge helpers, status normalisation |
| `courier-webhook-replay.spec.ts` | Webhook dedupe/replay test |
| `delivery.service.ts` | Admin overview, settings, rates, free-delivery rules, shipments, owner-rider assignments, COD settlements, returns, seller booking, tracking, webhooks, finance report (2,565 lines) |
| `delivery.controller.ts` | Three controllers: `admin/delivery`, `delivery` (public + webhooks), `sellers/me/delivery`; 59 routes |
| `seller-couriers.service.ts` | Seller-owned accounts, pickup addresses, preferences, booking options, resolved per-shipment credentials |
| `seller-courier-crypto.ts` | AES-256-GCM encrypt/decrypt of seller credential blobs |
| `public-delivery-quote.ts`, `paperfly-charge.ts` | Public quote engine and PaperFly zone estimate |
| `dto/` | Validation classes for every delivery route |

### Authentication and authorisation today

- Sessions: `CustomerSession` rows keyed by SHA-256 token hash; role comes from
  `User.role`, seller context needs `SellerProfile.status = APPROVED`.
- Admin: `AdminAccessService.require(authorization, permission)`. Delivery
  admin routes use `PLATFORM_MANAGE`. Admin rows are audited in
  `AdminAuditLog`.
- Seller isolation today: every seller query is filtered by
  `seller.id` taken from the session. No route takes a `sellerId` from the
  client for seller-scoped work.
- Webhooks: per-provider shared secret in server env, constant-time compare or
  the library's signature check, then `CourierWebhookEvent` unique
  `(provider, dedupeKey)` stops a replay.

### Background work

There is a `WorkerRunner` and scheduled jobs elsewhere in the API (outbox,
media sweep, analytics flush, unused-order sweeps). No delivery job is
registered: tracking refresh is on-demand only (`POST
sellers/me/delivery/orders/:id/refresh-status`), and EcoCourier, which has no
webhook, has no scheduler.

---

## 2. Existing feature inventory

Verified present in source:

| Capability | Where |
|---|---|
| Six providers under one client | `courier-client.ts`, `routexpress-bd ^1.2.1` |
| Provider on/off switch, environment, store | `CourierSetting`, `PATCH admin/delivery/settings/:provider` |
| Platform (ANAN) credentials | Server env only, read per call |
| Seller-owned accounts, encrypted at rest | `SellerCourierAccount`, `seller-courier-crypto.ts` |
| Seller connection test | `POST sellers/me/delivery/courier-accounts/:provider/test` |
| Seller pickup addresses (multi, default) | `SellerPickupAddress` + 5 routes |
| Seller booking preferences (MANUAL/AUTOMATIC) | `SellerCourierPreferences` |
| Per-shipment booking with idempotency | `CourierShipment.idempotencyKey` (unique), `bookingReference` |
| Booking attempt history | `CourierBookingAttempt` (append-only) |
| Single booking | `POST sellers/me/delivery/orders/:id/book` |
| Cancel / return request | `POST orders/:id/cancel-booking`, provider capability respected |
| Status refresh | `POST orders/:id/refresh-status` |
| Webhooks for five providers | `POST delivery/webhooks/:provider`, dedupe, verify |
| Status normalisation | `mapProviderStatus` -> `ShipmentStatus` (7 internal states) |
| Tracking timeline for buyer | `ShipmentEvent` + `GET customers/me/orders/:orderId/delivery` |
| Multi-vendor split | One `SellerOrder` + one `CourierShipment` per seller per parent order |
| Owner-rider delivery | `DeliveryAssignment`, `/rider/dashboard`, `PATCH rider/assignments/:id` |
| Failed delivery + retry | `DeliveryFailureAttempt`, `POST orders/:id/retry-delivery` |
| Return parcel workflow | `ReturnShipment` + `PATCH admin/delivery/return-shipments/:id` |
| COD ledger | `CodSettlement` with 8 states, Admin reconcile route |
| Delivery pricing | `DeliveryRate`, `DeliveryFreeRule(+Target)`, `DeliverySubsidy(+Reversal)` |
| Admin screens | `/admin/delivery` (`components/admin-delivery.tsx`) |
| Seller screen | `/seller/delivery` (`components/seller-delivery.tsx`) |
| Admin sees seller account status only | `GET admin/delivery/seller-couriers` |

---

## 3. Missing feature inventory (gap analysis)

Ordered by the brief's section. "Missing" means no code path was found.

### 3.1 Permission engine — MISSING (brief §6D, §8)

- No global switch "allow seller-owned credentials". A seller can connect an
  account today whatever Admin policy says.
- No provider-wise seller permission. `CourierSetting.enabled` is a global
  provider switch only.
- No seller-wise permission row: no per-seller allow/deny, shipment limit,
  allowed-provider list or pickup restriction.
- No `CourierPermission` model.
- Booking access is decided by `SellerCouriersService.bookingAccess()`: if the
  seller has an active account row, that account is used; otherwise the
  platform account is used when the provider is enabled and has keys. The
  platform fallback is therefore unconditional — there is no
  "central fallback disabled" case.
- None of the brief's error codes exist (`PROVIDER_DISABLED`,
  `SELLER_PERMISSION_DENIED`, `CENTRAL_FALLBACK_DISABLED`, …). Booking refusals
  come back as free-text 409 messages.

### 3.2 Seller account approval centre — MISSING (brief §6E)

`SellerCourierAccount.connectionStatus` (`UNTESTED`/`CONNECTED`/`FAILED`) is a
technical probe result, not an approval. Consequences:

- No `PENDING`/`APPROVED`/`REJECTED`/`SUSPENDED` state.
- A seller books as soon as a test passes, with no Admin review.
- No admin notes, reject reason, correction request or immutable approval
  history (`CourierAccountApproval` does not exist).

### 3.3 Central account management — PARTIAL (brief §6C)

Platform credentials live only in server env (`COURIER_ENV_VARS`). There is no
`CourierAccount` model, so there is no Admin create/edit/suspend/revoke/rotate
of a named central account, no "default account", no per-account pickup
configuration, no usage statistics and no account activity view. Rotation
means a redeploy — acceptable for one account per provider, not for the
brief's multi-account central model.

### 3.4 Account-type snapshot and resolver — MISSING (brief §8)

- `CourierShipment.sellerCourierAccountId` records which seller account was
  used, but there is no `accountType` (`SELLER`/`CENTRAL`), no
  `ShipmentAccountSnapshot` row, and no stored reason for the selection.
- There is no `CourierAccountResolver` with ordered rules and typed reasons.
  Selection is inline in the booking method.

### 3.5 Capability registry — MISSING (brief §4)

Capabilities are implicit in `switch` branches. Nothing shows, per provider,
which operations are supported, so the UI cannot honestly hide unsupported
actions (for example Pathao cancellation).

### 3.6 Bulk booking — MISSING (brief §7D, §11)

No bulk route and no bulk UI. Orders are booked one at a time.

### 3.7 Provider health, API logs, webhook event admin views — MISSING (brief §6B, §13)

- No stored "last successful / last failed API request", no provider error log
  table, no health monitor.
- `CourierWebhookEvent` rows are written but no Admin route lists them.
- No dead-letter view for failed webhook processing.

### 3.8 Delivery dashboard — PARTIAL (brief §6A)

`adminOverview` returns provider toggles, active shipment count, today's
bookings and a status breakdown. The brief's full metric set (booking
success/failed, pickup pending, COD pending/received, courier payables, seller
payables, provider API errors, suspended accounts) and its nine filters
(including date range, account type, districts, COD status) are not all there.

### 3.9 Scheduled synchronisation — MISSING (brief §13)

No tracking-sync job, no booking-reconciliation job, no COD-reconciliation job,
no health job. EcoCourier depends on manual refresh today.

### 3.10 Internal status model — PARTIAL (brief §12)

`ShipmentStatus` has 7 values. The brief lists 22 (`DRAFT`, `BOOKING_PENDING`,
`BOOKING_FAILED`, `PICKED_UP`, `AT_HUB`, `DELIVERY_ATTEMPTED`,
`RETURN_REQUESTED`, `LOST`, `DAMAGED`, `EXCEPTION`, …). Provider status is
stored in `providerStatus` (good), events are append-only (good), but events
carry no `source` distinction beyond `COURIER`/`SELLER_MANUAL`/`SYSTEM` and no
verification result or provider event id.

### 3.11 COD for central vs seller-owned accounts — PARTIAL (brief §16)

`CodSettlement` records expected/collected/remitted/payable/commission and an
Admin reconcile action exists, but it does not branch on account ownership.
There is no `CourierCODTransaction`, `CourierRemittance`,
`CourierReconciliation` or `SellerCourierSettlement`, and no provider
settlement-evidence record.

### 3.12 Audit logging for delivery — PARTIAL (brief §22)

Admin actions go to `AdminAuditLog`; there is no delivery-specific
`CourierAuditLog`, and credential rotation, approval and permission changes
(delivery) do not exist yet to log.

### 3.13 Tests — THIN (brief §23)

Only `courier-webhook-replay.spec.ts` covers delivery. No resolver,
permission, crypto, validation, pricing or reconciliation spec; no
cross-seller IDOR spec for delivery routes.

---

## 4. Database relationship report

Existing models relevant to delivery (all in `apps/api/prisma/schema.prisma`):

```
User 1-1 SellerProfile 1-n SellerOrder 1-1 CourierShipment
SellerOrder 1-1 CourierShipment        (sellerOrderId unique)
SellerOrder 1-n ShipmentEvent           via shipment
CourierShipment 1-n CourierBookingAttempt
CourierShipment 1-n DeliveryFailureAttempt
CourierShipment 1-1 CodSettlement
CourierShipment 1-n ReturnShipment
SellerProfile 1-n SellerCourierAccount     (unique [sellerId, provider])
SellerProfile 1-n SellerPickupAddress
SellerProfile 1-1 SellerCourierPreferences
CourierSetting 1-1 CourierProvider (enum, unique per provider)
CourierWebhookEvent unique [provider, dedupeKey]
Parent Order 1-n SellerOrder 1-1 CourierShipment  -> multi-vendor split already correct
```

Constraints worth noting:

- `CourierShipment.sellerOrderId` unique: one parcel per seller order. This is
  correct for the current model and must be kept (or explicitly widened if
  multi-parcel per order is added).
- `idempotencyKey` and `bookingReference` unique: duplicate booking is blocked
  at the database.
- `CourierShipment.provider + consignmentId` indexed, not unique. The brief
  asks for per-account uniqueness; that needs `sellerCourierAccountId` (or the
  future central account id) in the key.
- `CodSettlement.expectedAmountPaisa`, commission and payable are `BigInt`.
- No `accountType` column, no approval table, no permission table.

Migration convention: one timestamped SQL file per increment under
`apps/api/prisma/migrations`, append-only, replay-tested on an empty database.
Latest recorded migration in this repo: `20261227000000_admin_tool_runs`.

---

## 5. Integration gap analysis — `routexpress-bd`

- Installed: `routexpress-bd@^1.2.1` in `apps/api/package.json`, resolved in
  `pnpm-lock.yaml`.
- It is an ES module; `courier-client.ts` loads it with a cached dynamic
  `import()` because the API compiles to CommonJS. This is required, not
  optional.
- It returns `ErrorResponse` objects instead of throwing; `unwrap()` converts
  them to exceptions. Keep that.
- Multi-account isolation: the library is constructed per call from an explicit
  config object, so two isolated configurations can run concurrently. The
  current code exploits this by passing seller credential overrides. No global
  mutable state was found.
- Capability differences the code already honours: Steadfast has no cancel
  (return request is used), Pathao has no cancel (clear error), EcoCourier has
  no webhook (manual refresh), PaperFly has no ping (tracking probe),
  Pathao needs a merchant token and store and city/zone ids, RedX needs a
  delivery area id.
- Gaps to close: no `getAccountInfo`/balance surface beyond Steadfast balance
  probe, no serviceability pre-check, no COD/payment-status fetch, no
  capability metadata exported for the UI, no rate-limit/timeout wrapper around
  provider calls.
- Not verified: no live provider call was made in this session. No provider
  credential is present here, and no seller-owned account has been proven
  against a live provider in the existing docs either.

---

## 6. Security risk report

| Risk | State | Severity |
|---|---|---|
| Seller connects credentials with no Admin policy or approval | Open | P1 |
| Platform fallback is unconditional: no policy can forbid central use for a seller | Open | P1 |
| No account-type snapshot, so a permission change can change the meaning of an old shipment | Open (ownership itself is preserved: `sellerCourierAccountId` is not rewritten) | P1 |
| Seller credential blob: AES-256-GCM with `COURIER_CREDENTIAL_SECRET`, falls back to `OTP_HASH_SECRET` | Acceptable; dedicated key not proven in production | P2 |
| No provider-applied timeout/retry cap in `CourierClient` | Open | P2 |
| Provider API errors stored only as free text on the shipment | Open | P2 |
| Webhook: secret or signature checked, dedupe row written; no timestamp window beyond dedupe | Partial | P2 |
| Delivery-specific audit log absent | Open | P2 |
| Cross-seller delivery IDOR tests absent | Open | P1 |
| No masked-credential GET that could leak a secret | OK — credentials are never returned; only field names and status | — |
| No secret in logs | OK in `courier-client.ts` (only provider message text) | — |

---

## 7. Implementation roadmap

Each phase ends with its own migration, tests, typecheck/build and an honest
status update. No phase is called complete without backend, database, frontend,
authorisation and tests.

| Phase | Work | Key new artefacts | Gate |
|---|---|---|---|
| 1 | This audit | this document | Review |
| 2 | Permission engine + account resolver (pure, unit-tested first) | `CourierPermission` model, `courier-permissions.service.ts`, `courier-account-resolver.ts`, typed error codes | Resolver spec covers all 11 error codes, both directions |
| 3 | Seller approval centre | `CourierAccountApproval` model, approval routes, Admin review screen, immutable history | Approve/reject/suspend proofs, refused paths |
| 4 | Central account management | `CourierAccount` model (encrypted), Admin CRUD/rotate/default/usage, `accountType` + `ShipmentAccountSnapshot` | Migration replay, credential never returned |
| 5 | Capability registry + provider health/API log | `CourierCapability` static registry, `CourierApiLog`, Admin capability and log screens | UI hides unsupported actions |
| 6 | Booking engine hardening | pre-booking validator, timeout/reconcile, bulk booking, price snapshot | Timeout-reconcile test, duplicate-block test |
| 7 | Status model + scheduled sync + webhook admin | status enum extension + mapping table, `WorkerRunner` jobs, webhook event and dead-letter views | Job tests, replay test extension |
| 8 | Customer tracking polish | parent order + seller shipment view, tracking link, no internal ids | Customer spec proves no cross-customer read |
| 9 | COD split by account type + settlements | `CourierCODTransaction`, `CourierRemittance`, `CourierReconciliation`, `SellerCourierSettlement` | No settlement without evidence; ledger immutability |
| 10 | Audit log, security tests, docs, production checklist | `CourierAuditLog`, test report, provider matrix, deployment guide | Full checks, production readiness checklist |

Order note: phase 2 must come before 3 and 4, because the approval state is one
of the resolver's inputs. Phase 2 and 5 are pure code and carry the lowest
migration risk, so they are the natural next increment.

### Shared files each phase will touch

`apps/api/prisma/schema.prisma`, `apps/api/src/modules/delivery/*`,
`apps/api/src/app.module.ts` only if a new module appears,
`apps/web/src/components/admin-delivery.tsx`,
`apps/web/src/components/seller-delivery.tsx`,
`apps/web/src/app/api/admin/delivery/[...path]/route.ts` and the seller proxy
allow-list. Every one of these is a listed hot spot and will be reported per
phase.

---

## 8. Acceptance criteria vs today

| Brief criterion | Today |
|---|---|
| Admin configures verified providers | Done (one toggle + env keys) |
| Admin manages central accounts | Not done (env only) |
| Global control of seller-owned credentials | Not done |
| Provider-wise permission | Not done |
| Seller-wise permission | Not done |
| Seller personal credentials when allowed and approved | Half (allowed, not approved) |
| Seller uses central account when permitted | Done, but unconditionally |
| Multiple pickup locations | Done |
| Multi-vendor split | Done |
| Booking, tracking, cancel per capability | Done, silently partial (capability not shown) |
| Consolidated parent-order tracking | Done |
| Return / RTO / failed delivery | Done (return parcel flow; no exchange) |
| COD reconciliation financially reliable | Partial (no account-type split, no remittance evidence model) |
| Existing shipments stay manageable after permission change | Not provable yet (no permission model) |
| Isolation tests pass | Not run (missing) |
| No secrets in logs | Holds by inspection in delivery code |
| Critical operations auditable | Partial (AdminAuditLog only) |

---

## 9. Known limitations to carry forward

- No live provider credentials in this workspace, so no provider call was
  verified here. Existing docs say the same for seller-owned accounts.
- Supabase/Render production exists, but no delivery migration was applied in
  this session.
- `routexpress-bd` documents no EcoCourier webhook; polling is the only
  mechanism.
- Pathao and Steadfast have no parcel-cancel API in the library; the code
  returns a return request or a clear error instead.
- Provider settlement/remittance APIs are not exposed by the library, so COD
  remittance evidence stays Admin-entered until a provider API exists.
