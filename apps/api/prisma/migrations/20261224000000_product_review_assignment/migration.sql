-- Reviewer assignment + priority + due date on Product.
ALTER TABLE "Product" ADD COLUMN "assignedReviewerId" TEXT;
ALTER TABLE "Product" ADD COLUMN "assignedAt" TIMESTAMP(3);
ALTER TABLE "Product" ADD COLUMN "reviewPriority" TEXT DEFAULT 'NORMAL';
ALTER TABLE "Product" ADD COLUMN "reviewDueAt" TIMESTAMP(3);

ALTER TABLE "Product" ADD CONSTRAINT "Product_assignedReviewerId_fkey"
  FOREIGN KEY ("assignedReviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Product_assignedReviewerId_idx" ON "Product"("assignedReviewerId");
CREATE INDEX "Product_reviewPriority_reviewDueAt_idx" ON "Product"("reviewPriority", "reviewDueAt");
