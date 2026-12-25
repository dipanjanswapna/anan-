# Paperfly for sellers

Paperfly is one of the six RouteXpress couriers ANAN already supports. A
seller connects their own Paperfly merchant account and ANAN books parcels
from the seller's pickup address to customers anywhere in Bangladesh —
nothing is tied to Dhaka or to the platform's address.

## How a seller enables it

1. Seller panel → **My Courier Partners** → **PaperFly**.
2. Fill in three fields (labels shown in the UI):
   - **Merchant panel user name** — the Paperfly merchant panel login name.
   - **Merchant panel password** — the Paperfly merchant panel password.
   - **Paperfly key (paperflykey)** — the `paperflykey` value from the
     Paperfly merchant panel (Developer / API settings). It is sent as the
     `paperflykey` header on every call.
3. **Connect account**, then **Test connection**. The test makes one real
   tracking lookup with a dummy reference; wrong credentials fail the test
   and show Paperfly's own error.
4. Add a **pickup address** (shop/warehouse/home anywhere in Bangladesh) and
   mark a default. Paperfly collects from there.
5. Optionally **Make default** so Paperfly is pre-selected for every order.

Credentials are stored encrypted per seller and never shown to anyone else.
The platform can also provide shared keys through server env vars
(`PAPERFLY_USERNAME`, `PAPERFLY_PASSWORD`, `PAPERFLY_API_KEY`) — sellers
with their own account always book with their own keys.

## Booking flow

1. Seller accepts the order, packs the parcel and clicks **Mark ready**
   (weight in grams, optionally length/width/height).
2. **Book a courier** → PaperFly → **Book**. ANAN calls
   `POST https://api.paperfly.com.bd/merchant/api/service/new_order_v2.php`
   with Basic Auth, the `paperflykey` header, and:
   - `merchantOrderReference` — ANAN's reference (`ANAN-…`)
   - `storeName`, `productBrief`, `packagePrice` (COD amount in taka)
   - `max_weight` — the seller's declared parcel weight in kg (default 1)
   - `customerName`, `customerAddress`, `customerPhone`
   - optional `custAltPhone` (only when a valid BD mobile is present) and
     `specialInstruction` (non-empty text only). ANAN has no stored
     alternate-phone or instruction field yet, so these are sent only when
     the order snapshot carries one.
3. On success ANAN stores the tracking number/barcode and shows a track
   link. Booking is idempotent per seller order — booking twice returns the
   same parcel instead of charging twice.

### Exchange orders

When the buyer returns an item at the door, set `orderType: "Exchange"`
with `exchangeDescription`, `exchangePrice` (taka) and `exchangeWeight`
(kg). The booking wrapper accepts an optional `exchange` object; the
delivery charge estimate then includes the +50% return-leg surcharge.

## Tracking and cancel

- Tracking: `POST /api/paperfly.com.bd/API-Order-Tracking` with
  `{ "ReferenceNumber": "<merchant reference>" }`. ANAN maps the journey
  fields onto its shipment statuses:
  `Returned` → RETURNED, `Delivered`/`Partial` → DELIVERED,
  `PickedForDelivery` → OUT_FOR_DELIVERY, `inTransit`/`ReceivedAtPoint` →
  IN_TRANSIT, `Pick` → PICKED_UP, otherwise LABEL_CREATED.
  Partial delivery is treated as delivered (customer took part of the
  parcel); the collected amount differs from COD and is reconciled through
  the normal COD flow.
- Cancel: `POST https://api.paperfly.com.bd/api/v1/cancel-order` with
  `{ "order_id": "<merchant reference>" }`.
- Webhooks: `/api/v1/delivery/webhooks/paperfly`. Verified in
  `handleWebhook` against the documented `PFL-Courier-Signature` header in
  constant time (legacy `x-paperfly-webhook-secret` and Bearer kept
  accepted), using the Admin-saved secret or `PAPERFLY_WEBHOOK_SECRET`. No
  secret means 503. Events map on purpose: `parcel.partial` and
  `parcel.exchange` → DELIVERED, `parcel.return_to_merchant` → RETURNED,
  unknown events stay UNKNOWN. The document does not say whether the header
  is a raw secret or a hash, so no HMAC verification is claimed.

## Central account

Admin → Delivery → Paperfly account (`/admin/delivery/paperfly`) stores the
ANAN-owned Paperfly user name, password and key encrypted, tests them with
the tracking lookup for a dummy reference, rotates all three together
(audited, field names only) and shows API health. Booking still uses the
seller or server credentials until the booking phase. Paperfly provides no
pickup store list or remittance API, so neither is built.

## Charge estimate

Paperfly's booking response contains no charge, so ANAN estimates the
courier's bill from Paperfly's published chart and stores it in
`deliveryChargePaisa` / `actualCourierChargePaisa` (the same fields used
for the money split and the courier payable report):

| Zone | First 1kg | Extra kg | COD |
|---|---|---|---|
| Same district | ৳70 | ৳20 | 0% |
| Periphery (same division) | ৳100 | ৳25 | 1% |
| Other district | ৳130 | ৳20 | 1% |

Zone is decided from pickup vs recipient district/division; unknown
geography falls back to the other-district rate. Exchange adds 50% of the
delivery charge. Admin can correct any estimate with the audited
"set courier cost" action. See `paperfly-charge.ts` for the exact rules.

## Limits

- A live booking needs a real Paperfly merchant account (user name,
  password and key). Without seller credentials — or without platform env
  keys and the Admin switch on — booking fails with a clear error.
- TEST credentials in docs/snippets must never be committed; the key a
  seller pastes into chat is never stored in code.
