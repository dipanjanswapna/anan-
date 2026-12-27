# ANAN — Order Lifecycle Status

## Current status

- Phase 1 audit: started. See `docs/order-lifecycle-audit.md`.
- State machines: initial draft. See `docs/order-lifecycle-state-machines.md`.
- Test matrix: initial draft. See `docs/order-lifecycle-test-matrix.md`.

## Completed in this slice

- Added `aggregateParentOrderStatus` in
  `apps/api/src/modules/delivery/parent-order-status.ts`.
- Used it in `DeliveryService.syncOrderStatus` and `applyStatusUpdate`,
  and in `SellerOrdersService` acceptance, rejection and seller cancellation.
- Courier delivery now marks a COD parent order `PAID` when all seller
  orders are delivered.
- Added `parent-order-status.spec.ts` (5 tests, all pass).
- API TypeScript check passes.
- Race tests pass: `order-cancel-payment-race.spec.ts` 9/9 and
  `seller-cancel-restore-race.spec.ts` 2/2.

## Not verified

- Full order lifecycle is not complete.
- Payment, return, refund and settlement audits are still pending.
- Browser E2E for order flows is not verified.
- Database migrations for order lifecycle changes are not applied.

## Next recommended task

Trace payment and return/refund services, then add invalid transition tests.

- Added payment guards: seller cancel, seller reject, customer return and admin refund now require the correct paid/unpaid state; full refund marks the parent order `REFUNDED`.
- Added seller expiry guard so a paid pending order is not auto-cancelled and restocked.
- Centralized parent status aggregation in customer cancel and seller expiry.
- API `tsc --noEmit` 0; `seller-cancel-restore-race.spec.ts` 2/2 pass.

## OL-13 item-level returns update

- Added `ReturnRequestItem` model and migration `20270112000000_item_level_returns`.
- Added pure `validateReturnItems` rules and guard tests (8/8 pass).
- `RequestReturnDto` now accepts optional item lines; `requestReturn` creates them and defaults to full-parcel return.
- Moved `aggregateParentOrderStatus` to `common/`.
- Admin refund cap is now item-aware: `return-refund-rules.ts` computes the cap from returned item lines (returned merchandise + proportional platform discount + delivery fee only on full-parcel returns); legacy no-line returns fall back to the whole-parcel cap. `return-refund-rules.spec.ts` 9/9 pass.
- API `tsc --noEmit` 0; `nest build` 0.
- Not verified: migration replay on real PostgreSQL, service/DB integration tests, browser E2E.
