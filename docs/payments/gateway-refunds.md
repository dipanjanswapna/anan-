# Gateway refunds (SSLCommerz + bKash merchant)

One ledger, one money rule set, two provider identities. Normal-order return
refunds and pre-order advance refunds both go through
`GatewayRefundService` (`apps/api/src/modules/payments/gateway-refund.service.ts`).

## Identity per method (never mixed)

| | SSLCommerz | bKash merchant |
| --- | --- | --- |
| Refund by | validated `bankTranId` + our stable `refe_id` (`ANANRET…` / `ANANPRE…`) | `paymentID` + wallet `trxID`, sku = same stable reference |
| Provider proof | `refund_ref_id` | `refundTrxID` |
| Verify with | `refundQuery(refund_ref_id)` — SUCCESS, or processing | `refundStatus(trxId, paymentId)` — Completed, amount + BDT match |
| Attempt proof on `PaymentAttempt` | `bankTranId` | `bkashPaymentId`, `bkashTrxId` |

Personal bKash (`BKASH`), Nagad, Rocket, bank transfer, cash and wallet
credits are **not** gateways. Their orders have no paid `PaymentAttempt` for
refund purposes, so eligibility is `NOT_PAID_ONLINE` and the existing manual
refund record stays the path. COD is the same.

## Ledger: `GatewayRefund`

One row per return (`ANANRET<returnId-tail>`) or pre-order refund
(`ANANPRE<refundId-tail>`), unique `clientReference`. A retry reuses the row,
the reference and the provider refund id — it never sends a second refund.
Statuses: `INITIATED → ACCEPTED → COMPLETED`, or `FAILED`,
`VERIFY_FAILED`, `REVIEW_REQUIRED` (the last two are the admin review queue,
`GET /api/v1/admin/payments/gateway-refunds/review`).

## Money rules (one place: `GatewayRefundService`)

- Amount comes from the admin (server-validated paisa), never from the buyer.
- Total across completed/accepted rows for an attempt can never exceed the
  paid attempt amount. Existing return bookkeeping (parcel cap, finance
  reversal, loyalty clawback, subsidy/coupon release) still runs afterwards.
- Only `COMPLETED`/`ACCEPTED` lets the admin return flow mark the return
  `REFUNDED`. `FAILED`/`REVIEW_REQUIRED` stops the flow with the provider
  message — the return is never marked refunded for money that did not move.
- A provider timeout is read back with the provider's own status query.
  Read-back `COMPLETED` finishes the refund; anything unclear goes to
  `REVIEW_REQUIRED`. A timeout is never retried blind.
- The provider pin: if the admin screen sends a provider, it must equal the
  order's own provider or the call is refused.

## Admin flow

`PATCH /api/v1/admin/returns/:id/review` with `action: "GATEWAY_REFUND"`,
`refundAmountPaisa`, optional `refundProvider`. Eligibility check:
`GET /api/v1/admin/returns/:id/refund-eligibility`
(`eligible`, `reason`: `NOT_PAID_ONLINE` / `ALREADY_REFUNDED` /
`REVIEW_REQUIRED`, `provider`). On success the return bookkeeping records
the provider proof as the refund reference; the wallet is **not** credited
again (the gateway already paid the buyer).

Pre-order advances: `refundThroughGateway` → `PaymentsService
.refundPreOrderAdvance` → the same ledger (`refundPreOrder`). The existing
`PreOrderRefund` bookkeeping (PAID, reference, `refundedPaisa`,
`PreOrderEvent`) is preserved.

## Migration

`20261212120000_gateway_refunds` — additive (new enums + table + FK to
`PaymentAttempt`). Tested with `prisma migrate deploy` against a real
PostgreSQL 16 on 2026-12-12: all migrations apply cleanly, `GatewayRefund`
table + columns verified.

## Live testing needs

- bKash merchant credentials + a paid sandbox order (refund window/permission
  is merchant-side).
- SSLCommerz store credentials + public IPN for a paid sandbox order.

## Admin review queue screen

`/admin/payments-review` now has a second section, **Refund review queue**,
backed by `GET /admin/payments/gateway-refunds/review` (rows in
`REVIEW_REQUIRED`, `VERIFY_FAILED`, `INITIATED` or `FAILED`).

- **Verify with provider** — `POST /admin/payments/gateway-refunds/review/:refundId/verify`.
  Asks bKash (`refundStatus`) or SSLCommerz (`refundQuery`) about that row.
  It never sends a second refund.
- **Mark completed after proof** — `POST .../complete` with a proof note.
  Works only after the provider answer says completed; without proof the
  call is refused.

Customer side: order detail (`returnRequest.gatewayRefund`) and
`GET /api/v1/payments/bkash/orders/:orderId/refund-status` show a safe
status line only: status, provider, amount and confirmed time. Provider
refund IDs stay on admin screens.

## Follow-ups (dynamic backlog)

- Auto-verify stuck refunds on a timer instead of only by admin button.
- Provider webhook/IPN for refund completion, so customers see the final
  status without an admin click.
- Seller notice when a gateway refund completes or fails.
- Refund ageing report: rows stuck longer than 24 hours escalate to admin.
- Live sandbox test with real bKash merchant + SSLCommerz credentials,
  then record the exact provider answers here.
