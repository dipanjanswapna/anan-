# ANAN Hybrid Delivery System

One delivery system for the whole web app. ANAN's own riders and external
couriers work side by side. Three free-delivery types can waive part or all
of one seller shipment's fee. The server prices every shipment; the browser
never sends a price.

## The five parts

| Part | What it does |
|---|---|
| Delivery Pricing | Zone fee, weight steps, volumetric weight, days |
| Delivery Operations | Own riders + courier partners |
| Shipment Management | One shipment per seller on a buyer order |
| Free Delivery Engine | Minimum order, coupon/campaign, product offers |
| Tracking & Logistics | Pickup to delivered, for buyer, seller and rider |

## Three free-delivery types

1. **Minimum order amount.** When the eligible product subtotal (after
   product discounts, without shipping) reaches the threshold, the shipment
   fee is waived. Admin sets the threshold, zones, sellers, categories,
   schedule, max subsidy and funding. The old per-zone "free above" amount
   still works and feeds the same engine.
2. **Coupon / campaign.** A coupon's shipping discount percent waives part
   of the fee. Admin and sellers can set a **maximum shipping discount**
   (paisa cap). Automatic campaigns with a shipping percent waive shipping
   with no code — a seller campaign only waives that seller's shipments.
3. **Product-based.** Admin or an approved seller offers free delivery on
   selected products, variants, categories or sellers, with minimum
   quantity, minimum order, zones and schedule. Default scope is the
   eligible products' share of the fee; Admin can make a rule cover the
   whole shipment. Funding is ANAN, seller, or shared. A seller offer needs
   Admin approval before it prices: it starts `PENDING_APPROVAL`.

Rules for all three:

- One shipping fee is discounted once, by the highest eligible benefit.
- Multi-vendor orders price each seller shipment separately.
- Every subsidy records source, funding split, base/final fee and billable
  weight on the order (`DeliverySubsidy` row + snapshot on `SellerOrder`).
- The fee never goes negative.
- A refund reverses the subsidy in proportion to the refunded amount;
  the seller share is debited in the seller ledger.

## Pricing

Billable weight is the higher of actual weight and volumetric weight
(length × width × height / 5000), rounded up to 500 g steps. Fee =
zone base fee + weight fee per step. `DeliveryRate` rows are per division
with a `DEFAULT` fallback. All money is integer paisa.

The public `GET /delivery/quote` and `GET /delivery/postcode` estimates now run
the exact same engine as checkout through `quotePublicDelivery` (active zone
rate, weight steps, legacy threshold, minimum-order and product rules, with
`maxSubsidyPaisa` caps). The cart page shows a live per-address estimate from
`/customers/me/checkout/quote`; the product postcode check sends the product id
and one-item weight and labels its result as an estimate. Coupon shipping
remains cart-specific and is priced only at checkout quote.

## Hybrid operations

- **Own rider.** Admin adds riders (name, phone, vehicle, coverage area),
  sets availability, and assigns a rider to a seller shipment. The rider
  signs in at `/rider/login`, updates pickup → out for delivery →
  delivered/failed, records COD cash collected and a delivery proof note,
  and opens map navigation to the pickup store and to the customer.
  Assignment history keeps every attempt; a new assignment after a failure
  gets the next attempt number.
- **Courier.** Six RouteXpress partners (Steadfast, Pathao, REDX, CarryBee,
  PaperFly, EcoCourier). Admin toggles each partner on/off; a partner needs
  server-env keys before it can switch on. Sellers book from their orders;
  booking is idempotent. Webhooks and status refresh write the same
  shipment events. No tracking number is shown before a booking succeeds.

## Where it shows

- **Admin** `/admin/delivery`: courier toggles, zone rates, minimum-order
  rules, product rules (with seller-offer approve/reject), shipments,
  finance report (subsidy by source/funding/store, net after reversals,
  rider COD collected), riders, shipment detail with rider assignment.
- **Seller** `/seller/delivery`: pickup/courier details, product free
  delivery offers with approval status, courier booking and tracking.
- **Seller coupons** `/seller/promotions` and **Admin coupons**: shipping
  percent + maximum shipping discount.
- **Customer**: cart `FREE DELIVERY` badge, checkout per-seller breakdown
  with the subsidy reason, order tracking with courier events or the ANAN
  rider and the delivery-charge breakdown.
- **Rider** `/rider/dashboard`: assigned jobs, pickup address, customer
  phone and address, map links, COD amount to collect.

## API (existing convention)

- `GET /delivery/quote?division=&subtotalPaisa=&weightGrams=&productId=` —
  public estimate, same engine the checkout prices with.
- `GET /delivery/postcode?postcode=&division=&subtotalPaisa=&weightGrams=&productId=` —
  postcode fee (before offers, weight charge, offer subsidy, payable fee),
  days and live couriers.
- `GET /admin/delivery/rates`, `PATCH /admin/delivery/rates/:division`
- `GET/POST/PATCH /admin/delivery/promotions` — free-delivery rules
  (PATCH also approves/rejects seller offers via `status`).
- `POST /admin/delivery/product-rules`
- `GET /admin/delivery/shipments`, `GET /admin/delivery/shipments/detail`
- `POST /admin/delivery/shipments/assign` — assign an own rider.
- `GET/POST/PATCH /admin/delivery/riders`
- `GET /admin/delivery/finance-report`
- `PATCH /admin/delivery/settings/:provider` — courier on/off.
- `GET/POST/PATCH /sellers/me/delivery/free-rules` — seller offers.
- `GET /rider/dashboard`, `PATCH /rider/assignments/:id` — rider jobs
  (status, COD collected, proof note).
- `GET /customers/me/orders/:orderId/delivery` — buyer tracking.
- `POST /delivery/webhooks/:provider` — courier webhooks.

## Limits

- Real courier booking needs a partner API key in the server environment.
  Without keys every partner stays off.
- Provider volumetric divisors are shared (5000) today; per-provider
  divisors need provider docs per partner.
- Return-fee and COD settlement with courier partners stay manual; rider
  COD collection is recorded but settlement to the seller is still manual.
  The COD settlement is the payment path for COD cash: a seller payout skips
  the SALE/COMMISSION rows of a cash-on-delivery order, so one parcel's
  earnings cannot be paid twice. COD SETTLE refuses a parcel whose ledger
  rows are already held in a payout.
- Delivery proof is a text note; photo upload is out of scope.

## Seller-controlled courier fulfillment (2026-12-10)

Each seller can now connect their own courier accounts, add pickup
addresses and choose how booking works:

- **My Courier Partners** (seller delivery screen): connect Steadfast,
  Pathao, REDX, CarryBee, PaperFly or eCourier with the seller's own API
  credentials. Credentials are encrypted at rest (AES-256-GCM), never
  returned by the API and never shown to Admin — Admin sees only
  connection status. Test/disconnect, pick a default courier, add pickup
  addresses (with a default), choose MANUAL or AUTOMATIC booking.
- **Order flow**: accept (or reject with a required reason) → pack →
  enter weight/dimensions → **Mark parcel ready** → choose courier →
  book. Booking is refused with 409 until the parcel is marked ready.
- **Booking**: the seller's own credentials are used first; the ANAN
  platform account is only a fallback when Admin has enabled that
  provider and server keys exist. The system never silently switches to
  another seller's account. Each booking carries an idempotency key;
  failed attempts increment `bookingAttempts` and store the last error.
  Repeat booking of the same shipment replays instead of duplicating.
- **Automatic booking**: with AUTOMATIC mode and a tested default
  courier, marking the parcel ready books immediately using the
  seller's default pickup address.
- **Charges stay separate**: customer delivery charge (ANAN pricing,
  unchanged), actual courier charge (from the provider response or
  manual entry) and free-delivery subsidy are stored as separate
  snapshot fields on the shipment.
- **Tracking source**: events carry a `source` — `COURIER` for verified
  provider webhook/poll updates, `SELLER_MANUAL` for seller-entered
  status. The customer timeline labels both clearly; manual updates are
  never presented as verified courier events.
- **Multi-vendor**: unchanged — one parent order, one shipment per
  seller, each booked with that seller's own courier from that seller's
  pickup address.

API (existing prefix `/sellers/me/delivery`, web proxy:
`/api/seller/delivery`):

- `GET/POST courier-accounts`, `POST courier-accounts/:provider/test`,
  `DELETE courier-accounts/:provider`
- `GET/POST pickup-addresses`, `PATCH/DELETE pickup-addresses/:id`,
  `POST pickup-addresses/:id/default`
- `GET/PUT courier-preferences`
- `GET orders/:id/courier-options`
- `POST /sellers/me/orders/:id/ready` (parcel weight/dimensions),
  reject now requires a `reason`
- Admin: `GET /admin/delivery/seller-couriers` (status only)

Encryption key: `COURIER_CREDENTIAL_SECRET` (falls back to
`OTP_HASH_SECRET` when unset — set a dedicated value in production).
No real provider booking has been verified against a live seller
account yet; connections are validated against each provider's API.
