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
   A later pass added two guards (KI-069): a courier retry whose first apply
   failed is applied instead of dropped as a duplicate (an unprocessed claim
   is retried), and a late or repeated DELIVERED event cannot mark a
   `RETURNED` parcel delivered or post its earnings twice.

## Implemented later (2026-12-10, second round)

- **COD settlement record + reconciliation.** New `CodSettlement` entity
  (one per seller order) with EXPECTED → COLLECTED → REMITTANCE_PENDING →
  REMITTED → RECONCILIATION_REQUIRED → SETTLED/DISPUTED states. A record
  opens at booking with the courier COD amount. Seller screen shows the
  money steps; Admin screen reconciles: mark collected, mark remitted
  (short amount flags RECONCILIATION_REQUIRED, never settles), settle only
  on a matching remittance, with commission math and an audit log row per
  step. Rider deliveries feed COLLECTED from the rider cash record.
  Delivered still never means settled.
- **Return shipment tracking.** `ReturnShipment` + `ReturnShipmentEvent`
  (migration `20261210230000`). Opening an approved return creates the
  return parcel row; seller updates pickup/transit/received steps with its
  own timeline; Admin ITEM_RECEIVED moves it to DELIVERED_TO_SELLER.
- **Structured failed-delivery reasons.** `DeliveryFailureAttempt` rows
  (append-only) with `DeliveryFailureReason` codes. Courier webhooks and
  status refreshes write reason rows (free text mapped server-side);
  sellers can record a reason and request a reattempt; history is never
  overwritten. Seller and Admin exceptions screens list them.
- **Booking retry cooldown.** Server-side: after the 3rd failed booking
  attempt the seller must wait 15 minutes; after the 8th, 24 hours. The
  seller can still book a different connected courier immediately — the
  cooldown never forces a courier switch.

## Still partial (next rounds)

- **COD from courier systems.** Collected/remitted amounts today come from
  the rider cash record or Admin reconciliation. No provider exposes a
  verified COD-collection status in the current adapters, so courier COD
  cannot auto-fill until an official field is documented.
- **Pickup scheduling.** Booking stores pickup address snapshots; there is
  no separate pickup-request entity with scheduled window/reminder jobs.
- **Address correction workflow.** A WRONG_ADDRESS failure is recorded and
  visible, but rebooking after correction still uses the address snapshot
  at checkout; no dedicated correction flow exists yet.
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
- Second round: API tsc + build PASS; Jest 23 suites / 188 tests PASS
  (7 new tests in `delivery-cod.spec.ts`: COD settle math, settle-before-
  remittance refusal, short-remittance flag, matching remittance,
  cooldown steps, failure-text mapping, seller reason parsing); web tsc,
  lint (exit 0), vitest 17/17, `next build` PASS. Empty-DB replay with
  `20261210230000_delivery_cod_returns`: PASS, zero drift.

## Deployment / rollback

- Deploy: apply the new migration with `prisma migrate deploy`, then
  `prisma generate`, build API, restart. The migration only adds a new
  table and indexes; existing rows are untouched.
- Rollback: the table is additive. To revert code, roll back the API
  release; dropping the table is safe only if no attempt history must be
  kept (prefer keeping it — it is append-only audit data).

## Remaining work (priority order)

P1: courier COD collection status from a verified provider field,
address-correction flow after WRONG_ADDRESS, pickup reminder job,
zone/rate coverage from provider data, real-adapter verification with
authorized provider credentials (sandbox first).
