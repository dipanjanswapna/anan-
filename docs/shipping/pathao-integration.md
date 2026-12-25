# Pathao Courier integration

Pathao is one of the six providers in the shared delivery module. This page
records what the Pathao-specific work has built and what it has not built yet.
Read with [courier permissions](courier-permissions.md) and
[the delivery audit](delivery-system-audit-2026-12-25.md).

## Phases

| Step | Scope | State |
|---|---|---|
| P3 | Admin permission switches and seller account approval UI | Done on this branch (see `courier-permissions.md`) |
| P4 | Central Pathao account, token lifecycle, store sync, health log | Done on this branch (this page) |
| P5 | Booking wired to the resolved account; one Pathao client (no duplicate) | Done on this branch (this page) |
| P5 | Seller Pathao account connect + store management UI | Not started |
| P6 | Location cache, `POST /v2/stores`, price-plan quote with snapshot, bulk booking | `POST /v2/stores` + empty-store booking block done; rest not started |
| P7 | Tracking sync, webhook handshake and event map | Not started |
| P8 | COD ownership, remittance and reconciliation | Not started |
| P9 | Integration and security tests | Not started |
| P10 | Production readiness | Not started |

## What P4 adds

| Piece | Path |
|---|---|
| Pure rules + tests | `apps/api/src/modules/delivery/pathao/pathao-rules.ts` + `.spec.ts` |
| HTTP wrapper (documented endpoints only) | `pathao/pathao-http.ts` |
| Token lifecycle + lock + tests | `pathao/pathao-token.service.ts` + `.spec.ts` |
| Central account, stores, health + tests | `pathao/pathao-accounts.service.ts` + `.spec.ts` |
| Admin routes | `pathao/pathao.controller.ts` |
| Admin page | `/admin/delivery/pathao` (`components/admin-pathao-account.tsx`) |
| Schema | `CourierAccount`, `PathaoToken`, `PathaoStore`, `CourierApiHealthLog` |
| Migration | `20261229000000_pathao_central_accounts` (append-only, unapplied here) |

## Admin API (new)

All routes need an Admin session with `PLATFORM_MANAGE`. A reply never
contains a credential, a token or a header value.

```
GET   /api/v1/admin/delivery/pathao/accounts
POST  /api/v1/admin/delivery/pathao/accounts
PATCH /api/v1/admin/delivery/pathao/accounts/:id
POST  /api/v1/admin/delivery/pathao/accounts/:id/test
POST  /api/v1/admin/delivery/pathao/accounts/:id/refresh
GET   /api/v1/admin/delivery/pathao/stores?accountId=
POST  /api/v1/admin/delivery/pathao/accounts/:id/stores/sync
GET   /api/v1/admin/delivery/pathao/health?accountId=
```

The web proxy allow list at `apps/web/src/app/api/admin/delivery/[...path]/route.ts`
forwards `/pathao/*` (GET, POST, PATCH).

## Central account rules

- One central Pathao account per provider (`@@unique([provider, isCentral])`).
- Four credential fields are required: `PATHAO_API_KEY`, `PATHAO_API_SECRET`,
  `PATHAO_USERNAME`, `PATHAO_PASSWORD`. They are stored as one AES-256-GCM blob
  through the same helper seller accounts use. The API returns the saved field
  **names** only.
- `environment` is `production` or `sandbox`. It chooses the host:
  `https://api-hermes.pathao.com` or `https://courier-api-sandbox.pathao.com`
  (override with `PATHAO_API_BASE_URL` / `PATHAO_SANDBOX_BASE_URL`).
- Creating, updating, testing and refreshing each write one `AdminAuditLog` row.

## Token lifecycle

`PathaoToken` holds one pair per scope: `CENTRAL:<accountId>` or
`SELLER:<sellerCourierAccountId>`. A central token is never used for a seller
scope, or the other way round.

1. A stored access token with more than 60 seconds left is reused.
2. Otherwise, if a live refresh token exists, `POST /v2/refresh-token` is called
   with the stored refresh token.
   - Success: the new access token, the new refresh token, `expiresAt` and
     `refreshExpiresAt` are written together, `version` goes up by one.
   - Refusal: `failureReason` and `lastFailedAt` are stored and the route answers
     `PATHAO_REAUTH_REQUIRED`. The Admin page shows `Token refresh failed`.
3. If no refresh token is stored, the service signs in with the stored merchant
   credentials through `PathaoHttp.issueToken` (the single Pathao client). If
   the login reply carries `refresh_token`, it is stored encrypted with its
   expiry; when the reply has none, no refresh token is invented and the expiry
   is the documented 3600 seconds from issue. A failed login answers
   `PATHAO_LOGIN_FAILED`.

Concurrency: the refresh runs inside one transaction after
`SELECT … FROM "PathaoToken" WHERE "accountKey" = … FOR UPDATE`. A second worker
waits, then sees the rotated token and reuses it. The test suite proves one
refresh call for two simultaneous callers.

Known limit: the row lock is held while the provider call runs (10 s HTTP
timeout). If the write after a successful rotation were lost, the spent single-use
refresh token forces the login fallback on the next request.

Whether a real login returns a refresh token has not been checked against a
live account (no credentials here). If it does, the next expiry rotates through
`POST /v2/refresh-token` (tested with a login reply that carries a refresh
token). If it does not, the flow is sign in, reuse, sign in again. Do not claim
rotation is live until a real login reply shows a refresh token.

## Store sync and approval

- `POST /v2/stores` list is read with `GET /v2/stores`.
- Stored fields: store id, name, address, city, zone, hub, active, default store,
  default return store.
- Provider approval is separate from ANAN approval:

  | Situation | `approvalState` |
  |---|---|
  | Store is in the list and `is_active = 1` | `APPROVED` |
  | Store is in the list and not active | `INACTIVE` |
  | Store we submitted, not in the list yet | keeps `SUBMITTED` / `PENDING_PROVIDER_APPROVAL` |
  | Anything else | `UNKNOWN` |

- An Admin click never sets `APPROVED`. Only provider evidence does.
- Creating a store uses `POST admin/delivery/pathao/accounts/:id/stores` (`CreatePathaoStoreDto`: name, contact name, contact number, optional secondary contact/OTP number, address, Pathao city/zone/area IDs, optional default flag). The reply is stored as `PENDING_PROVIDER_APPROVAL` unless the provider marks it active; the store list is then synced when `syncAfterSubmit` is not false. Admin screen `/admin/delivery/pathao` shows a “Create pickup store” form.
  for it are not exposed. See the remaining list below.

## Health log

`CourierApiHealthLog` stores one row per test, refresh or store sync: action,
ok, HTTP status, latency, a typed error code and the provider's short message.
No request body, header, credential or token is written.

## What P5 changes: booking uses the resolved account, one Pathao client

| Before | After |
|---|---|
| `bookDelivery` signed in with server env keys (`createPathaoToken`) and booked through RouteXpress | Booking uses the account the resolver picked: the seller's approved account (`SELLER:<id>` token scope) or the ANAN central `CourierAccount` (`CENTRAL:<id>` token scope). No env-key login. |
| Token was created per call and thrown away | Token comes from `PathaoTokenService.accessToken` for that scope (reuse, refresh, login) |
| Two Pathao HTTP stacks: RouteXpress Pathao + `PathaoHttp` | One client: `PathaoHttp` (`issueToken`, `refreshToken`, `stores`, `createOrder`, `orderInfo`). RouteXpress is no longer configured or used for Pathao booking, status, login or webhook verify. |
| RouteXpress used hardcoded production host for Pathao | Host comes from the scope's environment (`pathaoBaseUrl`) |
| Pathao webhook verified by the library | `verifyPathaoWebhook` in `pathao-rules.ts`: constant-time compare of `X-Pathao-Merchant-Webhook-Integration-Secret`, or HMAC-SHA256 of the raw body in `X-PATHAO-Signature` |
| Store ID was `ids.pathaoStoreId ?? setting.storeId` for every account | Seller booking: seller store setting. Central booking: the central account's approved active `PathaoStore` (default store first), then `CourierSetting.storeId`. A seller store ID is never sent with the central account. |
| Weight fixed at 0.5 kg | Seller parcel weight in kg, clamped to the documented 0.5–10 kg window (`pathaoOrderWeightKg`) |

Refusals: if policy chooses CENTRAL and no active central account with
credentials exists, booking fails with 503 `PATHAO_ACCOUNT_NOT_CONFIGURED` and
no provider call is made. The same check refuses a seller scope with empty
credentials. `refreshStatus` reads the shipment's own account of record
(`accountType` + `sellerCourierAccountId`), so a later preference change never
moves an old shipment to another account.

Seller connection test (`testCourier`) calls `testPathaoCredentials`, a real
login through the same single client that books nothing.

## What is still NOT done

- Store creation is wired; location cache, price-plan quote snapshot and bulk booking are still open
  (`/v2/merchant/city-list`, zone list, area list) yet. Pathao city/zone still
  comes from the seller identifier settings, not from a verified mapping.
- No price-plan quote, bulk booking, reverse pickup or batch tracking yet.
- No seller-facing Pathao account/store screen yet.
- The Pathao webhook handshake and event map are not built yet (P7). The
  existing `/api/v1/delivery/webhooks/pathao` route verifies with
  `PATHAO_WEBHOOK_INTEGRATION_SECRET`. The secret value that was pasted into the
  request must not be used; set a new secret in the Pathao panel and in the API
  environment.
- The migration was not applied to a real database here, and no Pathao call was
  made (no credentials).

## Checks run for P4

- `prisma validate` 0, `prisma generate` 0.
- API `tsc --noEmit` 0, `nest build` 0.
- Jest `src/modules/delivery` + `cod-payout-recon.spec.ts`: 7 suites / 68 tests pass (adds
  `pathao-rules.spec.ts`, `pathao-token.spec.ts`, `pathao-accounts.spec.ts`).
- Web `tsc --noEmit` 0, ESLint 0 on changed files.
- Not verified: browser run of `/admin/delivery/pathao`, live API with database,
  migration replay, any Pathao response.


## 11. Pathao partial follow-up (2026-12-26)

- Store approval rule fixed: `POST /v2/stores` creation now always stores the
  row as `PENDING_PROVIDER_APPROVAL` with `approvedEvidenceAt = null`, even if
  the creation reply carries `is_active`. Only `GET /v2/stores` evidence can
  mark a store `APPROVED`.
- Location cache: new model `PathaoLocationCache` (migration
  `20270104000000_pathao_location_cache`, unapplied here). `PathaoHttp` has
  documented city/zone/area list calls; Admin routes
  `POST admin/delivery/pathao/accounts/:id/locations/sync` and
  `GET admin/delivery/pathao/locations?kind=&parentId=` fill and read the cache
  (bounded: 100 cities, 30 zones per city, 100 areas per zone, audited).
- Webhook event map: `pathaoEventMapping` maps picked, in_transit,
  out_for_delivery, delivered, returned, cancelled/failed; unknown stays
  UNKNOWN and never moves a shipment to delivered. Webhook route already
  verifies the shared secret header or HMAC-SHA256 over the raw body.
- Still open: price-plan quote snapshot, bulk booking, reverse pickup, batch
  tracking, seller Pathao screen UI, Admin UI for the location cache, live
  Pathao verification.

Follow-ups worth doing next: seller Pathao city/zone/area picker powered by
the cache; quote snapshot stored on the shipment before booking; bulk booking
with per-parcel results; reverse pickup request; batch tracking worker.

## 12. Pathao launch follow-ups (2026-12-26)

### Shipped in this branch
- Cached Pathao city/zone/area picker for sellers: `GET /sellers/me/delivery/pathao-locations?kind=CITY|ZONE|AREA&parentId=` reads `PathaoLocationCache` only. Seller screen: `seller-pathao-locations.tsx` inside Seller → Delivery.
- Immutable booking quote snapshot: `buildQuoteSnapshot` stores provider, weight, COD, customer delivery fee, pickup and recipient district/division and the provider location IDs on `CourierShipment.quoteSnapshot` / `quoteSnapshotAt`. Migration `20270106000000_quote_snapshot`.
- Location cache unit tests (`pathao-locations.spec.ts`) and snapshot tests (`quote-snapshot.spec.ts`).

### Follow-up ideas, in order
1. **Bulk booking** with a per-parcel result row (booked / refused / already booked) and one idempotency key per order.
2. **Reverse pickup** request for return parcels, with a Pathao reverse-order payload checked against the provider docs first.
3. **Batch tracking worker** that polls Pathao order info for open shipments in bounded pages, with backoff and no duplicate events.
4. **Admin location cache screen** showing cached counts, last sync time and a Sync button.
5. **Seller Pathao store form** that uses the new picker to fill `cityId`/`zoneId`/`areaId` and submits through the existing store route.
6. Show `quoteSnapshot` on the Admin shipment detail so support can answer "what was quoted".

## 13. Bulk booking and batch tracking (2026-12-26)

- Bulk booking: `POST /sellers/me/delivery/orders/bulk-book` with 1–20 order
  ids and one provider. Each order is booked on its own; the reply has one row
  per order with `ok`, `skipped` (already booked) and a short message. No
  transaction spans orders, so a refusal never hides a successful booking.
- Batch tracking: `PathaoTrackingWorker` polls open PATHAO shipments, oldest
  update first, default 25 per tick with a 350 ms gap. It uses the account that
  booked each parcel and the shared `applyStatusUpdate` path. Env:
  `PATHAO_TRACKING_ENABLED`, `PATHAO_TRACKING_INTERVAL_MS`,
  `PATHAO_TRACKING_BATCH`.
- Still open: reverse pickup (needs confirmed provider endpoint), seller bulk
  booking screen, worker Jest test, live provider run.

### Follow-ups
1. Reverse pickup once Pathao documents the reverse-order endpoint.
2. Seller bulk booking screen using the new route.
3. Worker Jest test with a mocked client and Prisma.
4. Admin view of tracking worker health and last tick.
