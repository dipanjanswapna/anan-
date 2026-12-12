-- Cash on delivery is collected at the door. Once every parcel of an order is
-- delivered the buyer has paid, but orders delivered before this rule were left
-- UNPAID while the payment proof already counted the cash. Receipts, refunds
-- and the admin money split then disagreed. This backfill is safe to re-run.
UPDATE "Order"
SET "paymentStatus" = 'PAID'
WHERE "paymentMethod" = 'CASH_ON_DELIVERY'
  AND "status" = 'DELIVERED'
  AND "paymentStatus" = 'UNPAID';
