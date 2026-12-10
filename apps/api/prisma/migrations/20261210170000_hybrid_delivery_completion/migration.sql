-- Hybrid delivery completion: coupon shipping cap, seller-offer approval,
-- rider COD collection, delivery proof and failed-attempt history.
-- Additive only. Safe on a populated database.

ALTER TABLE "DiscountCampaign"
  ADD COLUMN IF NOT EXISTS "maxShippingDiscountPaisa" BIGINT;

ALTER TABLE "DeliveryFreeRule"
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "requiresApproval" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS "DeliveryFreeRule_status_idx" ON "DeliveryFreeRule"("status");

ALTER TABLE "DeliveryAssignment"
  ADD COLUMN IF NOT EXISTS "codCollectedPaisa" BIGINT,
  ADD COLUMN IF NOT EXISTS "codReceivedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deliveryProofNote" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryProofAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "attemptNumber" INTEGER NOT NULL DEFAULT 1;
