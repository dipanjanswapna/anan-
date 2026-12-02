-- CreateEnum
CREATE TYPE "StorePolicyType" AS ENUM ('SHIPPING', 'RETURN_REFUND', 'CANCELLATION', 'WARRANTY', 'DIGITAL_DELIVERY', 'SUBSCRIPTION_RENEWAL', 'SUPPORT', 'PRIVACY');

-- CreateEnum
CREATE TYPE "StoreVerificationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "StoreAnnouncementStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- AlterTable
ALTER TABLE "SellerProfile" ADD COLUMN     "address" TEXT,
ADD COLUMN     "bannerUrl" TEXT,
ADD COLUMN     "businessCategory" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "commissionRateBps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "featured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isPublished" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "logoUrl" TEXT,
ADD COLUMN     "productLayout" TEXT NOT NULL DEFAULT 'GRID',
ADD COLUMN     "sections" JSONB,
ADD COLUMN     "socialLinks" JSONB,
ADD COLUMN     "tagline" TEXT,
ADD COLUMN     "themeColor" TEXT NOT NULL DEFAULT '#7C3AED',
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "StoreFollower" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreFollower_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorePolicy" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "type" "StorePolicyType" NOT NULL,
    "content" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreVerification" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "status" "StoreVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "businessName" TEXT NOT NULL,
    "businessType" TEXT NOT NULL,
    "documentUrl" TEXT,
    "note" TEXT,
    "decisionNote" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedByUserId" TEXT,

    CONSTRAINT "StoreVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreSlugHistory" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "oldSlug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreSlugHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreCollection" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreCollectionItem" (
    "id" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StoreCollectionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreAnnouncement" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "StoreAnnouncementStatus" NOT NULL DEFAULT 'PUBLISHED',
    "publishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreAnnouncement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreReviewReply" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreReviewReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StoreFollower_sellerId_createdAt_idx" ON "StoreFollower"("sellerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StoreFollower_sellerId_userId_key" ON "StoreFollower"("sellerId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "StorePolicy_sellerId_type_key" ON "StorePolicy"("sellerId", "type");

-- CreateIndex
CREATE INDEX "StoreVerification_sellerId_submittedAt_idx" ON "StoreVerification"("sellerId", "submittedAt");

-- CreateIndex
CREATE INDEX "StoreVerification_status_submittedAt_idx" ON "StoreVerification"("status", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "StoreSlugHistory_oldSlug_key" ON "StoreSlugHistory"("oldSlug");

-- CreateIndex
CREATE INDEX "StoreSlugHistory_sellerId_idx" ON "StoreSlugHistory"("sellerId");

-- CreateIndex
CREATE INDEX "StoreCollection_sellerId_sortOrder_idx" ON "StoreCollection"("sellerId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "StoreCollection_sellerId_slug_key" ON "StoreCollection"("sellerId", "slug");

-- CreateIndex
CREATE INDEX "StoreCollectionItem_productId_idx" ON "StoreCollectionItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "StoreCollectionItem_collectionId_productId_key" ON "StoreCollectionItem"("collectionId", "productId");

-- CreateIndex
CREATE INDEX "StoreAnnouncement_sellerId_status_publishedAt_idx" ON "StoreAnnouncement"("sellerId", "status", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "StoreReviewReply_reviewId_key" ON "StoreReviewReply"("reviewId");

-- CreateIndex
CREATE INDEX "StoreReviewReply_sellerId_createdAt_idx" ON "StoreReviewReply"("sellerId", "createdAt");

-- AddForeignKey
ALTER TABLE "StoreFollower" ADD CONSTRAINT "StoreFollower_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreFollower" ADD CONSTRAINT "StoreFollower_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorePolicy" ADD CONSTRAINT "StorePolicy_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreVerification" ADD CONSTRAINT "StoreVerification_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreSlugHistory" ADD CONSTRAINT "StoreSlugHistory_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreCollection" ADD CONSTRAINT "StoreCollection_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreCollectionItem" ADD CONSTRAINT "StoreCollectionItem_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "StoreCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreCollectionItem" ADD CONSTRAINT "StoreCollectionItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreAnnouncement" ADD CONSTRAINT "StoreAnnouncement_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreReviewReply" ADD CONSTRAINT "StoreReviewReply_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreReviewReply" ADD CONSTRAINT "StoreReviewReply_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
