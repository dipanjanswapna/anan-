-- Meta Ads Center: seller-owned and company-owned ad accounts, campaigns with
-- admin approval, insights snapshots, server conversion events, OAuth state
-- and catalog sync logs. Access tokens live only in the encrypted blob.

CREATE TYPE "MetaAdOwnerType" AS ENUM ('SELLER', 'COMPANY');
CREATE TYPE "MetaConnectionStatus" AS ENUM ('UNTESTED', 'CONNECTED', 'FAILED');
CREATE TYPE "MetaAdApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "MetaAdStatus" AS ENUM ('DRAFT', 'PAUSED', 'ACTIVE', 'ERROR', 'DELETED');
CREATE TYPE "MetaConversionStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

CREATE TABLE "MetaAdAccount" (
    "id" TEXT NOT NULL,
    "ownerType" "MetaAdOwnerType" NOT NULL,
    "sellerId" TEXT,
    "label" TEXT NOT NULL DEFAULT '',
    "adAccountRef" TEXT NOT NULL,
    "pageId" TEXT,
    "pageName" TEXT,
    "instagramAccountId" TEXT,
    "displayName" TEXT,
    "catalogId" TEXT,
    "credentialsEncrypted" TEXT NOT NULL DEFAULT '',
    "encryptedFields" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "connectionStatus" "MetaConnectionStatus" NOT NULL DEFAULT 'UNTESTED',
    "lastTestedAt" TIMESTAMP(3),
    "lastTestError" TEXT,
    "discoveredPages" JSONB,
    "tokenExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaAdAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MetaAdCampaign" (
    "id" TEXT NOT NULL,
    "ownerType" "MetaAdOwnerType" NOT NULL,
    "sellerId" TEXT,
    "accountId" TEXT NOT NULL,
    "adAccountRef" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT NOT NULL,
    "objective" TEXT NOT NULL DEFAULT 'OUTCOME_SALES',
    "dailyBudgetPaisa" BIGINT,
    "lifetimeBudgetPaisa" BIGINT,
    "currency" TEXT NOT NULL DEFAULT 'BDT',
    "headline" TEXT,
    "primaryText" TEXT NOT NULL DEFAULT '',
    "description" TEXT,
    "destinationUrl" TEXT,
    "imageUrl" TEXT,
    "ageMin" INTEGER,
    "metaCampaignId" TEXT,
    "metaAdSetId" TEXT,
    "metaCreativeId" TEXT,
    "metaAdId" TEXT,
    "status" "MetaAdStatus" NOT NULL DEFAULT 'DRAFT',
    "approvalStatus" "MetaAdApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncError" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaAdCampaign_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MetaAdInsightSnapshot" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "impressions" BIGINT NOT NULL DEFAULT 0,
    "clicks" BIGINT NOT NULL DEFAULT 0,
    "spendPaisa" BIGINT NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'BDT',
    "purchases" BIGINT NOT NULL DEFAULT 0,
    "purchaseValuePaisa" BIGINT NOT NULL DEFAULT 0,
    "rawActions" JSONB,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaAdInsightSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MetaConversionEvent" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "orderId" TEXT,
    "sellerOrderId" TEXT,
    "status" "MetaConversionStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" TIMESTAMP(3),
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaConversionEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MetaOAuthState" (
    "id" TEXT NOT NULL,
    "stateHash" TEXT NOT NULL,
    "ownerType" "MetaAdOwnerType" NOT NULL,
    "sellerId" TEXT,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaOAuthState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MetaCatalogSyncLog" (
    "id" TEXT NOT NULL,
    "ownerType" "MetaAdOwnerType" NOT NULL,
    "sellerId" TEXT,
    "catalogId" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "succeeded" INTEGER NOT NULL,
    "failed" INTEGER NOT NULL,
    "errorSummary" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaCatalogSyncLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MetaAdAccount_sellerId_adAccountRef_key" ON "MetaAdAccount"("sellerId", "adAccountRef");
CREATE INDEX "MetaAdAccount_ownerType_isActive_idx" ON "MetaAdAccount"("ownerType", "isActive");
CREATE INDEX "MetaAdAccount_sellerId_isActive_idx" ON "MetaAdAccount"("sellerId", "isActive");
CREATE INDEX "MetaAdAccount_adAccountRef_idx" ON "MetaAdAccount"("adAccountRef");

CREATE INDEX "MetaAdCampaign_ownerType_createdAt_idx" ON "MetaAdCampaign"("ownerType", "createdAt");
CREATE INDEX "MetaAdCampaign_sellerId_createdAt_idx" ON "MetaAdCampaign"("sellerId", "createdAt");
CREATE INDEX "MetaAdCampaign_approvalStatus_createdAt_idx" ON "MetaAdCampaign"("approvalStatus", "createdAt");
CREATE INDEX "MetaAdCampaign_status_createdAt_idx" ON "MetaAdCampaign"("status", "createdAt");
CREATE INDEX "MetaAdCampaign_productId_idx" ON "MetaAdCampaign"("productId");

CREATE UNIQUE INDEX "MetaAdInsightSnapshot_campaignId_periodStart_periodEnd_key" ON "MetaAdInsightSnapshot"("campaignId", "periodStart", "periodEnd");
CREATE INDEX "MetaAdInsightSnapshot_campaignId_syncedAt_idx" ON "MetaAdInsightSnapshot"("campaignId", "syncedAt");

CREATE UNIQUE INDEX "MetaConversionEvent_eventId_key" ON "MetaConversionEvent"("eventId");
CREATE INDEX "MetaConversionEvent_status_nextRetryAt_createdAt_idx" ON "MetaConversionEvent"("status", "nextRetryAt", "createdAt");
CREATE INDEX "MetaConversionEvent_orderId_idx" ON "MetaConversionEvent"("orderId");

CREATE UNIQUE INDEX "MetaOAuthState_stateHash_key" ON "MetaOAuthState"("stateHash");
CREATE INDEX "MetaOAuthState_expiresAt_idx" ON "MetaOAuthState"("expiresAt");

CREATE INDEX "MetaCatalogSyncLog_createdAt_idx" ON "MetaCatalogSyncLog"("createdAt");
CREATE INDEX "MetaCatalogSyncLog_sellerId_createdAt_idx" ON "MetaCatalogSyncLog"("sellerId", "createdAt");

ALTER TABLE "MetaAdAccount" ADD CONSTRAINT "MetaAdAccount_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MetaAdCampaign" ADD CONSTRAINT "MetaAdCampaign_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MetaAdCampaign" ADD CONSTRAINT "MetaAdCampaign_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MetaAdAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MetaAdCampaign" ADD CONSTRAINT "MetaAdCampaign_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MetaAdInsightSnapshot" ADD CONSTRAINT "MetaAdInsightSnapshot_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "MetaAdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MetaCatalogSyncLog" ADD CONSTRAINT "MetaCatalogSyncLog_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
