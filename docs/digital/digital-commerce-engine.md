# Digital commerce engine

ANAN sells physical goods and digital goods on one platform. The digital side is
configurable from the Admin console: a new product category, its customer input
form, its plans, its delivery route and its code stock do not require new backend
code. A new *supplier integration* is the exception — it needs an adapter and a
test before it can be routed to.

- API module: `apps/api/src/modules/digital`
- Web storefront: `/digital`, `/digital/[slug]`, `/digital/orders`,
  `/digital/orders/[id]`, `/digital/subscriptions`
- Admin console: `/admin/digital` (Fulfilment, Catalogue & codes, Product types,
  Suppliers, Subscriptions, Finance & ledger)
- Migrations: `20261130100000_digital_commerce_engine`,
  `..._digital_code_hash`, `20261130110000_digital_subscriptions_finance`
- Seed: `apps/api/prisma/seed-digital.ts` (six categories + manual supplier)
- End-to-end scripts: `apps/api/test/digital-commerce.e2e.mjs` (26 assertions)
  and `apps/api/test/digital-advanced.e2e.mjs` (22 assertions, mock provider)

## Product categories

The seed creates one `DigitalProductType` per category, each with its own JSON
input schema. The Admin can add more types at runtime.

| Type code | Category | Example delivery |
| --- | --- | --- |
| `AI_SUBSCRIPTION` | AI subscription and AI tools | Authorised provisioning, recurring term |
| `GAME_TOPUP` | Gaming top-up | Provider API by Player ID / server |
| `GIFT_CARD` | Gift cards and wallet codes | Encrypted code pool |
| `SOFTWARE_LICENSE` | Software and licence keys | Code pool or provider |
| `CLOUD_SERVICE` | Cloud and developer services | Provider provisioning |
| `DIGITAL_DOWNLOAD` | E-books, templates, courses | Instant signed-link release (configured URL) |

## Principles

1. **Nothing is public until approved.** A digital product is visible only when
   `status = APPROVED`, its `DigitalProductType.isActive` and its plan
   `isActive`. Draft and archived listings are excluded from the catalogue,
   detail endpoint and search. Important edits move a product back to review
   (`DRAFT`) unless it is re-approved.
2. **Payment is verified server-side.** There is no card gateway in this
   increment; an Admin records the payment reference (`POST
   /admin/digital/orders/:id/mark-paid`) and only then does fulfilment start. A
   browser success page can never deliver an order.
3. **Separate money from fulfilment.** `DigitalOrder` (order) and
   `DigitalFulfillment` (per-item delivery attempt) are different records.
   `DigitalOrderEvent` is the audit trail; `DigitalDelivery` holds the result.
4. **One code, one order.** `DigitalCode` rows are encrypted with AES-256-GCM and
   claimed inside a transaction using `FOR UPDATE SKIP LOCKED`, so two orders can
   never receive the same code.
5. **Anonymous has no access to customer input.** Order input and delivery codes
   are returned only to the buyer or staff. The Admin view of a code is masked;
   the buyer sees the plaintext in the order page.
6. **No unsupported product.** Shared or unauthorised ChatGPT, Claude or Gemini
   accounts are not sold. An AI listing is a normal digital product and can only
   be fulfilled through an authorised reseller/provisioning channel; the demo AI
   listing stays a draft.

## Data model

| Model | Responsibility |
| --- | --- |
| `DigitalProductType` | Category code, name, default delivery mode and JSON input schema used to render the customer form |
| `DigitalProduct` | Listing: type, slug, delivery mode, supplier key, selling/cost price, SLA, instructions, download URL, approval status |
| `DigitalPlan` | Plan, denomination or package with its own selling price, supplier cost, duration, stock label and active flag |
| `DigitalSupplier` | Supplier route (key, name, kind, active flag). Adapter credentials stay in deployment env, never in the database |
| `DigitalCode` | Encrypted stock (the code inventory), SHA-256 hash for duplicate detection, `AVAILABLE / RESERVED / DELIVERED / VOID` |
| `DigitalOrder` | Customer, unique order number, status, totals, payment method/reference, idempotency key, auto-renew consent |
| `DigitalOrderItem` | Purchased product/plan, quantity, validated input, fulfillment status, attempts, supplier reference, cost snapshot |
| `DigitalDelivery` | Delivery type (`CODE`, `DOWNLOAD`, `MANUAL`, `PROVIDER`), note, code reference |
| `DigitalOrderEvent` | Order status/audit events with actor role |
| `DigitalSubscription` | Recurring term: product/plan, start, expiry, status, consent, cancellation, renewal price |
| `DigitalRenewal` | Renewal history with period, amount, payment reference and status |
| `DigitalRefund` | Refund request/outcome linked to its order and audit note |
| `DigitalLedgerEntry` | Immutable `SALE` and `REFUND` financial entries with amount, cost and margin basis |

`User.digitalOrders` and `SellerProfile.digitalProducts` link orders and future
seller attribution. Product authoring is Admin-only in this increment.

## Delivery modes

| Mode | Behaviour |
| --- | --- |
| `CODE_POOL` | Claims one encrypted code per quantity with `SKIP LOCKED`, marks it `DELIVERED`, writes a `CODE` delivery. Empty stock → `REQUIRES_REVIEW`. Quantity is one per order item. |
| `INSTANT_DOWNLOAD` | Writes a `DOWNLOAD` delivery with the product's configured URL only after payment; the URL is returned to the buyer only when the item succeeded. |
| `PROVIDER_API` | Calls the supplier adapter outside the DB transaction. Success writes a `PROVIDER` delivery and supplier reference; a transient failure queues a retry; a fatal answer routes to `REQUIRES_REVIEW`. |
| `MANUAL` | Order enters the review queue; an Admin fulfils with the supplier and records the delivery note/reference. Every action is audited. |

A route is selected per product, not per type, so one type can have an instant
code product and a manual product.

### Provider adapter

`digital-provider.ts` defines a small adapter contract: send the order item,
supplier reference and customer input to the supplier, then interpret
`delivered` / `retryable` / `fatal`. The built-in HTTP JSON adapter reads:

- `DIGITAL_PROVIDER_<KEY>_URL` — supplier endpoint
- `DIGITAL_PROVIDER_<KEY>_TOKEN` — bearer token, optional
- `DIGITAL_PROVIDER_MAX_ATTEMPTS` — attempts before manual review (default 3)
- `DIGITAL_RETRY_INTERVAL_MS` — retry worker interval (default 60s)

`<KEY>` is the supplier key uppercased with non-alphanumerics replaced by `_`.
The adapter list is exposed as status only; tokens are never returned by an API
or sent to the browser. A new supplier with a different protocol needs one
adapter implementation and a sandbox test; after that it is reusable by any
product through its `supplierKey`.

## Status flow

`PENDING_PAYMENT → PAID → QUEUED → PROCESSING → DELIVERED`

- Any quantity failure with no successes → `FAILED` or `REQUIRES_REVIEW`.
- Mixed success → `PARTIALLY_DELIVERED`.
- Transient provider failure → retry worker, attempts capped by
  `DIGITAL_PROVIDER_MAX_ATTEMPTS`; exhausted attempts → `REQUIRES_REVIEW`.
- Admin refund → `REFUNDED`, reserved codes are released, and a `REFUND` ledger
  entry reverses the sale without deleting it. A delivered code is never
  reissued silently.
- Customer-facing statuses: `PENDING_PAYMENT`, `PAID`, `QUEUED`, `PROCESSING`,
  `DELIVERED`, `FAILED`, `REQUIRES_REVIEW`, `CANCELLED`, `REFUND_PENDING`,
  `REFUNDED`, `PARTIALLY_DELIVERED`.

Each item is processed idempotently: an existing delivery is never issued twice,
and retries increment `attempts` and append an order event.

## Subscriptions

A successful delivery of a plan with `durationDays > 0` creates a
`DigitalSubscription` starting at delivery and expiring after the plan term.

- `autoRenew` is accepted at checkout only together with an explicit consent
  timestamp; without consent the API refuses the auto-renew request.
- The Admin **Subscriptions** tab lists effective `ACTIVE / EXPIRING /
  CANCELLED / EXPIRED` states, records a verified renewal (extending the term and
  writing `DigitalRenewal`) and cancels future renewals.
- There is no automatic charge: renewal payment is verified and recorded by
  staff, matching the server-side payment rule.
- The customer page `/digital/subscriptions` shows term, expiry, consent state
  and renewal history, and directs cancellation requests to support.

## Finance

- Each sale stores the supplier cost snapshot on the order item and writes a
  `SALE` ledger entry (selling amount, cost, margin).
- Refund writes a reversal `REFUND` entry and a `DigitalRefund` record; original
  entries are never mutated or deleted.
- `/admin/digital/summary` reports revenue, cost, margin, refunds, subscription
  counts, provider attempt/delivery/success rate and low code stock.
- Low stock and provider outages surface in the Admin summary; there is no
  external alerting channel yet.

## API

Customer (Bearer `anan_session` token; public catalogue endpoints need no auth):

- `GET /digital/products?type=&search=&page=&limit=`
- `GET /digital/types`
- `GET /digital/products/:slug` — input schema and active plans; never exposes cost, supplier key or download URL
- `GET /digital/subscriptions` — effective status and renewal history for the signed-in buyer
- `POST /digital/orders` — `{ items: [{ planId, quantity, input }], idempotencyKey, paymentMethod: "MANUAL", autoRenew?, autoRenewConsent? }`
- `GET /digital/orders`, `GET /digital/orders/:id`

Admin (`DIGITAL_MANAGE` permission, Admin always allowed; Seller/Customer get 403):

- `GET /admin/digital/summary` — order/product/code counts, finance, subscriptions, provider health, low stock
- Types: `GET/POST /admin/digital/types`, `PATCH /admin/digital/types/:id`
- Products: `GET/POST /admin/digital/products`, `PATCH /admin/digital/products/:id` (approve/unpublish, plans and cost sync)
- Codes: `GET/POST /admin/digital/products/:id/codes` (duplicate hashes skipped)
- Suppliers: `GET/POST /admin/digital/suppliers`, `PATCH /admin/digital/suppliers/:id`
- Subscriptions: `GET /admin/digital/subscriptions`, `POST .../:id/renew`, `POST .../:id/cancel`
- Ledger: `GET /admin/digital/ledger`
- Orders: `GET /admin/digital/orders`, `GET /admin/digital/orders/:id`
- Actions: `mark-paid`, `retry`, `items/:itemId/deliver`, `refund`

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
- Codes are stored encrypted with a unique SHA-256 `codeHash`, so duplicate stock
  is rejected without storing plaintext.
- Buyer access is scoped by `order.userId`; a foreign order returns 404.
- Idempotency keys are unique per customer; replaying a request returns the same
  order instead of charging/delivering twice.
- Payment references and delivery notes are staff-entered and audited; supplier
  API keys are not stored in the database or exposed by any endpoint.
- Admin endpoints require `DIGITAL_MANAGE` or the Admin role; every action writes
  an audit entry.
- Customer passwords for AI services are never collected. Only authorised
  provisioning channels are allowed.

## Operations

1. Admin → Digital control center → **Product types**: create the type and input
   schema.
2. **Catalogue & codes**: create a product (draft or approved), set plan selling
   price/cost/term via **Pricing**, then add code stock for a `CODE_POOL`
   product.
3. **Suppliers**: add a supplier key and enable it; attach that key to the
   product's delivery route. Set its endpoint/token in deployment env.
4. Customer places an order → status `PENDING_PAYMENT`.
5. Staff verifies the payment reference → **Mark paid**. Code/download orders
   deliver immediately; provider orders call the adapter; manual orders enter
   the review queue.
6. For a review item, record the supplier reference or delivery note → the
   customer sees it on the order page. Refund releases reserved codes, writes a
   reversal ledger entry and an audit event.
7. **Subscriptions** records verified renewals or cancellation. **Finance &
   ledger** shows revenue, cost, margin, refunds and provider success.
8. Low code stock appears in the summary and on the Admin dashboard.

### Local development

```bash
# API (after building)
cd apps/api && set -a && . ./.env && set +a && node dist/main.js

# Provider path: restart the API with ALL of these env vars, then run the
# advanced test (the test starts its own mock supplier on port 4555)
DIGITAL_PROVIDER_MOCK_URL=http://127.0.0.1:4555/fulfill \
DIGITAL_PROVIDER_MAX_ATTEMPTS=3 \
DIGITAL_PROVIDER_TIMEOUT_MS=1000 \
DIGITAL_RETRY_INTERVAL_MS=5000 \
node dist/main.js

node apps/api/test/digital-commerce.e2e.mjs
node apps/api/test/digital-advanced.e2e.mjs
```

The adapter is selected by the product's `supplierKey`; `DIGITAL_PROVIDER_MOCK_URL`
resolves the generic HTTP adapter for supplier key `mock`. **Without that variable
the engine behaves correctly but differently:** every provider item is parked in
`MANUAL_REVIEW`, so the advanced script cannot exercise delivery. It therefore
checks `GET /admin/digital/suppliers` for the `mock` adapter first, prints the
exact command above and exits with code **2** instead of reporting a cascade of
unrelated failures. Exit codes: 0 all checks passed, 1 a check failed, 2 the API
under test is not configured for provider delivery.

The advanced script covers all six seeded types, supplier adapter configuration,
provider success, cost snapshot, transient 5xx and automatic retry, an unanswered
request (provider timeout) and its recovery, retry exhaustion at
`DIGITAL_PROVIDER_MAX_ATTEMPTS` to review, operator retry after an outage,
dedupicated delivery (a delivered item is never sent to the supplier twice),
fatal rejection to review, manual resolution, consent refusal, subscription
create/renew/cancel, refund ledger, finance summary and the admin authorization
matrix (401 unauthenticated, 403 authenticated seller). Both scripts leave
generated test products and orders in the local database.

## Claim/lease recovery for crashed workers

Each `DigitalOrderItem` now carries two nullable columns, `claimOwner` (a
worker instance token) and `claimExpiresAt` (the lease deadline), with an index
on `(fulfillmentStatus, claimExpiresAt)` (migration
`20261201150000_digital_delivery_claims`). The columns are additive; no existing
row is rewritten and pre-migration `PROCESSING` rows are treated as legacy
claims with no owner.

- **Atomic claim.** A worker acquires an item with a single `UPDATE ... WHERE
  status IN (QUEUED, FAILED) OR (PROCESSING AND claim expired/legacy-stale)
  RETURNING`. Only the worker that gets a row back proceeds; two workers can
  never deliver the same item. `attempts` is incremented at claim time and is
  never reset by recovery, so the configured retry budget still applies.
- **Provider calls stay outside transactions.** The claim is taken and released
  in short transactions; the supplier HTTP call happens between them.
- **Result writes are claim-token checked.** `recordProviderResult` verifies
  `claimOwner === claimToken` before writing, so a stale worker that lost its
  lease cannot overwrite a newer result.
- **Expired provider claim → review.** A `PROVIDER_API` item whose lease
  expired is moved to `MANUAL_REVIEW` with `lastError` explaining that the
  supplier may already have delivered it, and an `CLAIM_EXPIRED_REVIEW` event is
  written. It is **not** retried automatically, because the supplier call may
  have escaped the database transaction. An operator resolves it with
  `POST /admin/digital/orders/:id/retry`.
- **Expired local claim → re-queue.** `CODE_POOL`, `INSTANT_DOWNLOAD` and
  `MANUAL` deliveries commit entirely inside their database transaction, so an
  expired claim for them is re-queued (`QUEUED` + `CLAIM_RECOVERED`) and then
  delivered; nothing was issued by the interrupted attempt.
- **Double issuance guards.** Code-pool and download paths check for an already
  issued/released delivery before issuing again, so a retried item never produces
  a second code or download link.
- **Recovery is safe after restarts.** `recoverExpiredClaims()` is invoked by
  the retry worker before the `FAILED` scan on every tick, and a legacy
  `PROCESSING` row with null claim columns is recovered once its `updatedAt`
  is older than the lease window (`DIGITAL_CLAIM_LEASE_MS`, 10s–15min, default
  120000ms).
- **Terminal failures** still enter the review/refund workflow: retry exhaustion
  at `DIGITAL_PROVIDER_MAX_ATTEMPTS` parks the item in `MANUAL_REVIEW`.

End-to-end coverage: `apps/api/test/digital-recovery.e2e.mjs` (17 checks).

## Not included in this increment

- Payment gateway/webhook verification and automatic recurring charges.
- Dedicated `DigitalProviderCredential` / `DigitalProviderRoute` tables and a
  provider callback endpoint with signature verification. Supplier credentials
  are deployment secrets and supplier routing uses `DigitalProduct.supplierKey`;
  the current adapter is outbound-only.
- Seller-authored digital products (Admin-only authoring for now).
- Signed/expiring download URLs (the configured URL is released only after
  successful delivery).
- External alert delivery (email/SMS/Slack) and a scheduled renewal-reminder job.

Those need explicit product and provider decisions before implementation.
