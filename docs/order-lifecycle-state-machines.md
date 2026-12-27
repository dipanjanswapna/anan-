# ANAN — Order Lifecycle State Machines (Initial)

## Scope

This document records the state transitions currently visible in the repository.
It is an audit artifact, not a completed implementation. Transitions that are not
yet verified in code are marked as not verified.

## Parent Order (`OrderStatus`)

Observed transitions:
- Checkout creates `PENDING_SELLER_ACCEPTANCE`.
- When all seller orders are no longer `PENDING_ACCEPTANCE`, parent becomes
  `PROCESSING` unless all are `REJECTED` or `CANCELLED`, then `CANCELLED`.
- Seller cancellation of one seller order can move the parent to `PROCESSING`
  or `CANCELLED`.
- Admin cancellation paths are not fully traced in this slice.

## Seller Order (`SellerOrderStatus`)

Observed transitions:
- Checkout creates `PENDING_ACCEPTANCE`.
- Seller accept: `PENDING_ACCEPTANCE` -> `ACCEPTED`.
- Seller reject: `PENDING_ACCEPTANCE` -> `REJECTED`, stock restored.
- Acceptance timeout: `PENDING_ACCEPTANCE` -> `CANCELLED`, stock restored.
- Seller cancel: `PENDING_ACCEPTANCE`, `ACCEPTED`, or `PROCESSING` -> `CANCELLED`,
  stock restored.
- Shipment details can be added when status is `ACCEPTED`, `PROCESSING`, or
  `SHIPPED`.

## Payment (`PaymentStatus`)

Observed values: `UNPAID`, `PARTIALLY_PAID`, `PAID`, `REFUNDED`.
Payment verification and refund rules are not yet traced in this slice.

## Shipment (`ShipmentStatus`)

Observed values: `LABEL_CREATED`, `PICKUP_REQUESTED`, `PICKED_UP`,
`IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `DELIVERY_FAILED`, `RETURNED`.
Shipment transition service rules are not yet traced in this slice.

## Return (`ReturnRequestStatus`)

Observed values: `REQUESTED`, `APPROVED`, `REJECTED`, `ITEM_RECEIVED`,
`REFUNDED`.

## Seller settlement (`CodSettlementStatus`)

Observed values: `NOT_APPLICABLE`, `EXPECTED`, `COLLECTED`,
`REMITTANCE_PENDING`, `REMITTED`, `RECONCILIATION_REQUIRED`, `SETTLED`,
`DISPUTED`.

## Known gaps

- No single transition service is visible for all domains.
- Partial cancellation, partial return and partial refund rules need tracing.
- Parent status aggregation for partial delivery and partial return is not
  verified.
- IDOR and tenant isolation checks are not yet recorded.
- Tests for invalid transitions are not yet listed.

## Next task

Trace payment, return, refund and settlement services, then add invalid
transition tests.
