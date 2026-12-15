# Payment gateway verification

Use this checklist before a production launch. Real provider calls need real
sandbox credentials and a public HTTPS callback URL.

## SSLCommerz

1. Set `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD` and `SSLCOMMERZ_IS_LIVE=false`.
2. Set `ANAN_PUBLIC_API_URL` to the HTTPS API URL and `ANAN_PUBLIC_WEB_URL` to the HTTPS web URL.
3. Run `node scripts/payment-gateway-check.mjs`.
4. Place a sandbox order with `paymentMethod: "SSLCOMMERZ"`.
5. Complete the hosted payment in the provider sandbox.
6. Confirm the IPN reaches `POST /payments/sslcommerz/ipn` and the order moves to `PAID`.
7. Run the reconciliation worker and confirm no stale `UNPAID` order remains.
8. Test one refund through `gateway-refund.service.ts` and confirm the provider response is stored.

## bKash merchant

1. Set all four `BKASH_*` credentials and `BKASH_IS_LIVE=false`.
2. Run `node scripts/payment-gateway-check.mjs`.
3. Place a sandbox order with `paymentMethod: "BKASH_MERCHANT"`.
4. Complete the bKash sandbox payment.
5. Confirm the callback updates the order to `PAID`.
6. Test one refund and confirm the provider response is stored.

## Personal MFS

1. Set `MFS_WEBHOOK_SECRET`.
2. Run `apps/api/test/mfs-payment.e2e.mjs` against a running API.
3. Confirm duplicate `trxId` is rejected and the order moves to `PAID`.
4. Confirm a wrong sender or amount is rejected.
