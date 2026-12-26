-- Align column nullability with prisma/schema.prisma.
-- Prisma generates these array columns as nullable (TEXT[] DEFAULT ARRAY[]::TEXT[])
-- even though they have @default([]), because the field is not marked with a
-- non-null modifier in the way Prisma compiles to SQL. The earlier migrations
-- created them as NOT NULL, which drifted from schema.prisma and broke the
-- empty-database migration replay check.
ALTER TABLE "DiscountCampaign" ALTER COLUMN "eligibleEmails" DROP NOT NULL;
ALTER TABLE "DiscountCampaign" ALTER COLUMN "eligiblePhones" DROP NOT NULL;
ALTER TABLE "DiscountCampaign" ALTER COLUMN "paymentMethods" DROP NOT NULL;
ALTER TABLE "DiscountCampaign" ALTER COLUMN "tags" DROP NOT NULL;

ALTER TABLE "Product" ALTER COLUMN "tags" DROP NOT NULL;

ALTER TABLE "SellerPickupAddress" ALTER COLUMN "pickupDays" DROP NOT NULL;
