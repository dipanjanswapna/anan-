-- Add createdByUserId to Product for self-approval prevention.
ALTER TABLE "Product" ADD COLUMN "createdByUserId" TEXT;

-- FK from Product.createdByUserId -> User.id
ALTER TABLE "Product" ADD CONSTRAINT "Product_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Product_createdByUserId_idx" ON "Product"("createdByUserId");

-- Field-level review feedback table.
CREATE TABLE "ProductReviewItem" (
  "id"         TEXT NOT NULL,
  "productId"  TEXT NOT NULL,
  "section"    TEXT NOT NULL,
  "field"      TEXT NOT NULL,
  "issue"      TEXT NOT NULL,
  "resolvedAt" TIMESTAMP(3),
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ProductReviewItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductReviewItem_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ProductReviewItem_productId_createdAt_idx" ON "ProductReviewItem"("productId", "createdAt");