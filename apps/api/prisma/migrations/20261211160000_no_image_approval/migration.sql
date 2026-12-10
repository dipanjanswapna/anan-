-- Product images are no longer reviewed by Admin. Every existing image becomes
-- visible, and new uploads are visible at once.
UPDATE "ProductImage" SET status = 'APPROVED', "rejectionReason" = NULL, "isPrimary" = "isPrimary";
ALTER TABLE "ProductImage" ALTER COLUMN "status" SET DEFAULT 'APPROVED';

-- Keep one default image per product: the oldest approved image wins.
UPDATE "ProductImage" SET "isPrimary" = false WHERE "isPrimary" = true AND id NOT IN (
  SELECT id FROM (
    SELECT DISTINCT ON ("productId") id FROM "ProductImage" ORDER BY "productId", "sortOrder", "createdAt"
  ) AS keep
);
UPDATE "ProductImage" SET "isPrimary" = true WHERE id IN (
  SELECT id FROM (
    SELECT DISTINCT ON ("productId") id FROM "ProductImage" ORDER BY "productId", "sortOrder", "createdAt"
  ) AS keep
);
