# ANAN — Order Lifecycle Audit (Phase 1)

## Scope

This audit starts from the current repository source on branch
`freebuff/418b6db79c0a9ee1b4324115`. It covers the order, payment, shipment,
return, refund and seller settlement data model and the documented implementation
state. It is an audit document only; no production code was changed.

## Authoritative source checked

- `apps/api/prisma/schema.prisma`
- `feature_status.md`
- `known_issues.md`
- `docs/ai-agent-project-context/handoff.md`
- Module folders under `apps/api/src/modules`

## Current status enums

- `OrderStatus`: `PENDING_ADMIN_CONFIRMATION`, `PENDING_SELLER_ACCEPTANCE`,
  `PROCESSING`, `SHIPPED`, `DELIVERED`, `CANCELLED`
- `SellerOrderStatus`: `AWAITING_ADMIN_CONFIRMATION`, `PENDING_ACCEPTANCE`,
  `ACCEPTED`, `REJECTED`, `PROCESSING`, `SHIPPED`, `DELIVERED`, `CANCELLED`
- `PaymentStatus`: `UNPAID`, `PARTIALLY_PAID`, `PAID`, `REFUNDED`
- `ShipmentStatus`: `LABEL_CREATED`, `PICKUP_REQUESTED`, `PICKED_UP`,
  `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `DELIVERY_FAILED`, `RETURNED`
- `ReturnRequestStatus`: `REQUESTED`, `APPROVED`, `REJECTED`, `ITEM_RECEIVED`,
  `REFUNDED`
- `CodSettlementStatus`: `NOT_APPLICABLE`, `EXPECTED`, `COLLECTED`,
  `REMITTANCE_PENDING`, `REMITTED`, `RECONCILIATION_REQUIRED`, `SETTLED`,
  `DISPUTED`

## Core models found

- `Order`: parent order, user, idempotency key, status, payment method and
  payment status, money totals, address snapshot, COD confirmation fields,
  seller orders, items, events, payment attempts, notifications.
- `SellerOrder`: one per seller in a parent order, status, pricing and delivery
  snapshots, commission rate, parcel dimensions, rejection reason, items,
  shipment, return request, COD settlement, ledger entries.
- `OrderItem`: links order and seller order to product.
- `OrderEvent`: append-only parent order audit rows.
- `SellerLedgerEntry`: immutable signed seller money movement.
- `PaymentJournalEntry`: immutable proof of order money movement.
- `ReturnRequest`: one per seller order, status and refund fields.
- `CodSettlement`: COD collection and remittance state.
- `CourierShipment`: provider tracking and shipment status.

## Feature inventory (initial)

| Feature | Existing implementation | Missing work |
|---|---|---|
| Parent order | `Order` model with status, totals, address snapshot | Parent status aggregation rules are not yet traced in code |
| Seller order | `SellerOrder` model with independent status | Transition validation and ownership checks need source audit |
| Payment | `PaymentStatus`, payment modules and gateway clients | Verified callback and refund eligibility need service-level audit |
| Shipment | `CourierShipment`, `ShipmentStatus`, courier adapters | Idempotency and reconciliation need service-level audit |
| Return | `ReturnRequest`, `ReturnShipment` | Item-level returns and inspection need service-level audit |
| Refund | `ReturnRequest.refundAmountPaisa`, payment refund service | Duplicate refund protection needs service-level audit |
| Seller settlement | `SellerLedgerEntry`, `SellerPayout`, `CodSettlement` | Reconciliation and negative balance rules need audit |
| Audit trail | `OrderEvent`, ledger and journal entries | Completeness and actor fields need audit |

## Observed strengths

- The schema separates parent `Order` and child `SellerOrder`.
- Money fields use integer paisa/BigInt in the schema.
- COD has a separate `CodSettlement` model with an explicit not-settled rule.
- Returns, shipments and ledger entries are separate models.
- Append-only audit models exist for orders, addresses and ledger entries.

## Observed gaps and risks

- `OrderStatus` and `SellerOrderStatus` do not include explicit return, refund,
  or partial fulfillment states; status aggregation must be checked in code.
- `ReturnRequest` is one per `SellerOrder`, while the mission requires item-level
  returns; quantity handling must be audited.
- `PaymentStatus` has only `REFUNDED`, so partial refund tracking must be
  checked in service code.
- `SellerLedgerEntry` allows signed amounts; negative balance rules are not
  visible from the schema alone.
- State transition rules are not defined in a single documented state machine.
- Service-level ownership, idempotency and concurrency checks still need audit.

## Not verified

- Service implementations and controllers were not fully traced.
- Existing tests for order transitions were not run in this slice.
- Database migrations were not replayed in this slice.
- No code or schema change was made.

## Next best task

Trace `apps/api/src/modules/customers/customer-commerce.service.ts` and
`apps/api/src/modules/sellers/seller-orders.service.ts`, then record allowed and
forbidden transitions in `docs/order-lifecycle-state-machines.md`.
