# SSLCommerz hosted checkout (sandbox-first)

Status: **implemented on the official `sslcommerz-lts` package, mock-verified**.
A real sandbox transaction is **BLOCKED** in this environment (no merchant
credentials and no publicly reachable IPN URL).

## Library

All provider calls go through the official `sslcommerz-lts` package
(`new SSLCommerzPayment(store_id, store_passwd, is_live)`): `init`, `validate`,
`initiateRefund` (with a stable `refe_id` per refund row), `refundQuery`,
`transactionQueryByTransactionId` and `transactionQueryBySessionId`.
`SslCommerzClient` wraps the library and keeps the safety rules the library
does not have: its own timeout (the library has none), a retryable failure
when the library resolves with a network `Error`, an HTTPS gateway-URL host
check, and exact paisa conversion at this boundary only.

## Flow

```
Customer checkout (web)
  POST /api/account/me/checkout { addressId, idempotencyKey, paymentMethod: "SSLCOMMERZ" }
    → Order(paymentMethod = SSLCOMMERZ, paymentStatus = UNPAID), stock reserved,
      coupon RESERVED (not committed)
  POST /api/payments/sslcommerz/initiate { orderId }        (cookie → API proxy)
    → PaymentAttempt(INITIATED, amountPaisa = Order.totalPaisa)
    → SSLCommerz POST /gwprocess/v4/api.php  → sessionkey + GatewayPageURL
    → browser is redirected to the validated HTTPS gateway URL

Gateway → customer returns to /checkout/success | /checkout/fail | /checkout/cancel
Gateway → server-to-server IPN: POST /api/v1/payments/sslcommerz/ipn
    → PaymentNotification (unique fingerprint; duplicates are no-ops)
    → GET /validator/api/validationserverAPI.php?val_id=…
    → require status VALID/VALIDATED, matching tran_id, amount, currency, store_id
    → risk_level = 1 → REVIEW_REQUIRED (never paid, never fulfilled)
    → otherwise transaction: attempt PAID, order paymentStatus PAID,
      coupon committed, OrderEvent + PAYMENT_CONFIRMED outbox event
```

The success/fail/cancel pages only **display** the API's recorded state. A page
visit can never mark an order paid.

## Routes

| Route | Auth | Purpose |
| --- | --- | --- |
| `GET /api/v1/payments/sslcommerz/availability` | public | `{ available, environment }` capability probe; no credentials |
| `POST /api/v1/payments/sslcommerz/initiate` | customer bearer | Create/reuse an attempt and return the hosted checkout URL |
| `POST /api/v1/payments/sslcommerz/ipn` | public provider callback | Validate the notification and settle the order |
| `GET /api/v1/payments/sslcommerz/orders/:orderId` | customer bearer | Authoritative payment state for the result pages |
| `POST /api/v1/admin/payments/review/:attemptId/reconcile` | admin | Ask the provider about one attempt; report only, never marks paid |
| `GET /api/v1/admin/payments/refund/:refundRefId` | admin | Ask the provider about one gateway refund |

Web bridge: `GET/POST /api/payments/sslcommerz/*` forwards the cookie session to
the API. The IPN is deliberately **not** proxied: it must reach the API directly
so the web tier can never appear to confirm a payment.

## Data

Migration `20261202120000_sslcommerz_payments` (additive):

- `PaymentMethod` gains `SSLCOMMERZ`.
- `PaymentAttempt` — one row per attempt: trusted `amountPaisa`, unique `tranId`,
  provider `sessionKey`/`gatewayUrl`, `valId`, `bankTranId`, `cardBrand`,
  `riskLevel`, `status`, `paidAt`.
- `PaymentNotification` — durable IPN inbox with unique `fingerprint`,
  `state` (RECEIVED/PROCESSED/IGNORED/FAILED) and the raw payload.

No card number, CVV or OTP is requested, returned or stored. Money stays integer
paisa in the database; the decimal form exists only in the provider request.

## Payment states

`INITIATED → PAID` (validated IPN), `INITIATED → FAILED | CANCELLED | EXPIRED`
(terminal provider status), `INITIATED → REVIEW_REQUIRED` (risk or mismatch).
A paid attempt is never overwritten by a later failure callback.

## Money and the order

- The payable amount is always `Order.totalPaisa`, read inside the initiate call.
  The browser never supplies an amount.
- An unpaid online order whose payment fails, cancels or expires is cancelled and
  its reserved variant + product stock is restored exactly once (only while the
  order is still `PENDING_SELLER_ACCEPTANCE`).
- A paid order keeps the coupon committed; a released order returns the coupon
  capacity.
- COD is unchanged: `paymentMethod = CASH_ON_DELIVERY`, `promise commit` at
  placement, no IPN involved.

## Environment

```dotenv
SSLCOMMERZ_STORE_ID=
SSLCOMMERZ_STORE_PASSWORD=
SSLCOMMERZ_IS_LIVE=false          # true is refused outside NODE_ENV=production
SSLCOMMERZ_API_TIMEOUT_MS=12000
ANAN_PUBLIC_WEB_URL=http://localhost:3000
ANAN_PUBLIC_API_URL=http://localhost:4000
```

With both credentials empty the feature reports `available: false`, checkout
offers COD only, and `initiate` answers 503 with a configuration message. Live
mode is rejected outside production inside `readSslCommerzConfig`.

## Sandbox setup

1. Register at <https://developer.sslcommerz.com/registration/> and copy the
   sandbox Store ID / password into the API environment.
2. Set `ANAN_PUBLIC_API_URL` to an origin SSLCommerz can reach over HTTPS
   (the IPN listener must not be `localhost`).
3. The IPN URL sent on every session is
   `${ANAN_PUBLIC_API_URL}/api/v1/payments/sslcommerz/ipn`; it is also worth
   registering the same URL in the merchant panel.
4. Sandbox test card: `4111111111111111`, exp `12/26`, CVV `111`,
   mobile OTP `111111`.

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @anan/api typecheck` | PASS |
| `pnpm --filter @anan/api build` | PASS |
| `pnpm --filter @anan/api test` | 12 suites / 79 tests PASS (29 payment tests) |
| `pnpm --filter @anan/web typecheck` / `build` / `test` | PASS / PASS / 17 tests PASS |
| `prisma migrate deploy` on disposable PostgreSQL 19 | PASS (all migrations) |
| `prisma migrate diff --from-migrations --to-schema-datamodel` | No difference detected |
| Real SSLCommerz sandbox transaction | **BLOCKED** — no merchant credentials, no public callback URL |

## Known gaps

- No provider refund call yet; return refunds stay manual bookkeeping.
- No scheduled reconciliation of `INITIATED` attempts that never receive an IPN.
- No Admin review screen for `REVIEW_REQUIRED` payments (the state and audit
  events exist; the console does not read them yet).
- Notifications: a validated payment records an outbox event but no customer
  email/SMS channel exists.
- Sellers can accept an online order before its payment is confirmed: the order
  is created `PENDING_SELLER_ACCEPTANCE` at checkout and acceptance is not yet
  gated on `paymentStatus = PAID`. Gating acceptance (or hiding unpaid online
  orders from seller queues) is follow-up work.
- Live onboarding requires the production IP allowlist and secrets management.
