-- CreateEnum
CREATE TYPE "SocialContentType" AS ENUM ('IMAGE', 'VIDEO', 'REVIEW', 'TUTORIAL', 'UNBOXING', 'RECOMMENDATION', 'ANNOUNCEMENT');

-- CreateEnum
CREATE TYPE "SocialAudience" AS ENUM ('PUBLIC', 'FOLLOWERS', 'PRIVATE', 'UNLISTED');

-- CreateEnum
CREATE TYPE "SocialMediaStatus" AS ENUM ('READY', 'PROCESSING', 'FAILED');

-- CreateEnum
CREATE TYPE "SocialStoryStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REMOVED');

-- CreateEnum
CREATE TYPE "SocialUserReportStatus" AS ENUM ('OPEN', 'DISMISSED', 'ACTION_TAKEN');

-- CreateEnum
CREATE TYPE "SocialAppealStatus" AS ENUM ('OPEN', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SocialCollaborationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- AlterTable
ALTER TABLE "CreatorProfile" ADD COLUMN     "coverUrl" TEXT,
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedByUserId" TEXT;

-- AlterTable
ALTER TABLE "SocialPost" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "audience" "SocialAudience" NOT NULL DEFAULT 'PUBLIC',
ADD COLUMN     "clientPostId" TEXT,
ADD COLUMN     "contentType" "SocialContentType" NOT NULL DEFAULT 'IMAGE',
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "language" TEXT NOT NULL DEFAULT 'en',
ADD COLUMN     "location" TEXT,
ADD COLUMN     "productClickCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "publishedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SocialPostComment" ADD COLUMN     "parentId" TEXT;

-- CreateTable
CREATE TABLE "SocialMedia" (
    "id" TEXT NOT NULL,
    "postId" TEXT,
    "storyId" TEXT,
    "mediaType" "SocialMediaType" NOT NULL,
    "mediaUrl" TEXT NOT NULL,
    "storageKey" TEXT,
    "thumbnailUrl" TEXT,
    "altText" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "status" "SocialMediaStatus" NOT NULL DEFAULT 'READY',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialPostRevision" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "editorUserId" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialPostRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialHashtag" (
    "id" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "postCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialHashtag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialPostHashtag" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "hashtagId" TEXT NOT NULL,

    CONSTRAINT "SocialPostHashtag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialMention" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "mentionedUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialMention_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialShare" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "userId" TEXT,
    "channel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialCommentLike" (
    "id" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialCommentLike_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialCommentReport" (
    "id" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "reason" "SocialReportReason" NOT NULL,
    "details" TEXT,
    "status" "SocialUserReportStatus" NOT NULL DEFAULT 'OPEN',
    "reviewNotes" TEXT,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialCommentReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialUserReport" (
    "id" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "reportedUserId" TEXT NOT NULL,
    "reason" "SocialReportReason" NOT NULL,
    "details" TEXT,
    "status" "SocialUserReportStatus" NOT NULL DEFAULT 'OPEN',
    "reviewNotes" TEXT,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialUserReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialAppeal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" "SocialAppealStatus" NOT NULL DEFAULT 'OPEN',
    "reviewNotes" TEXT,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialAppeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialModerationAction" (
    "id" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "notes" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialModerationAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialStory" (
    "id" TEXT NOT NULL,
    "creatorProfileId" TEXT NOT NULL,
    "mediaType" "SocialMediaType" NOT NULL,
    "mediaUrl" TEXT NOT NULL,
    "caption" TEXT,
    "status" "SocialStoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialStory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialStoryView" (
    "id" TEXT NOT NULL,
    "storyId" TEXT NOT NULL,
    "viewerUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialStoryView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialCollection" (
    "id" TEXT NOT NULL,
    "creatorProfileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialCollectionItem" (
    "id" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialCollectionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialProductClick" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialProductClick_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialCollaboration" (
    "id" TEXT NOT NULL,
    "creatorProfileId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "brief" TEXT,
    "status" "SocialCollaborationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialCollaboration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialFeedEvent" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "postId" TEXT,
    "type" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialFeedEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SocialMedia_postId_sortOrder_idx" ON "SocialMedia"("postId", "sortOrder");

-- CreateIndex
CREATE INDEX "SocialMedia_storyId_sortOrder_idx" ON "SocialMedia"("storyId", "sortOrder");

-- CreateIndex
CREATE INDEX "SocialPostRevision_postId_createdAt_idx" ON "SocialPostRevision"("postId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialHashtag_tag_key" ON "SocialHashtag"("tag");

-- CreateIndex
CREATE INDEX "SocialHashtag_postCount_updatedAt_idx" ON "SocialHashtag"("postCount", "updatedAt");

-- CreateIndex
CREATE INDEX "SocialPostHashtag_hashtagId_postId_idx" ON "SocialPostHashtag"("hashtagId", "postId");

-- CreateIndex
CREATE UNIQUE INDEX "SocialPostHashtag_postId_hashtagId_key" ON "SocialPostHashtag"("postId", "hashtagId");

-- CreateIndex
CREATE INDEX "SocialMention_mentionedUserId_createdAt_idx" ON "SocialMention"("mentionedUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialMention_postId_mentionedUserId_key" ON "SocialMention"("postId", "mentionedUserId");

-- CreateIndex
CREATE INDEX "SocialShare_postId_createdAt_idx" ON "SocialShare"("postId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialShare_userId_createdAt_idx" ON "SocialShare"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialCommentLike_commentId_createdAt_idx" ON "SocialCommentLike"("commentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialCommentLike_commentId_userId_key" ON "SocialCommentLike"("commentId", "userId");

-- CreateIndex
CREATE INDEX "SocialCommentReport_status_createdAt_idx" ON "SocialCommentReport"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialCommentReport_commentId_reporterUserId_key" ON "SocialCommentReport"("commentId", "reporterUserId");

-- CreateIndex
CREATE INDEX "SocialUserReport_status_createdAt_idx" ON "SocialUserReport"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SocialUserReport_reportedUserId_createdAt_idx" ON "SocialUserReport"("reportedUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialUserReport_reportedUserId_reporterUserId_key" ON "SocialUserReport"("reportedUserId", "reporterUserId");

-- CreateIndex
CREATE INDEX "SocialAppeal_status_createdAt_idx" ON "SocialAppeal"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SocialAppeal_userId_createdAt_idx" ON "SocialAppeal"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialModerationAction_targetType_targetId_createdAt_idx" ON "SocialModerationAction"("targetType", "targetId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialModerationAction_adminUserId_createdAt_idx" ON "SocialModerationAction"("adminUserId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialStory_creatorProfileId_expiresAt_idx" ON "SocialStory"("creatorProfileId", "expiresAt");

-- CreateIndex
CREATE INDEX "SocialStory_status_expiresAt_idx" ON "SocialStory"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "SocialStoryView_storyId_createdAt_idx" ON "SocialStoryView"("storyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialStoryView_storyId_viewerUserId_key" ON "SocialStoryView"("storyId", "viewerUserId");

-- CreateIndex
CREATE INDEX "SocialCollection_creatorProfileId_createdAt_idx" ON "SocialCollection"("creatorProfileId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialCollection_creatorProfileId_name_key" ON "SocialCollection"("creatorProfileId", "name");

-- CreateIndex
CREATE INDEX "SocialCollectionItem_collectionId_sortOrder_idx" ON "SocialCollectionItem"("collectionId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "SocialCollectionItem_collectionId_postId_key" ON "SocialCollectionItem"("collectionId", "postId");

-- CreateIndex
CREATE INDEX "SocialProductClick_postId_createdAt_idx" ON "SocialProductClick"("postId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialProductClick_productId_createdAt_idx" ON "SocialProductClick"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialCollaboration_creatorProfileId_status_createdAt_idx" ON "SocialCollaboration"("creatorProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SocialCollaboration_sellerId_status_createdAt_idx" ON "SocialCollaboration"("sellerId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SocialFeedEvent_type_createdAt_idx" ON "SocialFeedEvent"("type", "createdAt");

-- CreateIndex
CREATE INDEX "SocialFeedEvent_actorUserId_createdAt_idx" ON "SocialFeedEvent"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "CreatorProfile_verifiedAt_idx" ON "CreatorProfile"("verifiedAt");

-- CreateIndex
CREATE INDEX "SocialPost_status_audience_deletedAt_archivedAt_createdAt_idx" ON "SocialPost"("status", "audience", "deletedAt", "archivedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialPost_creatorProfileId_clientPostId_key" ON "SocialPost"("creatorProfileId", "clientPostId");

-- CreateIndex
CREATE INDEX "SocialPostComment_parentId_createdAt_idx" ON "SocialPostComment"("parentId", "createdAt");

-- AddForeignKey
ALTER TABLE "SocialPostComment" ADD CONSTRAINT "SocialPostComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "SocialPostComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialMedia" ADD CONSTRAINT "SocialMedia_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialMedia" ADD CONSTRAINT "SocialMedia_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "SocialStory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialPostRevision" ADD CONSTRAINT "SocialPostRevision_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialPostHashtag" ADD CONSTRAINT "SocialPostHashtag_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialPostHashtag" ADD CONSTRAINT "SocialPostHashtag_hashtagId_fkey" FOREIGN KEY ("hashtagId") REFERENCES "SocialHashtag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialMention" ADD CONSTRAINT "SocialMention_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialShare" ADD CONSTRAINT "SocialShare_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialCommentLike" ADD CONSTRAINT "SocialCommentLike_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "SocialPostComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialCommentReport" ADD CONSTRAINT "SocialCommentReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "SocialPostComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialStory" ADD CONSTRAINT "SocialStory_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialStoryView" ADD CONSTRAINT "SocialStoryView_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "SocialStory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialCollection" ADD CONSTRAINT "SocialCollection_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialCollectionItem" ADD CONSTRAINT "SocialCollectionItem_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "SocialCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialCollectionItem" ADD CONSTRAINT "SocialCollectionItem_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialProductClick" ADD CONSTRAINT "SocialProductClick_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialCollaboration" ADD CONSTRAINT "SocialCollaboration_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

