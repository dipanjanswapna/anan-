# Digital commerce engine

ANAN sells physical goods and digital goods on one platform. The digital side is
configurable from the Admin console: a new product category, its customer input
form, its plans, its delivery route and its code stock do not require new backend
code.

- API module: `apps/api/src/modules/digital`
- Web storefront: `/digital`, `/digital/[slug]`, `/digital/orders`, `/digital/orders/[id]`
- Admin console: `/admin/digital`
- Migration: `apps/api/prisma/migrations/20261130100000_digital_commerce_engine`
  and `..._digital_code_hash`
- End-to-end script: `apps/api/test/digital-commerce.e2e.mjs`

## Principles

1. **Nothing is public until approved.** A digital product is visible only when
   `status = APPROVED`, its `DigitalProductType.isActive` and its plan
   `isActive`. Draft and archived listings are excluded from the catalogue,
   detail endpoint and search.
2. **Payment is verified server-side.** There is no card gateway in this
   increment; an Admin records the payment reference (`POST
   /admin/digital/orders/:id/mark-paid`) and only then does fulfilment start. A
   browser success page can never deliver an order.
3. **Separate money from fulfilment.** `DigitalOrder` (order) and
   `DigitalFulfillment` (per-item delivery attempts) are different records.
   `DigitalOrderEvent` is the immutable audit trail; `DigitalDelivery` holds the
   delivery result.
4. **One code, one order.** `DigitalCode` rows are encrypted with AES-256-GCM and
   claimed inside a transaction using `FOR UPDATE SKIP LOCKED`, so two orders can
   never receive the same code.
5. **Anonymous has no access to customer input.** Order input and delivery codes
   are returned only to the buyer or staff. The Admin view of a code is masked;
   the buyer sees the plaintext once, in the order page.
6. **No unsupported product.** Selling shared or unauthorised ChatGPT, Claude or
   Gemini accounts is not supported. An AI listing is a normal digital product
   and can only be fulfilled through an authorised reseller/provisioning channel;
   the demo listing is a draft.

## Data model

| Model | Responsibility |
| --- | --- |
| `DigitalProductType` | Category code, name, default delivery mode and the JSON input schema used to render the customer form |
| `DigitalProduct` | Listing: type, slug, delivery mode, supplier key, price/cost, SLA, instructions, download URL, approval status |
| `DigitalPlan` | Plan, denomination or package with its own price, duration, stock label and active flag |
| `DigitalSupplier` | Optional supplier/provider record (credentials stay in deployment env, never in the database) |
| `DigitalCode` | Encrypted stock, SHA-256 code hash for duplicate detection, `AVAILABLE / RESERVED / DELIVERED / VOID` |
| `DigitalOrder` | Customer, unique order number, status, totals, payment method/reference, idempotency key |
| `DigitalOrderItem` | Purchased product/plan, quantity, validated customer input, fulfillment status, attempts, supplier reference |
| `DigitalDelivery` | Delivery type (`CODE`, `DOWNLOAD`, `MANUAL`, `PROVIDER`), note or code reference |
| `DigitalOrderEvent` | Order status/audit events with actor role |

`User.digitalOrders` and `SellerProfile.digitalProducts` link orders and future
seller attribution. Product authoring is Admin-only in this increment.

## Delivery modes

| Mode | Behaviour |
| --- | --- |
| `CODE_POOL` | Claims one encrypted code per quantity with `SKIP LOCKED`, marks it `DELIVERED`, writes a `CODE` delivery. Empty stock → `REQUIRES_REVIEW`. Quantity is one per order item. |
| `INSTANT_DOWNLOAD` | Writes a `DOWNLOAD` delivery with the product's configured URL only after payment; the URL is returned to the buyer only when the item succeeded. |
| `PROVIDER_API` | There is no provider adapter in this increment, so the item moves to `MANUAL_REVIEW` with an explanatory error. An Admin fulfils the supplier order and records the reference. |
| `MANUAL` | Same manual-review queue; an Admin records the delivery note/reference. |

A route is selected per product, not per type, so one type can have an instant
code product and a manual product.

## Status flow

`PENDING_PAYMENT → PAID → QUEUED → PROCESSING → DELIVERED`

- Any quantity failure with no successes → `FAILED` or `REQUIRES_REVIEW` (manual
  routes always require review).
- Mixed success → `PARTIALLY_DELIVERED`.
- Admin refund → `REFUNDED` and reserved codes are released; a delivered code is
  never reissued silently.
- Customer-facing statuses: `PENDING_PAYMENT`, `PAID`, `QUEUED`, `PROCESSING`,
  `DELIVERED`, `FAILED`, `REQUIRES_REVIEW`, `CANCELLED`, `REFUND_PENDING`,
  `REFUNDED`, `PARTIALLY_DELIVERED`.

Each item is processed idempotently: a delivery that already exists is never
issued twice, and retries increment `attempts` and append an order event.

## API

Customer (Bearer `anan_session` token; public catalogue endpoints need no auth):

- `GET /digital/products?type=&search=&page=&limit=`
- `GET /digital/types`
- `GET /digital/products/:slug` — includes type input schema and active plans; never exposes cost, supplier key or download URL
- `POST /digital/orders` — body `{ items: [{ planId, quantity, input }], idempotencyKey, paymentMethod: "MANUAL" }`
- `GET /digital/orders`, `GET /digital/orders/:id`

Admin (`DIGITAL_MANAGE` permission, Admin always allowed; Seller/Customer get 403):

- `GET /admin/digital/summary` — order/product/code counts, low code stock
- Types: `GET/POST /admin/digital/types`, `PATCH /admin/digital/types/:id`
- Products: `GET/POST /admin/digital/products`, `PATCH /admin/digital/products/:id` (approve/unpublish, plans sync)
- Codes: `GET/POST /admin/digital/products/:id/codes` (duplicate hashes skipped)
- Orders: `GET /admin/digital/orders`, `GET /admin/digital/orders/:id`
- Actions: `mark-paid`, `retry`, `items/:itemId/deliver`, `refund`
- `GET /admin/digital/suppliers`

The web app proxies these under `/api/digital/*` and `/api/admin/digital/*`; the
browser never receives the API host or a supplier secret.

## Customer form schema

`DigitalProductType.inputSchema` is a JSON array:

```json
[
  { "key": "player_id", "label": "Player ID", "type": "number", "required": true },
  { "key": "server", "label": "Server / Region", "type": "select", "required": true, "options": ["Bangladesh", "India", "Global"] }
]
```

Supported field types: `text`, `textarea`, `number`, `email`, `select`. The API
validates required fields and drops unknown keys before saving the order item;
the storefront renders the same schema in the buy form. The Admin console creates
or edits the schema as JSON.

## Security

- `DIGITAL_CODE_SECRET` (min 32 chars) encrypts code stock. If absent it derives
  a key from `OTP_HASH_SECRET`, so production must set the dedicated secret;
  changing it makes existing codes unreadable.
- Codes are stored encrypted, with a unique SHA-256 `codeHash` so duplicate stock
  is rejected without storing plaintext.
- Buyer access is scoped by `order.userId`; a foreign order returns 404.
- Idempotency keys are unique per customer; replaying a request returns the same
  order instead of charging/delivering twice.
- Payment references and delivery notes are staff-entered and audited; supplier
  API keys are not stored in the database or exposed by any endpoint.
- Admin endpoints require the `DIGITAL_MANAGE` permission or the Admin role and
  every action writes an audit entry.

## Operations

1. Admin → Digital control center → **Product types**: create the type and input
   schema.
2. **Catalogue & codes**: create a product (draft or approved), then add code
   stock for a `CODE_POOL` product.
3. Customer places an order → status `PENDING_PAYMENT`.
4. Staff verifies the payment reference → **Mark paid**. Code/download orders
   deliver immediately; manual/provider orders enter the review queue.
5. For a review item, record the supplier reference or delivery note → the
   customer sees it on the order page. Refund releases reserved codes and writes
   an audit event.
6. Low code stock appears in the summary and on the Admin dashboard.

### Local development

```bash
# API (after building)
cd apps/api && set -a && . ./.env && set +a && node dist/main.js

# End-to-end: requires the API on :4000 and local PostgreSQL
node apps/api/test/digital-commerce.e2e.mjs
```

The end-to-end script creates its own approved products (unique names), exercises
code-pool delivery, stock exhaustion, manual review and manual delivery, download
delivery, validation, idempotency, refunds, code masking and access control. It
is not wired into CI and leaves generated test products in the local database.

## Not included in this increment

- Payment gateway/webhook verification and automated renewal billing.
- Provider adapter interface and any live top-up/subscription supplier.
- Seller-authored digital products (Admin-only authoring for now).
- Scheduled subscriptions, renewal reminders and cancellation UI.
- Signed/expiring download URLs (the Admin-configured URL is released only after
  successful delivery).
- A finance ledger; amounts are recorded on orders and refunds are status/audit
  entries, not payment-provider reversals.

Those need explicit product and provider decisions before implementation.
