# RedX (OpenAPI) — seller-own-account integration

Package: `routexpress-bd` (the same package already used for Steadfast,
Pathao, Paperfly, CarryBee and eCourier). Every seller connects **their own**
RedX merchant account; ANAN never books one seller's parcel with another
seller's token.

base URLs: sandbox `https://sandbox.redx.com.bd/v1.0.0-beta`, production
`https://openapi.redx.com.bd/v1.0.0-beta`. Header on every call:
`API-ACCESS-TOKEN: Bearer <JWT>`.

## Seller setup (My Courier Partners)

1. **API access token** — the REDX_API_KEY field. Pasted once, encrypted at
   rest (AES-256-GCM) in `SellerCourierAccount.credentialsEncrypted`.
2. **Token type** — `REDX_ENVIRONMENT`: `sandbox` for a test token,
   `production` for a live token. The wrong pairing fails loudly ("test
   connection fails") instead of silently booking on the wrong host. Blank =
   platform env `REDX_ENVIRONMENT` decides.
3. **Test connection** — a real `GET /areas` on the seller's token. It books
   nothing. A wrong/expired token or the wrong environment shows the
   courier's own error and the account stays unverified.
4. **Seller delivery details → REDX section** — "Load my REDX areas & pickup
   stores" reads the seller's own `GET /areas` and `GET /pickup/stores`.
   Picking an entry fills `redxDeliveryAreaId` / `redxStoreId` (identifiers
   scoped to that seller, never shared). The number inputs still accept a
   hand-typed ID.

## Booking

`POST /parcel` against the seller's token:

- `parcel_weight` is **grams** (RedX examples use 500) — the seller's real
  `parcelWeightGrams`, falling back to 500. The old hardcoded `"1"` booked
  every parcel as 1 gram.
- `cash_collection_amount` / `value` are whole taka strings.
- `paid_return_charge: 0` — no paid-return agreement is configured, so RedX
  never collects a return fee that was never quoted to the buyer.
- `is_closed_box: true` — the buyer cannot open the parcel before payment.
- `delivery_area_id` is required; `delivery_area` is the city/district name
  fallback. `pickup_store_id` is sent only when the seller saved one.
- After creation ANAN reads `GET /parcel/info/{tracking_id}` (best effort)
  for the real `charge` and status. It accepts both shapes: the package
  type (`{charge, status, pickup_location}` top-level) and the wrapped
  `{parcel:{charge, status}}` form. The charge lands in
  `deliveryChargePaisa`/`actualCourierChargePaisa` so the money split and
  the courier payable carry the courier's own number.
- Charge fallback chain when `parcel/info` still fails (sandbox 503):
  `parcel/info` charge -> `GET /charge/charge_calculator` delivery charge
  (pickup area from the seller's saved pickup area, or `GET
  /pickup/store/info/{id}` `area_id` for the saved store) -> null. A failed
  lookup never fails a booking that already landed; Admin can correct the
  cost later. `charge_calculator` is also a seller quote endpoint
  (delivery + COD fee) and the seller delivery screen has a charge check.

## Status

`GET /parcel/info/{id}` first. The sandbox returns `503 Service is currently
unreachable` there even for real parcels (`2026-12-12` test), so a failure
falls back to `GET /parcel/track/{id}` history instead of failing the
seller's refresh. Track sentences are mapped dynamically (a sentence only
proves a status when it clearly says the event; unknown sentences stay
`UNKNOWN` with the raw sentence saved for display). Webhook `POST /api/v1/delivery/webhooks/REDX`: verified in
`delivery.service.handleWebhook` against the documented `?token=` query value
(and still the `API-ACCESS-TOKEN` header) using the admin-saved secret or
`REDX_WEBHOOK_ACCESS_TOKEN`, constant-time. No secret means 503. The query
value is never logged or stored.

Central account (R2): Admin → Delivery → RedX account
(`/admin/delivery/redx`) stores the ANAN-owned RedX token encrypted, tests it
with `GET /pickup/stores`, syncs pickup stores into `RedxStore` and shows API
health. Booking still uses the seller or server credentials until the booking
phase.

| RedX word | ANAN mapping | meaning |
|---|---|---|
| `pickup-pending`, `ready-for-delivery` | `PICKED_UP` | parcel received from merchant |
| `delivery-in-progress` | `OUT_FOR_DELIVERY` | dispatched to rider |
| `delivered` | `DELIVERED` | delivered |
| `agent-hold` | `LABEL_CREATED` | on hold with agent |
| `agent-returning`, `returned` | `RETURNED` | return in progress / returned |
| `agent-area-change` | `IN_TRANSIT` | area change requested |
| `paid` | `UNKNOWN` | COD settled with merchant — never proves delivery |
| `cancelled` | `DELIVERY_FAILED` | cancelled |

## Endpoints (seller)

- `GET /api/v1/sellers/me/delivery/courier-accounts/redx/areas` (`?post_code=`, `?district_name=`)
- `GET /api/v1/sellers/me/delivery/courier-accounts/redx/pickup-stores`
- `GET /api/v1/sellers/me/delivery/courier-accounts/redx/pickup-stores/:id`
- `POST /api/v1/sellers/me/delivery/courier-accounts/redx/charge-quote`
- `POST /api/v1/sellers/me/delivery/courier-accounts/redx/pickup-stores`

All five use only the calling seller's saved token. The seller delivery
screen wires store creation and the charge check to these endpoints; a
created store fills `redxStoreId` and `redxPickupAreaId` for that seller.

## Follow-ups (dynamic backlog)

- Status: webhook-first auto refresh so sellers do not hand-refresh;
  periodic `parcel/info` retry job backfills charge/status when sandbox
  (or production) recovers.
- Charge: keep the fallback chain above; if RedX later returns a parcel
  charge on `POST /parcel`, prefer it and keep the quote only as backup.
- Store: show the created store's area name after creation; allow editing
  a typo store from the REDX panel (RedX has no update endpoint, so this
  means delete + recreate in the RedX panel).
- Areas: auto-fill `redxPickupAreaId` from `GET /pickup/store/info/{id}`
  when a seller only saved a store ID; currently the seller saves the area
  explicitly (or the booking fallback reads it from the store).
- Sandbox: re-run the smoke above when `parcel/info` recovers and record
  the real top-level vs wrapped shape under the seller's own token.

## Sandbox smoke (2026-12-12, token from env, never committed)

`GET /areas` 200 (1 test area) · `GET /areas?post_code=1212` 200 ·
`GET /areas?district_name=…` 200 · `GET /pickup/stores` 200 (Malibag store) ·
`GET /charge/charge_calculator` 200 `{deliveryCharge:60, codCharge:0}` ·
`POST /parcel` 201 `{tracking_id}` · `GET /parcel/track/{id}` 200 ·
`GET /parcel/info/{id}` **503 "Service is currently unreachable"** (sandbox
quirk — see status fallback) · `PATCH /parcels` cancel accepted (sandbox
returned HTTP 503 with `success:true` body).

## Env (platform fallback only)

`REDX_API_KEY`, `REDX_ENVIRONMENT=production|sandbox` (platform default),
`REDX_WEBHOOK_ACCESS_TOKEN`. Seller tokens override all of these per seller.
