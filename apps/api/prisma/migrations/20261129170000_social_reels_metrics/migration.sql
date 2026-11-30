-- Reels/feed engagement metrics. Views are counted per play (not per viewer),
-- so a plain counter column is sufficient and avoids storing viewer identity.
ALTER TABLE "SocialPost" ADD COLUMN "viewCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SocialPost" ADD COLUMN "shareCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "SocialPost" ADD CONSTRAINT "SocialPost_viewCount_nonnegative_check" CHECK ("viewCount" >= 0);
ALTER TABLE "SocialPost" ADD CONSTRAINT "SocialPost_shareCount_nonnegative_check" CHECK ("shareCount" >= 0);

-- Supports trending/explore ordering of published posts by views.
CREATE INDEX "SocialPost_status_viewCount_createdAt_idx" ON "SocialPost"("status", "viewCount", "createdAt");
