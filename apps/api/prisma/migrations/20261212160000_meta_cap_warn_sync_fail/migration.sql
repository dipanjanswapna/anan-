-- Add cap warning marker and consecutive sync failure counter to MetaAdCampaign.
ALTER TABLE "MetaAdCampaign" ADD COLUMN "capWarnedAt" TIMESTAMP(3);
ALTER TABLE "MetaAdCampaign" ADD COLUMN "syncFailCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MetaAdCampaign" ADD COLUMN "lastPurchaseValuePaisa" BIGINT NOT NULL DEFAULT 0;
