# Payments and finance: what is proven, and what is not

## The trust model (one page)

| Claim | Where it is enforced |
|---|---|
| A return to a success URL proves nothing | Only `handleIpn` (after `validate`) or `handleBkashCallback` (after `executePayment`) can set `PAID` |
| The amount is never browser-supplied | Amount comes from `Order.totalPaisa` / the reservation row |
| Provider amount, currency, transaction id must all match | `handleIpn`, `handleBkashCallback`, `reconcileAttempt` |
| A risky transaction never auto-pays | `riskLevel === 1` moves the attempt to `REVIEW_REQUIRED` |
| A duplicate callback is a no-op | Unique notification `fingerprint` + guarded `updateMany` on the attempt |
| A failed or cancelled payment releases the order once | `releaseUnpaidOrder` (guarded on `PENDING_SELLER_ACCEPTANCE` and `UNPAID`) |
| A refund never exceeds the paid amount | `GatewayRefundService.reservedPaisa` before every send |
| A refund timeout is read back, never re-sent | `verifySslRefund` / `verifyBkashRefund` |
| One return row = one refund amount | `GatewayRefund.clientReference` + conflict on amount change |

## Fixed in this pass

1. **bKash pre-order advance was marked paid but never recorded.** The bKash
   settle path returned early for `preOrderAdvance` attempts, so the attempt
   became `PAID` while `PreOrderReservation.paidPaisa` and `PreOrderPayment`
   stayed empty. Both providers now share `applyPreOrderAdvance`, which also
   refuses to credit the same transaction reference twice.
2. **Abandoned online checkouts held stock forever.** Only personal mobile
   money orders had an expiry sweep. `OnlineOrderExpiryWorker` (every 5
   minutes, `ONLINE_PAYMENT_WINDOW_MINUTES` default 120) now cancels unpaid
   `SSLCOMMERZ` / `BKASH_MERCHANT` orders past the window, restores stock,
   releases the coupon and loyalty points, and marks stale attempts
   `EXPIRED`. An order with any `PAID` attempt is never selected.
3. **Payment-review permission vocabulary diverged.** The payments module
   checked a hard-coded `PAYMENTS_REVIEW` row while the shared policy uses
   `payments:manage`. STAFF now passes with either row; ADMIN keeps full
   access.

## Rehearsal: how to prove a real sandbox payment

`apps/api/test/payment-sandbox-check.mjs` drives a real sandbox session:

```bash
API_BASE=https://api.staging.example.com/api/v1 \
SESSION_TOKEN=<buyer session> ORDER_ID=<unpaid online order> \
SSLCOMMERZ_STORE_ID=... SSLCOMMERZ_STORE_PASSWORD=... \
ANAN_PUBLIC_WEB_URL=https://staging.example.com \
ANAN_PUBLIC_API_URL=https://api.staging.example.com \
node apps/api/test/payment-sandbox-check.mjs --wait
```

Exit codes: `0` rehearsed, `2` blocked (missing credentials or HTTPS callback
URLs — an honest "not proven"), `1` a real failure.

**Current state: blocked.** This environment has no SSLCommerz store id,
store password or public HTTPS API URL, so no real transaction, IPN delivery
or validation response has been observed. Everything below is verified with
the provider clients faked at the HTTP boundary.

## Verified in this environment

- Unit/integration: payments, bKash client, SSLCommerz client, refund ledger,
  finance, journal, commission, COD settlement (see `pnpm --filter @anan/api test`).
- New tests: advance arithmetic (partial, cleared, over-paid, repeat), the
  abandoned-order sweep (cancels old, leaves fresh, never sweeps a paid
  attempt, ignores COD/MFS), and partial refunds (two partials totalling the
  payment, third refused, mismatched confirmed amount → review, amount change
  on one return refused).

## Known gaps

- **Wallet top-up is still off.** Stored-value top-up needs a nullable
  `PaymentAttempt.orderId` (attempts are currently bound to an order) and a
  decision on stored-value rules; the account screen keeps saying so. Wallet
  **spending** at checkout is also not implemented; refunds do credit the
  wallet ledger.
- **Provider refund of an SSLCommerz partial** is verified against
  `refundQuery`; some SSLCommerz accounts answer with the original transaction
  amount, which would land in the review queue rather than auto-complete. That
  needs one real sandbox refund to confirm.
- **Scheduled reconciliation** is admin-triggered (`POST
  /admin/payments/review/:id/reconcile`) rather than a cron; a nightly job
  would need provider credentials to be useful.
