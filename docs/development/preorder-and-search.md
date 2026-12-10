# Pre-order selling mode and catalogue search

## Pre-order

A pre-order is not a separate product type. It is the same listing with a
selling mode on top: images, variants, price, category and stock stay shared,
so a seller turns it on from the product page instead of building a second
product.

### Data

Migration `20261210235000_preorder_system` adds:

| Model | Purpose |
| --- | --- |
| `PreOrderCampaign` | one per product: dates, limits, advance, terms, status, stock arrival |
| `PreOrderReservation` | one per customer per campaign: quantity, price snapshot, advance due, paid, status |
| `PreOrderPayment` | each advance payment actually received, with who recorded it |
| `PreOrderEvent` | append-only campaign history |

Migration `20261211000000_preorder_requests_refunds` adds
`PreOrderChangeRequest` (seller asks, Admin decides) and `PreOrderRefund`
(one per cancelled paid reservation), plus `PreOrderCampaign.completedAt`.

`Product.preOrderCampaign` and `SellerProfile.preOrderCampaigns` hold the
relations. `User.preOrderReservations` is the customer side.

### Status

`PENDING_APPROVAL → ACTIVE → CLOSED → STOCK_ARRIVED → ALLOCATING →
FULFILLING` (with `SUSPENDED`, `REJECTED`, `COMPLETED`).

The seller owns the advance choice: `NONE`, `PERCENT` (1–100) or `FIXED`
(paisa per unit). ANAN never sets or changes it. After the first reservation,
the advance is locked; changing it needs the customers' consent and new terms,
so the API refuses it.

### Business rules enforced on the server

- A verified seller's campaign goes live at once. A new or unverified seller's
  campaign waits for Admin approval.
- A campaign is padded by `startAt`/`endAt`; outside that window reservations
  are refused.
- One reservation per customer per campaign; quantity respects the campaign's
  minimum, maximum and target.
- Customers pay the campaign's price snapshot, not the current product price.
- While a campaign is `ACTIVE`, `CLOSED`, `STOCK_ARRIVED`, `ALLOCATING` or
  `FULFILLING`, the normal cart is blocked in three places: add to cart,
  quantity update, and checkout. The message points to Pre-order Now.
- Advance money is only real when it is recorded: `PreOrderPayment` rows are
  written by the seller (or Admin) after the money arrives. No payment is
  invented, and `PENDING`/`PARTIALLY_PAID` stays visible to the customer.
- Allocation runs in reservation order (the policy the campaign publishes).
  The advance size never silently decides who gets a parcel. Reservations that
  do not fit the arrived stock are cancelled with a visible reason.
- Admin can approve, suspend or reject a campaign and see every campaign's
  demand and collected advance. Admin cannot change a seller's advance amount.
- Once a campaign is closed or its stock has arrived, the seller cannot move
  the dates silently: it sends a date change request (`PreOrderChangeRequest`)
  and Admin approves or rejects it with a note.
- Cancelling a reservation that has real advance money opens exactly one
  `PreOrderRefund` row. Only Admin can move it `REQUESTED → APPROVED → PAID`
  (with a reference) or `REJECTED`; the customer sees the same status.
- The seller marks each allocated reservation as fulfilled, then completes the
  campaign. `COMPLETED` removes the cart block, so regular sale resumes with the
  stock that was not reserved.

### API

Seller — `/sellers/me/preorders`

- `GET /` campaigns with stats and customers
- `GET|PUT /products/:productId` settings for one listing
- `POST /:campaignId/close`
- `POST /:campaignId/confirm-stock` `{ quantity }`
- `POST /:campaignId/allocate`
- `POST /:campaignId/start-fulfillment`
- `POST /reservations/:id/payment` `{ amountPaisa, method, reference }`
- `POST /reservations/:id/cancel`
- `POST /reservations/:id/fulfil`
- `POST /:campaignId/complete`
- `POST /:campaignId/date-change` `{ proposedStartAt, proposedEndAt?, reason }`
- `GET /summary` dashboard numbers, `GET /change-requests`

Customer — `/customers/me/preorders`: `GET` (with each reservation's refund),
`POST`, `POST /:id/cancel`.

Admin — `/admin/preorders`: `GET`, `PATCH /:id/review` `{ action }`,
`POST /reservations/:id/cancel`, `GET /change-requests`,
`PATCH /change-requests/:id` `{ action, note? }`, `GET /refunds`,
`PATCH /refunds/:id` `{ action: APPROVE|PAID|REJECT, reference? }`.

The web app reaches them through `/api/seller/preorders/*`,
`/api/account/me/preorders/*` and `/api/admin/preorders/*`.

### Screens

- Seller: the **Enable Pre-order** toggle on the Add-a-product page and the
  `Pre-order` card on the product page (dates, advance, terms, lifecycle
  actions), **Pre-orders** in the sidebar, and a pre-order card on the
  dashboard with demand, advance, target and the next stock arrival.
- Customer: panel on the product page with the real advance split, and
  **My pre-orders** at `/account/preorders`.
- Admin: **Pre-order control** at `/admin/preorders` with three tabs:
  campaigns, date change requests and advance refunds.

## Catalogue search

`GET /catalog/products` now supports:

- `search` over name (English and Bangla), description, brand, product code,
  SKU, tags, seller keywords and category
- `sort=popular` (units sold, then newest), plus price and name sorts
- `sellerRating` (1–5): stores whose published review average meets the value
- `availability=preorder` or `in_stock`
- `brand`, `category`, price range, stock, sale and attribute filters

Search ranks in application code: exact name, name prefix, brand, SKU, tags,
keywords, category, then description. A small typo (one edit for short words,
two for long ones) still matches a name or brand during ranking.

When an exact search finds nothing, a bounded fallback (`200` newest products
inside the same category/price filters) keeps only rows that match directly or
with a small typo. A nonsense query returns nothing, never the whole
catalogue.

`GET /catalog/search/suggestions?q=` returns up to 6 products, 3 brands and 3
categories for the instant dropdown (`components/search-box.tsx`, proxied at
`/api/catalog/search/suggestions`).

## Verification

- API `tsc` and `nest build` pass; Jest 25 suites / 201 tests pass, including
  `preorder-policy.spec.ts` and `search-typo.spec.ts`.
- Fresh database `anan_preorder_test`: all 69 migrations apply, `migrate
  status` up to date, `migrate diff` reports **no difference**.
- Live smoke (`scripts/smoke-preorder.py`) against that database: seller saves
  a 50% advance, Admin approves an unverified seller's campaign, product page
  reports the pre-order and blocks the cart, customer reserves 2 units and owes
  exactly half, duplicate reservation is refused, add-to-cart returns 400, the
  seller records the advance (customer sees `PAID`), close → confirm stock →
  allocate → fulfillment all succeed, Admin sees the advance total, suggestions
  and the popularity/pre-order/rating filters answer.
- Web `tsc`, `eslint` (0 errors), `next build` pass (`/seller/preorders`,
  `/admin/preorders`, `/account/preorders`, `/api/catalog/search/suggestions`).
- `scripts/smoke-preorder-lifecycle.py` passes on the same database: the seller
  summary answers, a date change request reaches Admin and the new dates apply,
  a refund is approved and marked paid and the customer sees it, an allocated
  reservation is fulfilled, the campaign completes, and a late date change is
  refused with 409.
- Not verified: a real payment gateway for the advance. Advance money is
  recorded after it is received; gateway collection is a later step.

## Pre-order as an order, gateway advance and COD

Migration `20261211120000_preorder_orders_and_gateway` adds the order link and
the gateway fields.

- A reservation now creates a real `Order` + `SellerOrder` + `OrderItem` with the
  customer's saved delivery address (`addressId`, or the default address). The
  price is the campaign snapshot. No product stock is taken at reservation time;
  the stock moves when the parcel is packed.
- The order is `PENDING_ADMIN_CONFIRMATION` when the campaign asks for no
  advance, so a person calls the customer before a cash-on-delivery parcel goes
  out. With an advance it goes straight to seller acceptance.
- `Order.codDuePaisa` is the cash still due at the door. Recording or receiving
  an advance lowers it. Courier booking uses `codDuePaisa` (`totalPaisa` when it
  is null), so a customer who paid an advance is never asked for the full price
  again.
- Delivery fee on a pre-order order is 0 until a courier is booked.
- Cancelling a reservation cancels its order while it waits for acceptance and
  opens exactly one `PreOrderRefund`.

### Online advance (SSLCommerz)

`POST /payments/sslcommerz/preorder/:reservationId/initiate` starts a hosted
checkout for `advanceDuePaisa - paidPaisa` only. The browser never sends an
amount. `PaymentAttempt.preOrderAdvance` marks the attempt, and the IPN settles
the reservation: a `PreOrderPayment` row (method `GATEWAY`), the reservation
payment status, `Order.paymentStatus` and `Order.codDuePaisa`. A failed or
cancelled advance never cancels the pre-order.

`POST /admin/preorders/refunds/:refundId/gateway-refund` returns an online
advance through the provider. Cancelling a reservation that was paid online
tries this automatically; if the money came by hand the refund row waits for
Admin, who records the real payment.

Environment (API only, never in the browser):

```dotenv
SSLCOMMERZ_STORE_ID=
SSLCOMMERZ_STORE_PASSWORD=
SSLCOMMERZ_IS_LIVE=false
ANAN_PUBLIC_WEB_URL=https://your-web-host
ANAN_PUBLIC_API_URL=https://your-api-host
```

Without the two credentials the initiate call answers 503 with a clear message,
and the customer can still reserve and pay the advance by hand.

### Contact buttons

Seller order cards, pre-order customer rows and the Admin order list show small
`Call` and `WhatsApp` buttons. `wa.me` is used only for a valid BD mobile
number, with a short pre-filled message.
