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

- `GET /delivery/quote?division=&subtotalPaisa=` — public quote, same data
  the checkout prices with.
- `GET /delivery/postcode` — postcode fee, days and live couriers.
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
- Delivery proof is a text note; photo upload is out of scope.
