# Order Lifecycle Engine

This page describes the order status rules that are implemented in the current code.
Read it together with `docs/commerce/cart-checkout-and-delivery.md` and `docs/sellers/seller-finance-settlements.md`.

## Sources of truth

| Concern | Code | Notes |
|---|---|---|
| Parent order status | `apps/api/src/database/order-lifecycle.ts` | `aggregateParentOrderStatus` (pure) and `syncParentOrderStatus(tx, orderId, { codPaid })` |
| Shipment transitions | `apps/api/src/modules/delivery/shipment-lifecycle.ts` | `canTransitionShipment`, `shipmentTransition`, `sellerManualMaySetStatus` |
| Partial cancel / return money | `apps/api/src/modules/customers/order-money.ts` | `computePartialCancelTotals`, `computeItemCancelLine`, `reduceSellerOrderMoney`, `computeReturnLineRefund` |
| Seller order actions | `apps/api/src/modules/sellers/seller-orders.service.ts` | accept, reject, cancel, pack, shipment status |
| Delivery / courier / rider | `apps/api/src/modules/delivery/delivery.service.ts` | verified delivery effects, Admin override |
| Customer cancel / return | `apps/api/src/modules/customers/customer-commerce.service.ts` | partial seller-order cancel, item-wise return |
| Schema | `apps/api/prisma/schema.prisma`, migrations `20261228000000_order_lifecycle_returns`, `20261229000000_item_quantity_cancel`, `20261230000000_multiple_return_requests` | `OrderStatus`, `SellerOrder.deliveryVerifiedAt`, `ReturnRequest`, `ReturnItem`, `OrderItem.cancelledQuantity` |

## Parent order aggregation

The parent order never takes its status from one seller action. It is recomputed from every seller order in the same transaction.

| Seller order statuses | Parent status |
|---|---|
| Any seller order is `PENDING_ACCEPTANCE` or `AWAITING_ADMIN_CONFIRMATION` | unchanged (returns `null`) |
| All `REJECTED` / `CANCELLED` | `CANCELLED` |
| All `DELIVERED` | `DELIVERED` |
| Only `DELIVERED` or closed, at least one `DELIVERED` | `PARTIALLY_COMPLETED` |
| Every open parcel is `SHIPPED`, none delivered | `SHIPPED` |
| Any `SHIPPED` / `DELIVERED` mixed with open or closed parcels | `PARTIALLY_SHIPPED` |
| Everything else (accepted / processing) | `PROCESSING` |

`OrderStatus` adds `PARTIALLY_SHIPPED` and `PARTIALLY_COMPLETED` in migration `20261228000000_order_lifecycle_returns`.

## Shipment transitions

| From | Allowed next |
|---|---|
| `LABEL_CREATED` | `PICKED_UP` |
| `PICKED_UP` | `IN_TRANSIT` |
| `IN_TRANSIT` | `OUT_FOR_DELIVERY` |
| `OUT_FOR_DELIVERY` | `DELIVERED`, `DELIVERY_FAILED` |
| `DELIVERY_FAILED` | `OUT_FOR_DELIVERY` (reattempt), `RETURNED` |
| `DELIVERED` | terminal |
| `RETURNED` | terminal |

Same-status events are idempotent no-ops. Courier webhooks keep forward progress even when an intermediate step is skipped, but never move a terminal shipment again and never jump `DELIVERY_FAILED` straight to `DELIVERED`. `applyStatusUpdate` records the raw provider status for audit when a move is refused.

## Delivery confirmation and money

- A seller cannot set shipment status `DELIVERED` from the manual screen. The seller may set `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERY_FAILED` and `RETURNED`.
- Verified delivery sources are `COURIER_WEBHOOK`, `COURIER_STATUS_REFRESHED`, `RIDER_CONFIRMED` and `ADMIN_OVERRIDE`. They set `SellerOrder.deliveryVerifiedAt` and `deliveryProofSource` before finance and loyalty effects run.
- Finance ledger (`SellerFinanceService.recordDelivered`) and loyalty credit (`LoyaltyService.creditDelivered`) run only on verified paths. Both are idempotent per seller order.
- COD is marked `PAID` only when every seller order is delivered and cash collection is verified (rider amount matches the amount due). A courier webhook or Admin override confirms delivery, not cash; COD stays unpaid with a `CodSettlement` row until Admin reconciliation.
- Admin override endpoint: `POST /api/v1/admin/delivery/shipments/override` with `{ sellerOrderId, status, reason }`. It needs `PLATFORM_MANAGE`, writes `OrderEvent` and `AdminAuditLog`, and never settles COD. Correcting a `DELIVERED` shipment raises an Admin notification for Finance review; ledger and loyalty are not reversed automatically. Admin UI: Delivery → Finance report → Multi-vendor shipment detail → **Admin status override** (web proxy `/api/admin/delivery/shipments/override`). Refused paths are covered by `apps/api/src/modules/delivery/admin-override-security.spec.ts` (no token, customer session, STAFF without `PLATFORM_MANAGE`).

## Partial cancellation (customer)

`POST /api/v1/customers/me/orders/:id/cancel` accepts an optional body `{ sellerOrderIds?: string[], items?: [{ orderItemId, quantity }] }`. The two fields cannot be combined.

- Without the body, the whole order is cancelled only while every seller order waits for acceptance.
- With `sellerOrderIds` (a strict subset), each selected seller order must be waiting for acceptance. Only those lines restore stock, the parent totals are re-priced from snapshotted line amounts (`computePartialCancelTotals`), and the parent status is re-derived.
- With `items`, each quantity is cancelled from a seller order that still waits for acceptance. `computeItemCancelLine` splits the line: `quantity`, `lineTotalPaisa` and `discountPaisa` keep only the active units, `cancelledQuantity` records the cancelled units. Only the cancelled units restore stock. `reduceSellerOrderMoney` reduces the seller order net subtotal, its platform-funded share pro-rata and, only when every unit under it is cancelled, its delivery fee. A seller order closes when its active quantity reaches zero; when no active seller order remains, the order is cancelled and the coupon/loyalty release runs.
- Paid online orders are refused here; they need the refund workflow.
- Every claim is conditional on the observed status and quantity, so a concurrent acceptance fails the cancel instead of overwriting it.
- A whole-order cancel keeps the original totals snapshot; a partial cancel re-prices the remaining parcels.

Customer order list UI has a per-item cancel control (quantity input when the line has more than one unit) for seller orders still waiting for acceptance, next to the per-store cancel button.

## Item-wise returns

`POST /api/v1/customers/me/orders/seller-orders/:sellerOrderId/returns` accepts `{ reason, details?, items?: [{ orderItemId, quantity }] }`.

- Without `items`, the whole seller order is returned (old payload).
- Each `orderItemId` must belong to the seller order; quantity must be 1 to the ordered quantity. One row per item per request.
- `ReturnItem` stores quantity and `refundAmountPaisa`; `ReturnRequest.estimatedRefundPaisa` stores the sum. Refund is computed on the server as `(lineTotal - lineDiscount) * quantity / orderedQuantity` (`computeReturnLineRefund`, rounded down).
- A seller order can have several return requests over time (migration `20261230000000_multiple_return_requests` drops the old one-to-one unique index).
- Units already claimed by a non-rejected request (`REQUESTED`, `APPROVED`, `ITEM_RECEIVED`, `REFUNDED`) cannot be claimed again. A new request must ask for 1 to the remaining quantity of each line. A `REJECTED` request frees its units.
- An identical open request (same item ids and quantities) is replayed instead of creating a duplicate.
- The customer order detail returns both `returnRequests` (all requests, newest first) and the legacy `returnRequest` field (newest request) so older screens keep working.
- Admin refund confirmation still runs through the existing return review flow. The refund cap sums earlier refunded requests for the same seller order. Gateway refund remains a separate, audited action.

Not implemented: pickup/inspection sub-states on the return request itself (the separate `ReturnShipment` row tracks pickup and receipt), return evidence upload, dispute states, automated gateway refund confirmation.

## Known gaps

See KI-099 in `known_issues.md`: real PostgreSQL regression run, migration apply (including `20261229000000_item_quantity_cancel` and `20261230000000_multiple_return_requests`), courier booking webhook end-to-end tests, automated gateway refund/reconciliation, Admin order workspace refactor.
