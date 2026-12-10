# Fulfillment audit — Complete Delivery Backend Specification

Status date: 2026-12-10. This document records what the audit found in the
existing codebase, what this round implemented, and what is still open.
Nothing here claims a provider integration is live: no real seller courier
key has been tested in this environment (fake Steadfast keys earlier returned
HTTP 401, which proves the call path, not a booking).

## Already existed (verified in code)

- Order split by seller with parent order (`Order` / `SellerOrder`).
- Seller accept/reject with mandatory reject reason, stock restore, 24h
  acceptance deadline, and parent status updates
  (`seller-orders.service.ts` `changeOrderStatus`).
- Parcel preparation: weight, dimensions, package count, fragile flag,
  `markReadyForPickup` gate (ACCEPTED/PROCESSING only).
- Seller-owned courier accounts: AES-256-GCM encrypted credentials
  (`seller-courier-crypto.ts`), connection test, disconnect guards,
  configured-field names only in API responses.
- Seller pickup addresses (exactly one default) and MANUAL/AUTOMATIC
  preferences with default account/pickup.
- Hybrid booking: AUTOMATIC books only after `markReadyForPickup` confirms;
  MANUAL books on explicit seller confirm. Booking resolves the seller's own
  credentials first, platform env only as fallback.
- Idempotent booking key per seller order (`bookingKey`), provider
  consignment uniqueness, replay when a real tracking number exists.
- Six courier adapters via RouteXpress wrapper (`courier-client.ts`):
  booking, cancel, status refresh, weighted status mapping, webhook
  verification per provider.
- Append-only `ShipmentEvent` timeline with `source` separating verified
  courier events from `SELLER_MANUAL` entries.
- `CourierWebhookEvent` dedupe (provider + consignment + provider status +
  timestamp fingerprint).
- Customer tracking timeline with delivery fee breakdown; rider COD
  collection/proof flow (`DeliveryAssignment.codCollectedPaisa`).
- ReturnRequest flow: customer requests → seller review → Admin adjusts
  (approve/reject/item received/refunded) with subsidy reversal records.
- Admin "Seller couriers" monitor tab.

## Fixed in this round

1. **Append-only booking attempt history.** New `CourierBookingAttempt`
   table (migration `20261210220000_courier_booking_attempts`). Every try —
   success or failure — writes one row; a retry never overwrites the earlier
   failure. The shipment row keeps only the latest error as a summary.
2. **Repeated-failure alert.** From the 3rd failed attempt, an Admin
   notification (`COURIER_BOOKING_FAILED`) is created, deduped per attempt.
3. **Explicit courier switch.** A retry after failure already required the
   seller to name the provider; a switch now also records an attempted
   switch row in history. Booking never falls silently to another courier,
   and a real tracking number still replays instead of rebooking.
4. **Out-of-order webhook protection.** `applyStatusUpdate` now ranks
   statuses and refuses regression: a late IN_TRANSIT/PICKED_UP event cannot
   move a DELIVERED shipment backwards, and DELIVERY_FAILED never overrides
   a confirmed delivery. The raw provider status is still recorded.

## Still partial (next rounds)

- **COD remittance/reconciliation entity.** Money today: rider
  `codCollectedPaisa` (own-rider flow), seller ledger entries posted on
  delivery, payouts. There is no per-shipment COD settlement record with
  EXPECTED → COLLECTED → REMITTANCE_PENDING → REMITTED → SETTLED states, and
  courier COD collection status does not feed a reconciliation view yet.
  Ledger entries are only posted on delivery, so `delivered` must never be
  read as `settled` in UI.
- **Return shipment tracking.** `ReturnRequest` tracks the customer request
  and seller condition outcome, but there is no courier return parcel with
  its own tracking number/timeline.
- **Structured failed-delivery reasons.** `DELIVERY_FAILED` status exists,
  but there is no reason-code enum (customer unavailable, wrong address,
  refused, damaged, lost) with reattempt/address-correction workflow.
- **Pickup scheduling.** Booking stores pickup address snapshots; there is
  no separate pickup-request entity with scheduled window/reminder jobs.
- **Booking retry rate limit.** Failures are counted and alerted, but there
  is no hard per-shipment backoff/cooldown enforced server-side.
- **Provider capability gaps.** Pathao exact endpoints/auth are behind
  merchant sign-in (publicly unverified); Steadfast webhook/cancellation/
  sandbox are not publicly documented. Adapters must not invent responses;
  a real adapter needs verified official docs before being called live.

## Provider capability matrix (current code)

| Provider  | Booking | Cancel | Status | Webhook verify | Notes |
|-----------|---------|--------|--------|----------------|-------|
| STEADFAST | yes | return-request | yes | secret | No public cancel call; webhook/sandbox docs unverified |
| PATHAO    | token-gated | no (panel) | token-gated | secret/signature | Exact public API unverified |
| REDX      | yes | PATCH parcels | yes | token | Sandbox documented |
| CARRYBEE  | yes | yes | yes | secret | |
| PAPERFLY  | yes | yes | yes | secret | |
| ECOURIER  | yes | yes | yes | none (poll) | No webhook exposed |

## Environment variables (names only)

Platform fallback credentials per provider (see `COURIER_ENV_VARS` in
`courier-providers.ts`), `COURIER_CREDENTIAL_SECRET` (fallback
`OTP_HASH_SECRET`), per-provider webhook secrets
(`STEADFAST_WEBHOOK_SECRET`, `PATHAO_WEBHOOK_INTEGRATION_SECRET`,
`REDX_WEBHOOK_ACCESS_TOKEN`, `CARRYBEE_WEBHOOK_SECRET`,
`PAPERFLY_WEBHOOK_SECRET`, `ECOURIER_WEBHOOK_SECRET`),
`ANAN_PUBLIC_API_URL`, plus provider environment flags already used by the
client (`REDX_ENVIRONMENT`, `CARRYBEE_ENVIRONMENT`,
`ECOURIER_ENVIRONMENT`). Seller-owned credentials never come from env.

## Security review notes

- Seller courier credentials are AES-256-GCM encrypted at rest; API returns
  configured field names only, never values.
- Booking gates: shipment must be ACCEPTED/PROCESSING/SHIPPED and parcel
  ready; seller identity comes from the session, never the request body.
- Webhook authenticity is checked per provider before processing; dedupe
  prevents replay duplication.
- Manual events are labelled `SELLER_MANUAL` and never presented as
  verified courier events.
- Out-of-order events can no longer regress a delivered shipment.

## Tests run this round

- API tsc: PASS.
- Jest: 22 suites / 181 tests PASS (4 new delivery-booking tests: two
  attempt-history/alert tests, two out-of-order protection tests).
- API build (`nest build`): PASS.
- Web tsc: PASS. Web lint: exit 0.
- Empty-DB migration test (portable PostgreSQL 16.16, disposable
  `anan_audit` database): all migrations applied including
  `20261210220000_courier_booking_attempts`; `migrate diff` against the
  migrated database reports no difference; `CourierBookingAttempt` exists;
  0 users (no seed/demo data). Production untouched.

## Deployment / rollback

- Deploy: apply the new migration with `prisma migrate deploy`, then
  `prisma generate`, build API, restart. The migration only adds a new
  table and indexes; existing rows are untouched.
- Rollback: the table is additive. To revert code, roll back the API
  release; dropping the table is safe only if no attempt history must be
  kept (prefer keeping it — it is append-only audit data).

## Remaining work (priority order)

P1: COD settlement record + reconciliation view (EXPECTED/COLLECTED/
REMITTED/SETTLED), booking retry cooldown, structured failed-delivery
reason codes with reattempt workflow. P1/P2: return shipment tracking,
pickup reminder job, zone/rate coverage from provider data, real-adapter
verification with authorized provider credentials (sandbox first).
