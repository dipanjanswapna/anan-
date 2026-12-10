-- Coupon system upgrade: seller-owned coupons, FIXED_PRICE and BUY_X_GET_Y
-- discount kinds, shipping-discount percent, email/payment restrictions,
-- tags and first-order-only. Existing campaigns keep PERCENT/FIXED behaviour.

ALTER TYPE "DiscountValueType" ADD VALUE IF NOT EXISTS 'FIXED_PRICE';
ALTER TYPE "DiscountValueType" ADD VALUE IF NOT EXISTS 'BUY_X_GET_Y';

CREATE TYPE "DiscountApplyBasis" AS ENUM ('ACTUAL', 'DISCOUNTED');

ALTER TABLE "DiscountCampaign"
  ADD COLUMN "buyQuantity" INTEGER,
  ADD COLUMN "getQuantity" INTEGER,
  ADD COLUMN "getDiscountPercent" INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN "shippingDiscountPercent" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "applyDiscountTo" "DiscountApplyBasis" NOT NULL DEFAULT 'ACTUAL',
  ADD COLUMN "eligibleEmails" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "paymentMethods" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "firstOrderOnly" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "sellerProfileId" TEXT;

ALTER TABLE "DiscountCampaign"
  ADD CONSTRAINT "DiscountCampaign_sellerProfileId_fkey"
  FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "DiscountCampaign_sellerProfileId_status_idx"
  ON "DiscountCampaign"("sellerProfileId", "status");
