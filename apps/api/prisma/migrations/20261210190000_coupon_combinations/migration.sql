-- Coupon combinations, phone restriction and deal-side coupon permission.
-- Both sides must agree before discounts stack; shipping stays best-wins.

ALTER TABLE "DiscountCampaign"
  ADD COLUMN "eligiblePhones" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "combineWithProductDiscounts" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "combineWithOrderDiscounts" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "combineWithShippingDiscounts" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "DeliveryFreeRule"
  ADD COLUMN "allowCouponsOnTop" BOOLEAN NOT NULL DEFAULT true;
