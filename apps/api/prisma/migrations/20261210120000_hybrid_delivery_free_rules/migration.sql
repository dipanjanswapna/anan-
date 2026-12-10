-- Hybrid delivery: free-delivery rules, subsidies, weight fee, snapshot fields.
-- Created manually because the local dev user cannot create a shadow database;
-- applied to the dev database with `prisma db push` (schema already matches).

CREATE TYPE "DeliveryMode" AS ENUM ('ANAN_OWN', 'EXTERNAL_COURIER');
CREATE TYPE "DeliverySubsidyFunding" AS ENUM ('PLATFORM', 'SELLER', 'SHARED');

ALTER TABLE "DeliveryRate" ADD COLUMN "weightFeePerStepPaisa" BIGINT NOT NULL DEFAULT 0;

ALTER TABLE "SellerOrder" ADD COLUMN "deliveryMode" "DeliveryMode" NOT NULL DEFAULT 'EXTERNAL_COURIER';
ALTER TABLE "SellerOrder" ADD COLUMN "deliveryBaseFeePaisa" BIGINT;
ALTER TABLE "SellerOrder" ADD COLUMN "deliverySubsidyPaisa" BIGINT;
ALTER TABLE "SellerOrder" ADD COLUMN "billableWeightGrams" INTEGER;

CREATE TABLE "DeliveryFreeRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'MIN_ORDER',
    "scope" TEXT NOT NULL DEFAULT 'WHOLE_SHIPMENT',
    "funding" "DeliverySubsidyFunding" NOT NULL DEFAULT 'PLATFORM',
    "sellerSharePercent" INTEGER,
    "thresholdPaisa" BIGINT,
    "minQuantity" INTEGER NOT NULL DEFAULT 1,
    "minOrderPaisa" BIGINT,
    "maxSubsidyPaisa" BIGINT,
    "divisions" TEXT[],
    "sellerId" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryFreeRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DeliveryFreeRuleTarget" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'INCLUDE',

    CONSTRAINT "DeliveryFreeRuleTarget_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DeliverySubsidy" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "sellerOrderId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "ruleId" TEXT,
    "campaignId" TEXT,
    "weightSharePaisa" BIGINT NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "funding" "DeliverySubsidyFunding" NOT NULL,
    "sellerSharePaisa" BIGINT NOT NULL DEFAULT 0,
    "platformSharePaisa" BIGINT NOT NULL DEFAULT 0,
    "baseFeePaisa" BIGINT NOT NULL,
    "finalFeePaisa" BIGINT NOT NULL,
    "billableWeightGrams" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliverySubsidy_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeliveryFreeRule_kind_isActive_startsAt_endsAt_idx" ON "DeliveryFreeRule"("kind", "isActive", "startsAt", "endsAt");
CREATE INDEX "DeliveryFreeRule_sellerId_isActive_idx" ON "DeliveryFreeRule"("sellerId", "isActive");
CREATE UNIQUE INDEX "DeliveryFreeRuleTarget_ruleId_kind_targetId_mode_key" ON "DeliveryFreeRuleTarget"("ruleId", "kind", "targetId", "mode");
CREATE INDEX "DeliveryFreeRuleTarget_ruleId_idx" ON "DeliveryFreeRuleTarget"("ruleId");
CREATE INDEX "DeliverySubsidy_orderId_idx" ON "DeliverySubsidy"("orderId");
CREATE INDEX "DeliverySubsidy_sellerOrderId_idx" ON "DeliverySubsidy"("sellerOrderId");
CREATE INDEX "DeliverySubsidy_sellerId_createdAt_idx" ON "DeliverySubsidy"("sellerId", "createdAt");
CREATE INDEX "DeliverySubsidy_source_createdAt_idx" ON "DeliverySubsidy"("source", "createdAt");

ALTER TABLE "DeliveryFreeRule" ADD CONSTRAINT "DeliveryFreeRule_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryFreeRuleTarget" ADD CONSTRAINT "DeliveryFreeRuleTarget_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "DeliveryFreeRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliverySubsidy" ADD CONSTRAINT "DeliverySubsidy_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "DeliveryFreeRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DeliverySubsidy" ADD CONSTRAINT "DeliverySubsidy_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
