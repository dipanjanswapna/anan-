-- Unlimited per-customer use: null limit means no cap (forms send 0).
ALTER TABLE "DiscountCampaign" ALTER COLUMN "perCustomerLimit" DROP NOT NULL;
UPDATE "DiscountCampaign" SET "perCustomerLimit" = NULL WHERE "perCustomerLimit" = 0;
