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
   provider status for audit.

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
