# Courier and delivery verification

Run `node scripts/courier-check.mjs` before a production launch. It checks
credential completeness, webhook secrets and the public API URL. It does not
call any courier.

## Before a live booking

1. Configure one provider fully in the server environment.
2. Set `ANAN_PUBLIC_API_URL` to the HTTPS API URL.
3. Set that provider's webhook secret.
4. Book one sandbox or real parcel through the seller delivery screen.
5. Confirm the webhook reaches `/api/v1/delivery/webhooks/<provider>`.
6. Confirm the shipment status maps to the ANAN shipment status.
7. Confirm the COD amount and delivery charge are stored in paisa.
8. Test one cancellation or return where the provider supports it.

## Retry and reconciliation

- A failed booking must leave the shipment unbooked.
- A repeated webhook must not apply the same status twice.
- A status poll must recover a missed webhook.
- A delivery charge lookup failure must not fail a booking that already landed.
