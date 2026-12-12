-- Meta Ads guardrails: per-campaign spend cap with last reported spend and
-- cap-pause time, plus a once-per-expiry flag for token expiry alerts.

ALTER TABLE "MetaAdCampaign" ADD COLUMN "spendCapPaisa" BIGINT;
ALTER TABLE "MetaAdCampaign" ADD COLUMN "lastSpendPaisa" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "MetaAdCampaign" ADD COLUMN "capPausedAt" TIMESTAMP(3);

ALTER TABLE "MetaAdAccount" ADD COLUMN "tokenExpiryAlertedAt" TIMESTAMP(3);
