-- CreateEnum
CREATE TYPE "DiscountChannel" AS ENUM ('PHYSICAL', 'DIGITAL', 'ALL');

-- CreateEnum
CREATE TYPE "DiscountValueType" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "DiscountCampaignStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DiscountEligibilityKind" AS ENUM ('PRODUCT', 'CATEGORY', 'PLAN', 'SELLER', 'PRODUCT_TYPE', 'DIGITAL_TYPE');

-- CreateEnum
CREATE TYPE "DiscountEligibilityMode" AS ENUM ('INCLUDE', 'EXCLUDE');

-- CreateEnum
CREATE TYPE "DiscountRuleType" AS ENUM ('MIN_ORDER', 'QUANTITY', 'BUNDLE');

-- CreateEnum
CREATE TYPE "PromoRedemptionStatus" AS ENUM ('RESERVED', 'REDEEMED', 'RELEASED');

-- CreateEnum
CREATE TYPE "DiscountAuditAction" AS ENUM ('CAMPAIGN_CREATED', 'CAMPAIGN_UPDATED', 'CAMPAIGN_STATUS_CHANGED', 'CODES_GENERATED', 'CODE_REVOKED');

-- AlterTable
ALTER TABLE "DigitalOrder" ADD COLUMN     "discountPaisa" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "promoCode" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "discountPaisa" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "promoCode" TEXT;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "discountPaisa" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "DiscountCampaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "channel" "DiscountChannel" NOT NULL DEFAULT 'ALL',
    "kind" "DiscountValueType" NOT NULL,
    "value" INTEGER NOT NULL,
    "maxDiscountPaisa" BIGINT,
    "minOrderPaisa" BIGINT NOT NULL DEFAULT 0,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "stackable" BOOLEAN NOT NULL DEFAULT false,
    "autoApply" BOOLEAN NOT NULL DEFAULT false,
    "walletVisible" BOOLEAN NOT NULL DEFAULT false,
    "newCustomersOnly" BOOLEAN NOT NULL DEFAULT false,
    "loyaltyTiers" "LoyaltyTier"[] DEFAULT ARRAY[]::"LoyaltyTier"[],
    "status" "DiscountCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "totalUsageLimit" INTEGER,
    "perCustomerLimit" INTEGER NOT NULL DEFAULT 1,
    "discountBudgetPaisa" BIGINT,
    "restoreOnRefund" BOOLEAN NOT NULL DEFAULT true,
    "terms" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscountCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscountRule" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "type" "DiscountRuleType" NOT NULL,
    "threshold" INTEGER NOT NULL DEFAULT 0,
    "targets" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscountRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscountEligibility" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "kind" "DiscountEligibilityKind" NOT NULL,
    "targetId" TEXT NOT NULL,
    "mode" "DiscountEligibilityMode" NOT NULL DEFAULT 'INCLUDE',

    CONSTRAINT "DiscountEligibility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromoCode" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "totalUsageLimit" INTEGER,
    "perCustomerLimit" INTEGER,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromoCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromoRedemption" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "promoCodeId" TEXT,
    "userId" TEXT NOT NULL,
    "channel" "DiscountChannel" NOT NULL,
    "orderKey" TEXT NOT NULL,
    "orderId" TEXT,
    "digitalOrderId" TEXT,
    "status" "PromoRedemptionStatus" NOT NULL DEFAULT 'RESERVED',
    "discountPaisa" BIGINT NOT NULL,
    "subtotalPaisa" BIGINT NOT NULL,
    "codeSnapshot" TEXT,
    "breakdown" JSONB,
    "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "releaseReason" TEXT,

    CONSTRAINT "PromoRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscountUsageCounter" (
    "id" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "promoCodeId" TEXT,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "discountPaisa" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscountUsageCounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscountAuditLog" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT,
    "promoCodeId" TEXT,
    "actorUserId" TEXT,
    "action" "DiscountAuditAction" NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscountAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderDiscount" (
    "id" TEXT NOT NULL,
    "orderKey" TEXT NOT NULL,
    "orderId" TEXT,
    "digitalOrderId" TEXT,
    "campaignId" TEXT,
    "promoCodeId" TEXT,
    "phase" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "kind" "DiscountValueType" NOT NULL,
    "value" INTEGER NOT NULL,
    "code" TEXT,
    "basePaisa" BIGINT NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "lineKeys" JSONB,
    "breakdown" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderDiscount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CouponCollection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "promoCodeId" TEXT NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CouponCollection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DiscountCampaign_status_channel_idx" ON "DiscountCampaign"("status", "channel");

-- CreateIndex
CREATE INDEX "DiscountCampaign_autoApply_status_idx" ON "DiscountCampaign"("autoApply", "status");

-- CreateIndex
CREATE INDEX "DiscountCampaign_startsAt_endsAt_idx" ON "DiscountCampaign"("startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "DiscountRule_campaignId_type_idx" ON "DiscountRule"("campaignId", "type");

-- CreateIndex
CREATE INDEX "DiscountEligibility_campaignId_mode_idx" ON "DiscountEligibility"("campaignId", "mode");

-- CreateIndex
CREATE UNIQUE INDEX "DiscountEligibility_campaignId_kind_targetId_mode_key" ON "DiscountEligibility"("campaignId", "kind", "targetId", "mode");

-- CreateIndex
CREATE UNIQUE INDEX "PromoCode_code_key" ON "PromoCode"("code");

-- CreateIndex
CREATE INDEX "PromoCode_campaignId_isActive_idx" ON "PromoCode"("campaignId", "isActive");

-- CreateIndex
CREATE INDEX "PromoRedemption_campaignId_status_reservedAt_idx" ON "PromoRedemption"("campaignId", "status", "reservedAt");

-- CreateIndex
CREATE INDEX "PromoRedemption_userId_campaignId_status_idx" ON "PromoRedemption"("userId", "campaignId", "status");

-- CreateIndex
CREATE INDEX "PromoRedemption_promoCodeId_status_idx" ON "PromoRedemption"("promoCodeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PromoRedemption_orderKey_campaignId_key" ON "PromoRedemption"("orderKey", "campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "DiscountUsageCounter_scopeKey_key" ON "DiscountUsageCounter"("scopeKey");

-- CreateIndex
CREATE INDEX "DiscountUsageCounter_campaignId_idx" ON "DiscountUsageCounter"("campaignId");

-- CreateIndex
CREATE INDEX "DiscountUsageCounter_promoCodeId_idx" ON "DiscountUsageCounter"("promoCodeId");

-- CreateIndex
CREATE INDEX "DiscountAuditLog_campaignId_createdAt_idx" ON "DiscountAuditLog"("campaignId", "createdAt");

-- CreateIndex
CREATE INDEX "DiscountAuditLog_action_createdAt_idx" ON "DiscountAuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "OrderDiscount_campaignId_createdAt_idx" ON "OrderDiscount"("campaignId", "createdAt");

-- CreateIndex
CREATE INDEX "OrderDiscount_orderKey_idx" ON "OrderDiscount"("orderKey");

-- CreateIndex
CREATE UNIQUE INDEX "OrderDiscount_orderKey_sequence_key" ON "OrderDiscount"("orderKey", "sequence");

-- CreateIndex
CREATE INDEX "CouponCollection_userId_collectedAt_idx" ON "CouponCollection"("userId", "collectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CouponCollection_userId_promoCodeId_key" ON "CouponCollection"("userId", "promoCodeId");

-- AddForeignKey
ALTER TABLE "DiscountRule" ADD CONSTRAINT "DiscountRule_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "DiscountCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountEligibility" ADD CONSTRAINT "DiscountEligibility_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "DiscountCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoCode" ADD CONSTRAINT "PromoCode_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "DiscountCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoRedemption" ADD CONSTRAINT "PromoRedemption_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "DiscountCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoRedemption" ADD CONSTRAINT "PromoRedemption_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoRedemption" ADD CONSTRAINT "PromoRedemption_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountUsageCounter" ADD CONSTRAINT "DiscountUsageCounter_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "DiscountCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountUsageCounter" ADD CONSTRAINT "DiscountUsageCounter_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountAuditLog" ADD CONSTRAINT "DiscountAuditLog_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "DiscountCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountAuditLog" ADD CONSTRAINT "DiscountAuditLog_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderDiscount" ADD CONSTRAINT "OrderDiscount_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "DiscountCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderDiscount" ADD CONSTRAINT "OrderDiscount_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponCollection" ADD CONSTRAINT "CouponCollection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponCollection" ADD CONSTRAINT "CouponCollection_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;
