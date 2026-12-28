# Courier webhooks: signature, replay and retry

Five couriers are wired through `routexpress-bd` in
`apps/api/src/modules/delivery/`: Steadfast, Pathao, RedX, CarryBee and
Paperfly. EcoCourier has no webhook; its status comes from the refresh button.

## Webhook route

`POST /api/v1/delivery/webhooks/:provider` (public; the signature is the
credential).

| Provider | Secret env (or saved in Admin → Delivery) | Header checked |
|---|---|---|
| Steadfast | `STEADFAST_WEBHOOK_SECRET` | `x-steadfast-signature` / `Authorization` |
| Pathao | `PATHAO_WEBHOOK_INTEGRATION_SECRET` | integration-secret header or signature |
| RedX | `REDX_WEBHOOK_ACCESS_TOKEN` | `api-access-token` |
| CarryBee | `CARRYBEE_WEBHOOK_SECRET` | `x-carrybee-webhook-signature` |
| Paperfly | `PAPERFLY_WEBHOOK_SECRET` | `x-paperfly-webhook-secret` |

Rules enforced in `DeliveryService.handleWebhook`:

1. **Closed by default.** No configured secret means `503` with a message
   naming the missing variable. The route never trusts an unsigned caller.
2. **Constant-time comparison.** `secretMatches()` compares bytes with a
   length check first, so a wrong secret cannot be guessed by timing.
3. **Admin-saved secret fallback.** The per-courier secret saved in the Admin
   console is tried when the environment secret is absent or does not match.
4. **Replay protection.** The event row's `dedupeKey` is
   `provider | consignment | status | provider timestamp | hash(raw body)`.
   An identical retry is a no-op; a genuinely new update that repeats the same
   status (two failed attempts, for example) still applies.
5. **Storage failures are visible.** Only a Prisma `P2002` (unique key, i.e. a
   concurrent duplicate) answers `200 duplicate`. Any other database error is
   `503`, so the courier retries instead of the update being lost.
6. **No backwards movement.** `applyStatusUpdate` keeps the normalized status
   monotonic (`DELIVERED` never returns to `IN_TRANSIT`), but records the raw
   provider status for audit. Every forward step is persisted, including
   `PICKED_UP` / `IN_TRANSIT` / `OUT_FOR_DELIVERY` (batch-7: these used to
   leave the row at `LABEL_CREATED`, so stale events looked forward).
   `DELIVERED` and `RETURNED` are both terminal — neither flips to the other,
   and a late `DELIVERY_FAILED` against a terminal parcel creates no failure
   row, notification or SMS. A repeated failure poll with the same provider
   word is one attempt; a failure after a reattempt
   (`DELIVERY_FAILED` → `OUT_FOR_DELIVERY` → `DELIVERY_FAILED`) counts again.
7. **Concurrent duplicate claim lease (batch-7).** The `CourierWebhookEvent`
   claim row carries a processing lease (`error = processing:<epoch ms>`,
   120s) for every provider, not only Paperfly. A duplicate that arrives
   while the first copy is applying is answered `duplicate` and applies
   nothing; a retry after a recorded failure, or after the lease expires,
   takes the claim over with a conditional update so exactly one caller
   applies it. Webhook callers have no user session by design — the verified
   secret is the credential (documented session-guard exception).

## Booking claim, retry and provider timeout (batch-7)

- **Claim before the provider call.** `bookDelivery` claims the shipment row
  in a session-guarded conditional transaction (sentinel in
  `lastBookingError`, 5-minute lease) before calling the courier. A
  concurrent second booking is refused with `409` and never reaches the
  provider, so one seller order cannot create two courier parcels / two COD
  collections. If the process dies mid-call the lease expires and the seller
  may retry; the sentinel text tells them to check the courier panel first.
- **Retry after failure persists.** A recorded failure row (provider set, no
  tracking) is overwritten by the successful retry. Before batch-7 the
  success transaction returned that failure row untouched and discarded the
  new tracking number while reporting success.
- **Rebook after cancel.** A cancelled booking keeps its old tracking number
  for history but no longer blocks rebooking; the rebooked row resets to
  `LABEL_CREATED` with `cancelledAt`/`failureReason`/`deliveredAt` cleared.
  A COD record that already carries money movement (collected / remitted /
  settled / disputed) is never rewritten by a rebooking — Admin reconciles
  it; only `EXPECTED` / `NOT_APPLICABLE` records take the new amount.
- **Provider timeout.** RouteXpress booking/cancel/status calls are bounded
  by `COURIER_PROVIDER_TIMEOUT_MS` (default 30000, clamped 100–120000). The
  library takes no abort signal, so the underlying request may still land:
  a booking timeout is `BOOKING_UNKNOWN` (verify in the courier panel before
  retry, incident recorded), a cancel timeout says the parcel may already
  be cancelled. Pathao and Steadfast direct HTTP already abort at 10s.
- **Still blocked, not invented:** courier pickup-request API (KI-107),
  reverse pickup, Pathao price-plan/store creation beyond the documented
  endpoints, and every live booking/webhook/COD proof (KI-057) — those need
  merchant credentials, not more code. Proof for this section is mocked
  Jest only (`courier-hardening.spec.ts`, 10 tests); no live provider call
  was made.

## Retry, dead letter and replay queue

Courier bookings and status writes flow through the transactional outbox
(`apps/api/src/database/outbox.service.ts`,
`apps/api/src/modules/outbox/outbox-dispatcher.service.ts`):

- Claim with `FOR UPDATE SKIP LOCKED` and a lease; an expired lease returns the
  event to `PENDING`.
- Failure retries with exponential backoff (`outbox-policy.ts`, base 2s cap
  15 min) until `OUTBOX_MAX_ATTEMPTS`, then `DEAD_LETTER` with a bounded error.
- An operator can replay one dead-letter event from the Admin outbox screen;
  the replay is audited and refused if another operator already did it.

Covered by `outbox-policy.spec.ts`; the dispatcher itself is not exercised
against a live database here.

## Verified in this environment

- Unit: 73 delivery tests pass, including the new `delivery-webhook.spec.ts`
  (valid update, identical retry, same-status new payload, bad signature,
  missing secret, unknown provider, storage failure).
- Live HTTP against a local API:
  - no secret → `503` "Set STEADFAST_WEBHOOK_SECRET …";
  - wrong signature with a secret set → `401`;
  - unknown provider → `404`.
- Seller courier settings screen: `/seller/delivery`; Admin switchboard and
  monitoring: `/admin/delivery`; rider workflow: `/rider/dashboard`.

## Not verified — do not claim live integration

- No Steadfast, Pathao, RedX, CarryBee or Paperfly credential is configured
  here, so no real booking, tracking number, pickup or status callback has been
  observed.
- A real webhook delivery from any courier has not been received.
- The rider dashboard has no browser (Playwright) test yet; its API contract is
  covered by the delivery service tests only.

## Live test checklist (needs credentials)

1. Save each courier's key and webhook secret in Admin → Delivery.
2. Set `ANAN_PUBLIC_API_URL` to a public HTTPS origin.
3. Book one parcel per courier from a seller account; confirm the tracking
   number and a `CourierShipment` row.
4. Trigger a status change at the courier; confirm one `CourierWebhookEvent`
   and one `ShipmentEvent`, and no duplicate on the courier's retry.
5. Re-send a stale `in_transit` after `delivered`; confirm the shipment stays
   delivered.
6. Cancel one parcel at the courier; confirm the ANAN shipment is cancelled and
   the order returns to a consistent state.
