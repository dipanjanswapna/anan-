-- Query-pattern indexes for seller product lists and Social Studio feeds.
-- CONCURRENTLY avoids holding a write-blocking table lock during production rollout.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_sellerId_updatedAt_id_idx"
  ON "Product" ("sellerId", "updatedAt", "id");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_sellerId_status_updatedAt_id_idx"
  ON "Product" ("sellerId", "status", "updatedAt", "id");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "SocialPost_status_createdAt_id_idx"
  ON "SocialPost" ("status", "createdAt", "id");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "SocialPost_creatorProfileId_status_createdAt_id_idx"
  ON "SocialPost" ("creatorProfileId", "status", "createdAt", "id");
