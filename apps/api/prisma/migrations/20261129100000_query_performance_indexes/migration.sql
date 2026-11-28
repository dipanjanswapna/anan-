-- Query-pattern indexes for seller product lists and Social Studio feeds.
CREATE INDEX IF NOT EXISTS "Product_sellerId_updatedAt_id_idx"
  ON "Product" ("sellerId", "updatedAt", "id");

CREATE INDEX IF NOT EXISTS "Product_sellerId_status_updatedAt_id_idx"
  ON "Product" ("sellerId", "status", "updatedAt", "id");

CREATE INDEX IF NOT EXISTS "SocialPost_status_createdAt_id_idx"
  ON "SocialPost" ("status", "createdAt", "id");

CREATE INDEX IF NOT EXISTS "SocialPost_creatorProfileId_status_createdAt_id_idx"
  ON "SocialPost" ("creatorProfileId", "status", "createdAt", "id");
