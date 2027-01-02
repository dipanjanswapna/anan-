-- Owner money rule (2027-01-03): loyalty redemption is seller-borne.
-- Snapshot each seller's share at checkout so delivery can debit it once.
ALTER TABLE "SellerOrder" ADD COLUMN IF NOT EXISTS "loyaltySellerBornePaisa" BIGINT NOT NULL DEFAULT 0;
