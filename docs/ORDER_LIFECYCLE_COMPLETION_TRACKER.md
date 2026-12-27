# ANAN — Order Lifecycle Completion Tracker

## Calculation method

Progress counts only tasks with status `VERIFIED`.
`Completion = VERIFIED tasks / tracked tasks`.

Current tracked tasks: 18
Current verified tasks: 14
Current completion: 78%

## Task tracker

| Task ID | Requirement | Priority | Status | Files/modules | Acceptance criteria | Tests required | Actual test evidence | Remaining defects | Blockers |
|---|---|---:|---|---|---|---|---|---|---|
| OL-01 | Parent/seller status aggregation | 3 | VERIFIED | `delivery/parent-order-status.ts`, delivery and seller services | Parent status follows delivered, shipped, cancelled, processing and pending rules | Unit test | `parent-order-status.spec.ts` 5/5 pass | None in helper | None |
| OL-02 | Claim online payment as paid | 2 | VERIFIED | `database/order-payment.ts`, payments services | Cancelled order cannot become PAID; duplicate callback is a no-op | Unit test | `order-cancel-payment-race.spec.ts` 9/9 pass | Real DB concurrency not replayed | None |
| OL-03 | Seller cancel stock-restore race | 4 | VERIFIED | `sellers/seller-orders.service.ts` | Lost cancel claim throws and does not restore stock | Unit test | `seller-cancel-restore-race.spec.ts` 2/2 pass | None in service | None |
| OL-04 | Customer cancel payment race | 4 | VERIFIED | `customers/customer-commerce.service.ts` | Paid order cannot be cancelled by customer | Unit test | `order-cancel-payment-race.spec.ts` 9/9 pass | None in service | None |
| OL-05 | Courier webhook replay/idempotency | 5 | VERIFIED | `delivery/delivery.service.ts` | Late and repeated delivery events do not duplicate side effects | Unit test | `courier-webhook-replay.spec.ts` 4/4 pass | None in tested path | None |
| OL-06 | COD parent payment status on delivery | 2 | VERIFIED | `delivery/delivery.service.ts`, `delivery/cod-parent-payment-rules.ts` | COD parent becomes PAID only when all seller orders are delivered | Unit test | `cod-parent-payment-rules.spec.ts` 3/3 pass | None | None |
| OL-07 | Seller cancel paid-order guard | 2 | VERIFIED | `sellers/seller-orders.service.ts` | Paid seller order cannot be cancelled without refund workflow | Service test | `seller-paid-cancel-guard.spec.ts` 3/3 pass | None | None |
| OL-08 | Seller reject paid-order guard | 2 | VERIFIED | `sellers/seller-orders.service.ts` | Paid seller order cannot be rejected without refund workflow | Service test | `seller-paid-cancel-guard.spec.ts` 3/3 pass | None | None |
| OL-09 | Customer return payment guard | 6 | VERIFIED | `customers/customer-commerce.service.ts` | Return can only be requested for a paid delivered order | Service test | `customer-return-paid-guard.spec.ts` 2/2 pass | None | None |
| OL-10 | Admin refund payment guard | 7 | VERIFIED | `sellers/admin-notifications.service.ts` | Refund requires a captured payment | Service test | `admin-return-payment-guard.spec.ts` 2/2 pass; API `tsc --noEmit` 0 | None | None |
| OL-11 | Full refund payment status | 7 | VERIFIED | `sellers/admin-notifications.service.ts`, `common/refund-status-rules.ts` | Fully refunded order payment status becomes REFUNDED; partial refunds leave it PAID | Service test | `refund-status-rules.spec.ts` 4/4 pass; API `tsc --noEmit` 0; `nest build` 0 | Partial refunds intentionally leave paymentStatus PAID (no PARTIALLY_REFUNDED status by design) | None |
| OL-12 | Expiry worker paid-order guard | 3 | VERIFIED | `sellers/seller-order-expiry.worker.ts`, `sellers/seller-order-expiry-rules.ts` | Paid pending order is not auto-cancelled and restocked | Unit test | `seller-order-expiry-rules.spec.ts` 3/3 pass | None | None |
| OL-13 | Item-level returns | 6 | VERIFIED | `customers/return-request-rules.ts`, `sellers/return-refund-rules.ts`, customer-commerce.service.ts, admin-notifications.service.ts, schema ReturnRequestItem | Return can target selected items and quantities with validation; refund cap follows returned items | Unit + service test | `return-request-rules.spec.ts` 8/8; `return-refund-rules.spec.ts` 9/9; `customer-return-items.spec.ts` 2/2; API `tsc --noEmit` 0; `nest build` 0 | None in code | Migration replay on real PostgreSQL still pending (environment) |
| OL-14 | Partial quantity cancellation | 4 | VERIFIED | Customer and seller services, `common/cancellation-rules.ts`, schema OrderItem.cancelledQuantity, delivery shipping consumers | Selected quantities can be cancelled and stock restored; shipping payloads now use the remaining quantity | Integration tests | `cancellation-rules.spec.ts` 8/8; `customer-partial-cancel.spec.ts` 2/2; `seller-partial-cancel.spec.ts` 2/2; delivery Jest 29 suites / 208 tests pass; API `tsc --noEmit` 0 | Service wiring + cancelledQuantity updates + stock restore done; shipping payloads (courier booking description/quantity and Sundarban weight/description) now subtract cancelledQuantity; commission and payouts are money-based and unaffected | Migration replay pending (environment) |
| OL-15 | Partial refund reconciliation | 7 | IMPLEMENTED_UNVERIFIED | Finance and admin services, `common/partial-refund-reconciliation.ts` | Partial refunds reconcile with ledger, journal and payment status; no PARTIALLY_REFUNDED status by design | Unit + service tests | `partial-refund-reconciliation.spec.ts` 12/12; admin review now verifies the ledger posted the exact refund amount; API `tsc --noEmit` 0; `nest build` 0 | Real database integration and multi-refund proof still pending | Unit/service level only |
| OL-16 | COD reconciliation | 5 | IMPLEMENTED_UNVERIFIED | Delivery and finance services | COD collection, remittance and settlement reconcile | Integration tests | Delivery + finance suites 31/31 pass (215 tests) on 2026-12-27 | Real PostgreSQL not verified | None |
| OL-17 | Seller ledger immutability | 8 | IMPLEMENTED_UNVERIFIED | `finance/seller-finance.service.ts` | Refund and settlement entries are posted once | Financial tests | Finance suite pass on 2026-12-27 (included in 31/31) | Real DB concurrency not verified | None |
| OL-18 | Browser E2E order lifecycle | 9 | NOT_STARTED | Web and API | Customer, seller and admin flows pass in browser | Playwright E2E | None | No signed-in browser run | Browser session needed |

## Next recommended task

OL-16/OL-17: verify COD reconciliation and seller ledger immutability against a real PostgreSQL database; then OL-18 browser E2E when a signed-in session is available.
EOF
echo created