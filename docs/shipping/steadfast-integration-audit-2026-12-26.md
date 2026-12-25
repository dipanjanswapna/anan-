# Steadfast integration — Phase 0 audit (2026-12-26)

Scope: audit the current Steadfast path against the Steadfast API guide and
webhook specification. No code was changed in this phase.

## Security first

A Steadfast API key and secret were pasted in chat. Treat them as leaked.
Revoke them in the Steadfast dashboard, create new keys, and store them only
in the server environment or the encrypted courier-account store. A webhook
auth token must be a separate random secret. No key value is written to this
repository.

## What exists today

| Area | Current state | Evidence |
|---|---|---|
| HTTP client | Steadfast calls go through the third-party `routexpress-bd` client (`createOrder("steadfast")`, `statusByInvoice`, `getOrderStatus`, `updateParcel`), not a direct Packzy API client. Pathao and Paperfly already have their own direct HTTP clients. | `apps/api/src/modules/delivery/courier-client.ts` |
| Credentials | Two env names (`STEADFAST_API_KEY`, `STEADFAST_API_SECRET`). Sellers can save their own encrypted pair in `SellerCourierAccount` (`CREDENTIAL_FIELDS` in `courier-providers.ts`). No central `CourierAccount` flow like Pathao/Paperfly. | `courier-providers.ts`, `seller-couriers.service.ts` |
| Account resolver | Pure `resolveCourierAccount` picks SELLER account or CENTRAL fallback using policy switches and approval status. Central readiness for Steadfast is env-presence only, not a stored central account. | `courier-account-resolver.ts` |
| Booking | Truncates name/address before sending, sends `invoice`, `recipient_name`, `recipient_phone`, `recipient_address`, `cod_amount`, `item_description`, `total_lot`, `delivery_type`. Timeout retry recovers the parcel with `GET /status_by_invoice/{invoice}`. | `courier-client.ts` book case `STEADFAST` |
| Pickup address | `SellerPickupAddress` exists with pickup type, verification status, schedule and snapshot. The Steadfast booking payload does **not** send a pickup address. | `schema.prisma`, `courier-client.ts` |
| Bulk booking / pickup / return / payments / balance / stats / fraud / police stations | Not implemented for Steadfast in ANAN. | no matches in `apps/api/src` |
| Status mapping | Uses the library mapping plus ANAN `mapProviderStatus`. `*_approval_pending` is not treated as final delivered. | `courier-client.ts`, `courier-providers.ts` |
| Webhook | Shared route `POST /api/v1/delivery/webhooks/steadfast`. Verification tries the RouteXpress verifier, then a plain shared-secret header comparison (`authorization` bearer, fallback env/saved secret). No HMAC-SHA256 over raw body, no `Authorization: Bearer` + `X-Signature` pair check, no `Idempotency-Key` use. Body is parsed JSON, not raw bytes. Replay protection uses `CourierWebhookEvent` dedupe key from consignment/status/updated_at/body hash. | `delivery.controller.ts`, `delivery.service.ts` `handleWebhook` |
| Storage | `CourierShipment` has consignment, tracking, provider status, `accountType` snapshot, pickup snapshot, address snapshot version. `CourierWebhookEvent` stores raw parsed body. | `schema.prisma` |
| UI | Seller Courier Partners screen and Admin Delivery screen have Steadfast labels and shared secret field; no Steadfast-specific store/pickup/payment/return screens. | `apps/web/src/components/seller-couriers.tsx`, Admin delivery |

## Gaps against the Steadfast guide

1. Direct client: 21 documented endpoints are not covered. There is no
   `GET /ping`, bulk order, tracking history, parcel states, stats, pickup
   request, return request list, balance, payments, or `GET /police_stations`.
2. Account model: no separate MAIN_ACCOUNT vs BUSINESS_ACCOUNT central
   record with encrypted keys and approval. Central readiness is hardcoded to
   env variables. Env keys become a shared account for every seller, which
   the guide says must not be assumed.
3. Booking payload: `delivery_type` and `item_description`/`total_lot` are
   sent, but the guide only confirms `invoice`, `recipient_name`,
   `recipient_phone`, `recipient_address`, `cod_amount`, plus `note` limits.
   The library adds fields that are not verified by the given document.
4. Field limits: current code truncates address to 250; the guide lists 490
   for address, 480 for note, 100 for invoice/name, 40 for phone. Field
   values should be checked against the full schema before changing.
5. Pickup request: `POST /create_pickup_request` has no documented request
   body in the guide. It must not be implemented until the real schema and
   account policy (registered address vs seller pickup address) are known.
6. Webhook security: needs raw-body HMAC-SHA256 with the webhook auth token
   (constant-time), both Bearer token and `X-Signature` checks,
   `Idempotency-Key` handling, and durable save before slow processing.
7. COD: `GET /get_balance`, `/payments`, `/payments/{id}` are not connected
   to Admin courier finance. No reconciliation with ANAN COD ledger.
8. Returns: no return request create/list/detail, no return status words
   stored raw next to normalized status.
9. Tests: existing Steadfast coverage is inside general courier suites; no
   dedicated mocked Steadfast HTTP suite for bulk partial failure, returns,
   webhook HMAC, idempotency and account isolation.

## Recommended next phase

Phase 1: build a direct `SteadfastHttp` client and `steadfast-rules.ts`
(pure payload builder with field limits, auth headers, no body/token log),
central Steadfast account with encrypted credentials, connection test
(`GET /ping` then `GET /get_balance`), and unit/Jest tests with mocked HTTP.
Then Phase 2: wire single booking through the direct client. Pickup request,
bulk booking and COD finance stay blocked until their schemas are confirmed.

## 10. Phase 1 result — direct client + central account (2026-12-26)

- `steadfast/steadfast-rules.ts`: credential fields (`STEADFAST_API_KEY`,
  `STEADFAST_API_SECRET`), documented field limits (invoice 100, name 100,
  phone 40, address 490, note 480), auth headers, `buildSteadfastOrderPayload`
  with only the documented single-order fields (invoice, recipient_name,
  recipient_phone, recipient_address, cod_amount, optional note), refusal of
  blank/over-long values before any call, approval-pending status words kept as
  IN_TRANSIT (never delivered), health words.
- `steadfast/steadfast-http.ts`: one direct Packzy client with base URL from
  `steadfastBaseUrl()` (default `https://portal.packzy.com/api/v1`,
  env `STEADFAST_BASE_URL`), no header/body logging, safe 401/403/429/timeout
  messages. Methods: `ping()` (`GET /ping`), `balance(credentials)`
  (`GET /get_balance`), `createOrder(credentials, body)` (`POST /create_order`)
  ready for Phase 2.
- `steadfast/steadfast-accounts.service.ts` + `AdminSteadfastController`
  (`admin/delivery/steadfast`, `PLATFORM_MANAGE`): one central STEADFAST
  `CourierAccount` row with AES-256-GCM encrypted keys, field names only in
  replies; create, update (key rotation needs both keys and resets test state),
  test (`GET /ping` then `GET /get_balance`, health log + audit), health list.
  No secret value is returned or logged. Proxy allow-list extended.
- Tests: `steadfast-rules.spec.ts` and `steadfast-http.spec.ts` (mocked fetch,
  mocked Prisma). Checks: API `tsc --noEmit` 0, `nest build` 0, Jest steadfast
  + courier matrix 3 suites / 17 tests pass, web `tsc --noEmit` 0, ESLint 0.
- Exposed keys: repository grep for the pasted key fragments found no match in
  tracked or working files. The owner must still revoke both keys in the
  Steadfast dashboard and create new ones; that action cannot be done here.
## 11. Phase 2 result — single booking through SteadfastHttp (2026-12-26)

- `DeliveryService.bookDelivery` now sends Steadfast bookings through
  `SteadfastHttp.createOrder` (`POST /create_order`), not the `routexpress-bd`
  client. The payload comes from `buildSteadfastOrderPayload`, so only the
  documented fields go out.
- Credentials: the seller's own approved STEADFAST account when that account was
  resolved, otherwise the active central STEADFAST `CourierAccount` row
  (AES-256-GCM blob decrypted in memory only). No env key is used on this path.
- Missing or unreadable credentials refuse before any network call with a clear
  message. No fake tracking number is stored.
- `parseSteadfastBooking` reads the documented
  `{ consignment: { consignment_id, tracking_code, status } }` reply and accepts
  a flat reply. A reply with no id throws instead of creating a shipment row.
- `steadfast-booking.spec.ts` covers nested, flat and empty replies.
- Proof: API tsc 0, nest build 0, Jest delivery + COD 24 suites / 179 tests.
- Still not done: provider return/pickup/COD APIs (not documented), Steadfast
  webhook HMAC, live booking with real keys, migration apply (none needed here).

## 12. Original note

- Not done yet: Phase 2 — booking still uses `routexpress-bd`, not
  `SteadfastHttp`. Live Steadfast call not made.

## 13. Follow-up ideas

1. Recovery lookup by invoice (`GET /status_by_invoice`) for an ambiguous timeout.
2. Webhook HMAC over the raw body, plus an idempotency key header.
3. COD balance and payment rows into Admin courier finance, matched to ANAN COD.
4. Bulk booking with per-parcel result rows.
5. Return request screens once the provider documents the endpoints.
