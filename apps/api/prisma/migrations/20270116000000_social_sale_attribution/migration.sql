-- KI-042: social sale attribution. Append-only; two new tables, no changes
-- to existing tables. Tokens store only a SHA-256 hash and are single-use
-- (consumedOrderId). Attribution rows snapshot paisa amounts; commission
-- columns default to disabled/0 and status RECORDED_NOT_PAYABLE — no money
-- moves for creators until the owner decides rate and payout route.

-- CreateTable
CREATE TABLE "SocialAttributionToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "creatorProfileId" TEXT NOT NULL,
    "clickedByUserId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "consumedOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialAttributionToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialSaleAttribution" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "creatorProfileId" TEXT NOT NULL,
    "creatorUserId" TEXT NOT NULL,
    "buyerUserId" TEXT NOT NULL,
    "orderSubtotalPaisa" BIGINT NOT NULL,
    "attributedAmountPaisa" BIGINT NOT NULL,
    "commissionEnabled" BOOLEAN NOT NULL DEFAULT false,
    "commissionRateBps" INTEGER NOT NULL DEFAULT 0,
    "commissionPaisa" BIGINT NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'RECORDED_NOT_PAYABLE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialSaleAttribution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SocialAttributionToken_tokenHash_key" ON "SocialAttributionToken"("tokenHash");

-- CreateIndex
CREATE INDEX "SocialAttributionToken_postId_createdAt_idx" ON "SocialAttributionToken"("postId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialAttributionToken_creatorProfileId_createdAt_idx" ON "SocialAttributionToken"("creatorProfileId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialAttributionToken_expiresAt_idx" ON "SocialAttributionToken"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialSaleAttribution_orderId_key" ON "SocialSaleAttribution"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "SocialSaleAttribution_tokenId_key" ON "SocialSaleAttribution"("tokenId");

-- CreateIndex
CREATE INDEX "SocialSaleAttribution_creatorProfileId_createdAt_idx" ON "SocialSaleAttribution"("creatorProfileId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialSaleAttribution_postId_createdAt_idx" ON "SocialSaleAttribution"("postId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialSaleAttribution_productId_createdAt_idx" ON "SocialSaleAttribution"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialSaleAttribution_status_createdAt_idx" ON "SocialSaleAttribution"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "SocialAttributionToken" ADD CONSTRAINT "SocialAttributionToken_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialAttributionToken" ADD CONSTRAINT "SocialAttributionToken_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialAttributionToken" ADD CONSTRAINT "SocialAttributionToken_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialSaleAttribution" ADD CONSTRAINT "SocialSaleAttribution_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialSaleAttribution" ADD CONSTRAINT "SocialSaleAttribution_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "SocialAttributionToken"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialSaleAttribution" ADD CONSTRAINT "SocialSaleAttribution_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialSaleAttribution" ADD CONSTRAINT "SocialSaleAttribution_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialSaleAttribution" ADD CONSTRAINT "SocialSaleAttribution_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
