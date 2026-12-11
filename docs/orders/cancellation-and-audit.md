# Customer Order Cancellation & Audit Trail

## Customer cancellation
- Authenticated customers can cancel an order only while its parent order is `PENDING_SELLER_ACCEPTANCE` and every seller sub-order is `PENDING_ACCEPTANCE`.
- The API scopes the order lookup to the authenticated customer; another customer's order ID cannot be used to cancel an order.
- Cancellation, seller-order status changes, stock restoration, and the audit event are committed in one PostgreSQL SERIALIZABLE transaction.
- Repeated cancellation requests are idempotent: an already-cancelled order returns a replay response and does not restore inventory again.
- After a seller accepts, the shopper cannot cancel from the account. The API answers 400: "The seller has accepted this order, so you cannot cancel it. Ask the seller to cancel it for you."
- From that point only the seller can cancel, with a written reason, until the parcel ships (`POST /api/v1/sellers/me/orders/:id/cancel`). Cancelling restores stock and writes `SELLER_ORDER_CANCELLED`.
- Admin has no order cancel or decline action.
- Customer UI only shows the cancellation action while the order is pending seller acceptance. A note explains when the seller has taken over.

## API
- `POST /api/v1/customers/me/orders/:id/cancel`
- Same-origin web proxy: `POST /api/account/me/orders/:id`

## Audit data
`OrderEvent` records the order, actor user ID/role, event type, optional note/metadata and timestamp. Current event: `CUSTOMER_CANCELLED`.

## Operational notes
- The migration `20261128010000_order_cancellation_audit` creates the audit table and foreign key/indexes.
- Apply reviewed versioned migrations in production; do not use Prisma `db push` against production.
- This feature does not implement post-acceptance returns/refunds or admin overrides. Post-acceptance cancellation belongs to the seller, as described in `docs/sellers/seller-order-management.md`.
