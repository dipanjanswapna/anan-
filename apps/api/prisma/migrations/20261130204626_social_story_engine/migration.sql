-- AlterTable
ALTER TABLE "SocialStory" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "backgroundColor" TEXT,
ADD COLUMN     "linkUrl" TEXT,
ADD COLUMN     "productId" TEXT,
ADD COLUMN     "storyType" TEXT NOT NULL DEFAULT 'MEDIA',
ADD COLUMN     "textContent" TEXT;

-- CreateTable
CREATE TABLE "SocialStoryHighlight" (
    "id" TEXT NOT NULL,
    "creatorProfileId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "coverUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialStoryHighlight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialStoryHighlightItem" (
    "id" TEXT NOT NULL,
    "highlightId" TEXT NOT NULL,
    "storyId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialStoryHighlightItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialStoryReaction" (
    "id" TEXT NOT NULL,
    "storyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL DEFAULT '❤️',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialStoryReaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SocialStoryHighlight_creatorProfileId_sortOrder_idx" ON "SocialStoryHighlight"("creatorProfileId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "SocialStoryHighlight_creatorProfileId_title_key" ON "SocialStoryHighlight"("creatorProfileId", "title");

-- CreateIndex
CREATE INDEX "SocialStoryHighlightItem_highlightId_sortOrder_idx" ON "SocialStoryHighlightItem"("highlightId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "SocialStoryHighlightItem_highlightId_storyId_key" ON "SocialStoryHighlightItem"("highlightId", "storyId");

-- CreateIndex
CREATE INDEX "SocialStoryReaction_storyId_createdAt_idx" ON "SocialStoryReaction"("storyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialStoryReaction_storyId_userId_key" ON "SocialStoryReaction"("storyId", "userId");

-- CreateIndex
CREATE INDEX "SocialStory_creatorProfileId_createdAt_idx" ON "SocialStory"("creatorProfileId", "createdAt");

-- AddForeignKey
ALTER TABLE "SocialStory" ADD CONSTRAINT "SocialStory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialStoryHighlight" ADD CONSTRAINT "SocialStoryHighlight_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialStoryHighlightItem" ADD CONSTRAINT "SocialStoryHighlightItem_highlightId_fkey" FOREIGN KEY ("highlightId") REFERENCES "SocialStoryHighlight"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialStoryHighlightItem" ADD CONSTRAINT "SocialStoryHighlightItem_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "SocialStory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialStoryReaction" ADD CONSTRAINT "SocialStoryReaction_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "SocialStory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialStoryReaction" ADD CONSTRAINT "SocialStoryReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
