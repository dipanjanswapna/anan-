-- Loyalty redemption spend + refund clawback.
-- Additive only: new ledger types, and the points spent on an order so a
-- cancellation can return them exactly once.
ALTER TYPE "LoyaltyLedgerType" ADD VALUE IF NOT EXISTS 'ORDER_REDEEM';
ALTER TYPE "LoyaltyLedgerType" ADD VALUE IF NOT EXISTS 'ORDER_REDEEM_REFUND';
ALTER TYPE "LoyaltyLedgerType" ADD VALUE IF NOT EXISTS 'REFUND_CLAWBACK';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "loyaltyPointsSpent" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "loyaltyDiscountPaisa" BIGINT NOT NULL DEFAULT 0;
