-- Connect approved Creator Studio posts to approved marketplace products.
CREATE TABLE "SocialPostProduct" (
  "id" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SocialPostProduct_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SocialPostProduct_postId_productId_key"
  ON "SocialPostProduct"("postId", "productId");
CREATE INDEX "SocialPostProduct_productId_postId_idx"
  ON "SocialPostProduct"("productId", "postId");
CREATE INDEX "SocialPostProduct_postId_createdAt_idx"
  ON "SocialPostProduct"("postId", "createdAt");

ALTER TABLE "SocialPostProduct"
  ADD CONSTRAINT "SocialPostProduct_postId_fkey"
  FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SocialPostProduct"
  ADD CONSTRAINT "SocialPostProduct_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
