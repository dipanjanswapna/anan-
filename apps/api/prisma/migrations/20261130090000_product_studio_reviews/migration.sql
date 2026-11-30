-- Product Studio: richer listing fields, product type/visibility, review model
-- and an append-only change log. Append-only migration: existing listing data is
-- backfilled and every new column is nullable or has a default.

ALTER TYPE "ProductStatus" ADD VALUE IF NOT EXISTS 'SUSPENDED';

CREATE TYPE "ProductType" AS ENUM ('SIMPLE', 'VARIABLE', 'DIGITAL', 'PHYSICAL', 'BUNDLE', 'GROUPED');
CREATE TYPE "ProductVisibility" AS ENUM ('PUBLIC', 'HIDDEN');
CREATE TYPE "ReviewStatus" AS ENUM ('PUBLISHED', 'HIDDEN');

ALTER TABLE "Product"
  ADD COLUMN "productCode" TEXT,
  ADD COLUMN "brand" TEXT,
  ADD COLUMN "shortDescriptionEn" TEXT,
  ADD COLUMN "shortDescriptionBn" TEXT,
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "searchKeywords" TEXT,
  ADD COLUMN "productType" "ProductType" NOT NULL DEFAULT 'PHYSICAL',
  ADD COLUMN "visibility" "ProductVisibility" NOT NULL DEFAULT 'PUBLIC',
  ADD COLUMN "costPricePaisa" BIGINT,
  ADD COLUMN "lowStockAlert" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "trackInventory" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "warehouse" TEXT,
  ADD COLUMN "weightGrams" INTEGER,
  ADD COLUMN "lengthMm" INTEGER,
  ADD COLUMN "widthMm" INTEGER,
  ADD COLUMN "heightMm" INTEGER,
  ADD COLUMN "shippingClass" TEXT,
  ADD COLUMN "manufacturer" TEXT,
  ADD COLUMN "countryOfOrigin" TEXT,
  ADD COLUMN "warrantyDays" INTEGER,
  ADD COLUMN "returnDays" INTEGER,
  ADD COLUMN "returnEligible" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "videoUrl" TEXT,
  ADD COLUMN "seoTitle" TEXT,
  ADD COLUMN "seoDescription" TEXT,
  ADD COLUMN "attributes" JSONB,
  ADD COLUMN "sizeChart" JSONB,
  ADD COLUMN "reviewedByUserId" TEXT,
  ADD COLUMN "publishedAt" TIMESTAMP(3);

-- Existing rows get a stable 8-digit customer-facing reference.
UPDATE "Product"
SET "productCode" = lpad(((floor(random() * 90000000) + 10000000)::int)::text, 8, '0')
WHERE "productCode" IS NULL;

ALTER TABLE "Product" ALTER COLUMN "productCode" SET NOT NULL;
CREATE UNIQUE INDEX "Product_productCode_key" ON "Product"("productCode");
CREATE INDEX "Product_brand_idx" ON "Product"("brand");

ALTER TABLE "ProductVariant" ADD COLUMN "pricePaisa" BIGINT;

CREATE TABLE "ProductReview" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "orderId" TEXT,
  "sellerOrderId" TEXT,
  "rating" INTEGER NOT NULL,
  "title" TEXT,
  "body" TEXT,
  "status" "ReviewStatus" NOT NULL DEFAULT 'PUBLISHED',
  "verifiedPurchaseAt" TIMESTAMP(3) NOT NULL,
  "adminNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductReview_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductReview_productId_userId_key" ON "ProductReview"("productId", "userId");
CREATE INDEX "ProductReview_productId_status_createdAt_idx" ON "ProductReview"("productId", "status", "createdAt");
CREATE INDEX "ProductReview_status_createdAt_idx" ON "ProductReview"("status", "createdAt");

ALTER TABLE "ProductReview"
  ADD CONSTRAINT "ProductReview_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ProductReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ProductChangeLog" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "actorRole" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "changes" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductChangeLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProductChangeLog_productId_createdAt_idx" ON "ProductChangeLog"("productId", "createdAt");

ALTER TABLE "ProductChangeLog"
  ADD CONSTRAINT "ProductChangeLog_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
