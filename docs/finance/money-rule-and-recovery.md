# Money rule + error prevention/recovery (owner, 2027-01-03)

## Rule
Admin/ANAN takes **commission only** — no other money relationship.
Seller-borne: delivery shortfall AND excess (excess credited to seller),
free-delivery subsidy (shared/platform funding removed), coupon discount
(incl. admin platform coupons allocated to the order's sellers; terms state
seller-borne), loyalty redemption (100 points = ৳1), COD fee, gateway fee,
return delivery, refunds.

Seller payable = product (net of seller-borne discounts) − commission
− seller-borne delivery − loyalty share − COD/gateway fees
± delivery excess/shortfall − refunds ± adjustments.
Commission base = net merchandise value after seller-borne discounts,
rate snapshotted at checkout. Negative payable = carry-forward debt
(flagged, offsets next earnings), never a silent floor.

## Prevent (where each guard lives)
- Integer paisa bigint everywhere; `finance/money-invariants.ts` asserts types.
- Single server quote: `CustomerCommerceService.pricedCheckout` prices cart,
  coupon, loyalty, per-seller delivery; quote and order share it.
- Immutable snapshot: order/seller-order totals, commission bps, delivery
  gross/subsidy/bearer, `loyaltySellerBornePaisa` frozen at checkout.
- Idempotency: order `(userId, idempotencyKey)` unique + replay; ledger
  `(sellerOrderId, kind, reference)` unique; journal `entryKey` unique;
  payment attempts/webhook dedupe in payments/delivery modules.
- Webhooks: signature/secret verify + replay dedupe + amount/order match
  before applying (delivery `webhook-auth.ts`, payments verification).
- Transactions + locks: serializable checkout, seller balance advisory lock
  (`finance/seller-balance.ts`), conditional loyalty debit, coupon counters.
- Invariants pre-commit: `assertOrderMoneyInvariant` (parts sum = total,
  seller subtotals − loyalty = goods) inside the checkout transaction.
- Rounding: commission half-up paisa; allocations floor + remainder to a
  seller, never Admin.

## Detect
Daily `ReconciliationWorker` + Admin → Reconciliation queue
(`GET /admin/settlements/reconciliation`): orders vs payments (over/under
charge), courier COD remitted vs expected, points balance vs ledger,
coupon drift rules in `finance/reconciliation.ts`. Mismatches alert Admin
(notification, deduped per day).

## Recover
Never edit history: reversal/adjustment ledger entries with reason +
type-to-confirm (`ADJUST`) + audit (`POST /admin/settlements/adjustment`).
Overcharge → refund customer; undercharge → seller adjustment (Admin never
absorbs, customer never silently re-charged); duplicate payment → refund
duplicate; payment taken but order failed → refund or order recovery +
notify; COD mismatch → hold that order's seller payout; dispute freezes
payable/points (delivery confirmation, PR-B). Bangla status/timeline shown
to customer and seller.
