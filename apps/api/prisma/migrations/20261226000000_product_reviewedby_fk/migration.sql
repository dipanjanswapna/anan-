-- Add the missing foreign key on Product.reviewedByUserId.
-- The column was introduced by 20261130090000_product_studio_reviews without
-- its User relation, so the migrated database drifted from schema.prisma.
ALTER TABLE "Product" ADD CONSTRAINT "Product_reviewedByUserId_fkey"
  FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
