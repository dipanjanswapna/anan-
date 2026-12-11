-- Drop the single-column unique index on LoyaltyLedger.sellerOrderId: an
-- ORDER_EARN row and a REFUND_CLAWBACK row for the same seller order
-- must be able to coexist. Replace it with a compound unique so each
-- movement type still appears at most once per seller order.
DROP INDEX IF EXISTS "LoyaltyLedger_sellerOrderId_key";

CREATE UNIQUE INDEX "LoyaltyLedger_sellerOrderId_type_key"
    ON "LoyaltyLedger"("sellerOrderId", "type");
