# bKash merchant checkout (tokenized, hosted)

Status: **implemented on the `bkash-payment-gateway` package, mock-verified**.
A real sandbox transaction is **BLOCKED** in this environment (no merchant
credentials and no publicly reachable callback URL). Putting the merchant
credentials in the environment is the only step left for a live test.

This is the **merchant API**: the buyer pays on bKash's own hosted page with
their own wallet. It is a different path from the personal-number bKash
method (`BKASH` in `PaymentMethod`), where the buyer sends money to a
platform number and submits a transaction ID. The merchant path never asks
for a number and never uses the SMS panel.

## Library

All provider calls go through `bkash-payment-gateway@2.0.1`
(`new BkashGateway({ baseURL, key, secret, username, password })`):
`createPayment`, `executePayment`, `queryPayment`, `searchTransaction`,
`refundTransaction` and `refundStatus`. `BkashClient` wraps the library and
keeps the safety rules the library does not have:

- credentials come from the environment only (`BKASH_API_KEY`,
  `BKASH_API_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD`) and are never logged;
- live mode is refused outside `NODE_ENV=production`;
- the base URL is pinned to `checkout.sandbox.bka.sh` (sandbox) or
  `checkout.bka.sh` (live); any other host is a configuration error;
- money is integer paisa in the database and is converted to taka only at
  this boundary (and back, exactly, on settlement);
- every call is raced against our own timeout (`BKASH_API_TIMEOUT_MS`,
  default 15s). The library's `executePayment` aborts at 30s, and its GET
  calls (`queryPayment`, `searchTransaction`) have no timeout at all;
- an execute timeout is resolved by `queryPayment`, never by guessing. Only
  a `COMPLETED` result is ever treated as paid.

The library's `createPayment` response type has no `bkashURL` field, so the
hosted-page URL is built here from the pinned base URL plus `?paymentID=…`
and host-checked before it is returned.

## Flow

```
Customer checkout (web)
  POST /api/account/me/checkout { addressId, idempotencyKey, paymentMethod: "BKASH_MERCHANT" }
    → Order(paymentMethod = BKASH_MERCHANT, paymentStatus = UNPAID), stock reserved,
      coupon RESERVED (not committed)
  POST /api/payments/bkash/initiate { orderId }        (cookie → API proxy)
    → PaymentAttempt(provider = BKASH, INITIATED, amountPaisa = Order.totalPaisa, tranId)
    → bKash createPayment → paymentID
    → browser is redirected to the bKash hosted page

Buyer pays → bKash returns the buyer to the merchant callback URL:
  GET /api/v1/payments/bkash/callback?paymentID=…&status=success
    → server executes the payment (queryPayment fallback on timeout)
    → require COMPLETED + exact amount + currency BDT +
      merchantInvoiceNumber == stored tranId
    → 302 to the web result page (/checkout/success|fail|cancel?order=…)
    → transaction: attempt PAID (+ bkashTrxId), order paymentStatus PAID,
      coupon committed, PAYMENT_CONFIRMED outbox event
    → any mismatch → REVIEW_REQUIRED (never paid, never fulfilled)
```

The callback URL must be pointed at the API route above from the merchant
configuration (the library takes no callback URL). Deployment needs
`ANAN_PUBLIC_WEB_URL` and `ANAN_PUBLIC_API_URL` set; the browser's redirect
target host comes only from those values.

The result page only **displays** the API's recorded state (`statusForOrder`
is provider-agnostic, so the same endpoint shape serves SSLCommerz and
bKash). A page visit can never mark an order paid.

## Routes

| Route | Auth | Purpose |
| --- | --- | --- |
| `GET /api/v1/payments/bkash/availability` | public | `{ available, environment }` capability probe; no credentials |
| `POST /api/v1/payments/bkash/initiate` | customer bearer | Create/reuse an attempt and return the hosted checkout URL |
| `GET /api/v1/payments/bkash/callback` | public (provider return) | Execute + verify, then 302 to the web result page |
| `GET /api/v1/payments/bkash/orders/:orderId` | customer bearer | Authoritative payment state for the result pages |
| `GET /api/v1/admin/payments/bkash-refund/:trxId/:paymentId` | admin | Ask bKash about one refund |
| `GET /api/v1/admin/payments/bkash-transaction/:trxId` | admin | Search one wallet transaction |
| `POST /api/v1/admin/payments/review/:attemptId/reconcile` | admin | Reconcile a bKash attempt; report only, never marks paid |

Web bridge: `GET/POST /api/payments/bkash/*` forwards the cookie session to
the API (availability is public). The callback is deliberately **not**
proxied: bKash must reach the API directly, and the API bounces the browser
to the result page itself.

## Data

Migration `20261212090000_bkash_merchant` (additive only):

- `PaymentProvider` gains `BKASH`.
- `PaymentMethod` gains `BKASH_MERCHANT` — a distinct checkout path from the
  personal-number `BKASH`, so merchant orders never enter the MFS expiry
  sweep and never show the manual-claim panel.
- `PaymentAttempt.bkashPaymentId` (from `createPayment`) and
  `bkashTrxId` (wallet proof from execute/query).

## Configuration

| Variable | Meaning |
| --- | --- |
| `BKASH_API_KEY`, `BKASH_API_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD` | Merchant credentials; all four required, empty disables the option |
| `BKASH_IS_LIVE` | `true` only in production; otherwise the sandbox host is used |
| `BKASH_BASE_URL` | Optional override, but the host must still be the pinned bKash host |
| `BKASH_API_TIMEOUT_MS` | Per-call timeout, clamped to 2–60s (default 15s) |
| `ANAN_PUBLIC_WEB_URL`, `ANAN_PUBLIC_API_URL` | Trusted origins for the result redirect and merchant callback |

## Refunds

`BkashClient.refundTransaction` (full or partial, exact paisa → taka string)
and `refundStatus` are implemented and the admin refund-status route is
live. Order-level refund still goes through the existing admin review flow;
wiring a merchant refund into that flow is future work, not done here.

## What stops the money from going wrong

- The payable amount is always `Order.totalPaisa`, read inside the initiate
  call. The browser never sends an amount.
- Settlement requires all of: `transactionStatus = COMPLETED`, exact amount,
  `BDT`, and `merchantInvoiceNumber` equal to the stored `tranId`.
- A buyer returning with `status=success` proves nothing by itself; the
  server executes the payment and only then settles.
- `BKASH_MERCHANT` orders are excluded from the personal-MFS unpaid-order
  expiry sweep, so a slow bKash confirmation is never cancelled by it.
- Coupons stay `RESERVED` until settlement commits them, so discounts are
  paid out exactly when the money is confirmed.

Blocked for a live test: real merchant credentials, and a publicly reachable
HTTPS callback URL.
