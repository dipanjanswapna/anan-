# Customer order history

The customer order list is a server-side, ownership-scoped history. The browser
sends filters, search, sort and page to the API; the API validates every value,
bounds paging and returns the page together with tab counts. No schema migration
was needed: the existing `Order(userId, createdAt)` index and `OrderEvent` table
are enough.

## API

### `GET /api/v1/customers/me/orders`

Requires a customer session (`anan_session` / Bearer token). The query is
validated by `parseOrderHistoryQuery` in
`apps/api/src/modules/customers/order-history.ts`. Invalid values return `400`
with a clear message instead of being silently ignored.

| Query | Values | Default | Notes |
|---|---|---|---|
| `page` | whole number 1–10000 | `1` | offset paging |
| `limit` | whole number 1–50 | `20` | capped |
| `status` | `ALL`, `ON_THE_WAY`, `DELIVERED`, `CANCELLED`, `RETURNED` | `ALL` | case-insensitive |
| `search` | up to 100 characters | empty | case-insensitive match on order id, store name, product name (English or Bangla) and variant SKU; control characters refused |
| `from`, `to` | ISO date-time or `YYYY-MM-DD` | none | inclusive; `from` must not be after `to`; date-only `to` means end of that UTC day |
| `sort` | `newest`, `oldest`, `total_desc` | `newest` | id tie-break keeps pages disjoint |

`ON_THE_WAY` covers `PENDING_ADMIN_CONFIRMATION`, `PENDING_SELLER_ACCEPTANCE`,
`PROCESSING` and `SHIPPED`. `RETURNED` means the order has at least one seller
order with a return request, regardless of the parent status.

Response shape:

```json
{
  "orders": [ /* order cards: id, status, totalPaisa, paymentMethod, paymentStatus,
                  createdAt, sellerOrders[items[image]] */ ],
  "pagination": { "page": 1, "limit": 20, "total": 24, "totalPages": 2 },
  "counts": { "all": 24, "onTheWay": 18, "delivered": 4, "cancelled": 2, "returned": 1 }
}
```

The tab counts are computed with the same ownership, search and date filters as
the list, so a tab never promises rows the list cannot show. Every query adds
`userId = <session user>`; another customer's order is never counted or returned.

### `GET /api/v1/customers/me/orders/:id`

Ownership is enforced as before (another customer's id → `404`). The response no
longer includes the raw `events` array; it includes a customer-safe `history`
timeline, newest first:

```json
{ "id": "evt-id", "type": "SELLER_ORDER_ACCEPTED", "title": "Seller accepted the order",
  "detail": "Seller accepted the order.", "at": "2026-12-17T19:32:26.590Z", "actor": "Seller" }
```

- `buildOrderHistory` uses an allow-list of customer-relevant `OrderEvent`
  types (placed, payment confirmed/review, cancellation, acceptance, courier and
  rider updates, delivery, return and refund updates). Internal events such as
  `COD_SETTLED`, `COD_AMOUNT_MISMATCH`, admin notes and unknown future types
  are dropped. A new internal event needs an allow-list entry before customers
  see it.
- Payment-review and rejection entries use fixed customer-facing text, not the
  internal review note. Other notes are stripped of control characters,
  collapsed and cut at 300 characters.
- `actor` is one of `You`, `Seller`, `ANAN`, `System`.
- Physical checkout records placement on the order and in the outbox, not as an
  `OrderEvent`. When no placement event exists, the service adds one
  `Order placed` entry at `order.createdAt`; it is never duplicated.

## Web

- `/orders` (`components/customer-orders.tsx`): status tabs with counts, search
  with debounce, time range (all / 30 days / 6 months), sort (newest / oldest /
  highest total), paging (20 per page), cancel action, retry and empty states,
  item thumbnails. Every change calls the API through `/api/account/me/orders`.
- `/account` → Orders & Returns (`components/account/account-portal.tsx`): the
  same server-side status/time filters, search and paging; the overview only
  fetches `limit=1` to keep the latest-order card and order total.
- `/orders/[id]` (`components/customer-order-tracking.tsx`) and the account
  order detail show the `history` timeline with icon, actor and local time.
- The client helpers live in `apps/web/src/lib/order-history.ts`; the proxy
  `apps/web/src/app/api/account/[...path]/route.ts` already allow-lists the
  query keys `page, limit, search, status, variantId, sort, from, to`.

## Evidence (2026-12-17)

- API Jest `order-history.spec.ts`: 30/30 (query validation, bounds, ownership
  filter, search, status mapping, counts, sort tie-break, timeline allow-list,
  internal event hiding, note clean-up, synthetic placement and dedupe,
  cross-customer refusal, detail history without raw events).
- Web Vitest `order-history.test.ts`: 7/7 (query string building, period dates,
  counts and pagination helpers, labels).
- API `typecheck` and `nest build` pass; web `typecheck`, ESLint and Vitest
  pass; `next build` pass.
- PostgreSQL 16.2 + API runtime check: created 24 COD orders for the demo
  customer, set 4 delivered (one with a return request), 2 cancelled, moved the
  oldest order 200 days back and added `SELLER_ORDER_ACCEPTED`,
  `COURIER_TRACKING_UPDATED` and an internal `COD_SETTLED` event. The list
  returned 20 rows on page 1 and 4 on page 2, total 24, counts
  all 24 / on the way 18 / delivered 4 / cancelled 2 / returned 1; status,
  `search=panjabi` (2), `from` last 30 days (23), `sort=oldest`, `limit=51` →
  400 and bad status → 400 behaved as specified. Order detail `history` showed
  `Order placed`, courier update and acceptance, and did not contain the
  internal settlement note or raw `events`.
- Real browser check (Playwright Chromium headless shell, web dev server :3000,
  API :4000, PostgreSQL 16.2) on `/orders`, `/orders/[id]` and
  `/account?section=orders`: tab counts rendered, clicking Delivered sent
  `?status=DELIVERED` and showed 4, Returned showed 1, typed search sent
  `?search=panjabi` and showed 2, time range sent `from=...` and showed 23,
  sort sent `?sort=oldest`, Next sent `?page=2` and showed 21–24 of 24; the
  timeline showed `Order placed`, courier update and seller acceptance with no
  internal settlement text; the account portal Delivered filter and order detail
  history rendered; no page errors. The order reference on the card uses the
  Inter font stack because the headless shell had no system monospace font (an
  environment font issue, not a layout rule).

## Not verified / limits

- The full Playwright E2E suite, Staging and Production were not run for this
  change.
- Filtering and counts are offset-based; very deep pages (`page` up to 10000)
  are bounded but not keyset-paged.
- Timeline notes still come from stored `OrderEvent` rows; events that were
  never written (for example an old seller status change without an event) do
  not appear.
