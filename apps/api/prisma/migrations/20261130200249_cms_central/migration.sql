-- CreateEnum
CREATE TYPE "CmsStatus" AS ENUM ('DRAFT', 'REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED');

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "bannerUrl" TEXT;

-- CreateTable
CREATE TABLE "CmsHeroSlide" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "subtitle" TEXT,
    "desktopImageUrl" TEXT NOT NULL,
    "mobileImageUrl" TEXT,
    "backgroundVideoUrl" TEXT,
    "ctaText" TEXT,
    "ctaUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "autoplayMs" INTEGER NOT NULL DEFAULT 4500,
    "device" TEXT NOT NULL DEFAULT 'ALL',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "audience" TEXT NOT NULL DEFAULT 'ALL',
    "status" "CmsStatus" NOT NULL DEFAULT 'DRAFT',
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsHeroSlide_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsBanner" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "placement" TEXT NOT NULL DEFAULT 'HOMEPAGE_PROMO',
    "title" TEXT,
    "subtitle" TEXT,
    "imageUrl" TEXT NOT NULL,
    "mobileImageUrl" TEXT,
    "ctaText" TEXT,
    "ctaUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "device" TEXT NOT NULL DEFAULT 'ALL',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "audience" TEXT NOT NULL DEFAULT 'ALL',
    "status" "CmsStatus" NOT NULL DEFAULT 'DRAFT',
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsBanner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsPage" (
    "id" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleBn" TEXT,
    "slug" TEXT NOT NULL,
    "pageType" TEXT NOT NULL DEFAULT 'PAGE',
    "template" TEXT NOT NULL DEFAULT 'standard',
    "heroTitleEn" TEXT,
    "heroTitleBn" TEXT,
    "heroSubtitleEn" TEXT,
    "heroSubtitleBn" TEXT,
    "heroImageUrl" TEXT,
    "heroVideoUrl" TEXT,
    "ctaText" TEXT,
    "ctaUrl" TEXT,
    "contentEn" TEXT,
    "contentBn" TEXT,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "canonicalUrl" TEXT,
    "ogImageUrl" TEXT,
    "robotsIndex" BOOLEAN NOT NULL DEFAULT true,
    "includeInSitemap" BOOLEAN NOT NULL DEFAULT true,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "status" "CmsStatus" NOT NULL DEFAULT 'DRAFT',
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsPageSection" (
    "id" TEXT NOT NULL,
    "surface" TEXT NOT NULL DEFAULT 'HOMEPAGE',
    "pageId" TEXT,
    "sectionType" TEXT NOT NULL,
    "templateKey" TEXT,
    "headingEn" TEXT,
    "headingBn" TEXT,
    "subtitleEn" TEXT,
    "subtitleBn" TEXT,
    "background" TEXT,
    "layoutStyle" TEXT NOT NULL DEFAULT 'default',
    "content" JSONB,
    "config" JSONB,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "device" TEXT NOT NULL DEFAULT 'ALL',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "status" "CmsStatus" NOT NULL DEFAULT 'DRAFT',
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsPageSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsSectionTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sectionType" TEXT NOT NULL,
    "description" TEXT,
    "previewImageUrl" TEXT,
    "defaultConfig" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsSectionTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsMediaFolder" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "parentId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsMediaFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsMediaAsset" (
    "id" TEXT NOT NULL,
    "folderId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'IMAGE',
    "storageKey" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "thumbnailUrl" TEXT,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "altText" TEXT,
    "caption" TEXT,
    "copyright" TEXT,
    "checksum" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsMediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsMediaUsage" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CmsMediaUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsCampaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "descriptionEn" TEXT,
    "descriptionBn" TEXT,
    "imageUrl" TEXT,
    "bannerUrl" TEXT,
    "landingUrl" TEXT,
    "heroTitle" TEXT,
    "ctaText" TEXT,
    "ctaUrl" TEXT,
    "featuredCategoryIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "featuredProductIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "locale" TEXT NOT NULL DEFAULT 'en',
    "status" "CmsStatus" NOT NULL DEFAULT 'DRAFT',
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsBlogPost" (
    "id" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleBn" TEXT,
    "slug" TEXT NOT NULL,
    "excerptEn" TEXT,
    "excerptBn" TEXT,
    "contentEn" TEXT,
    "contentBn" TEXT,
    "featuredImageUrl" TEXT,
    "authorName" TEXT NOT NULL DEFAULT 'ANAN Editorial',
    "authorAvatarUrl" TEXT,
    "authorBio" TEXT,
    "category" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "readingMinutes" INTEGER NOT NULL DEFAULT 3,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "ogImageUrl" TEXT,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "status" "CmsStatus" NOT NULL DEFAULT 'DRAFT',
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsBlogPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsNavigation" (
    "id" TEXT NOT NULL,
    "location" TEXT NOT NULL DEFAULT 'HEADER',
    "groupLabel" TEXT,
    "labelEn" TEXT NOT NULL,
    "labelBn" TEXT,
    "href" TEXT NOT NULL,
    "parentId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "openInNewTab" BOOLEAN NOT NULL DEFAULT false,
    "status" "CmsStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsNavigation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsAnnouncement" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'BAR',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "ctaText" TEXT,
    "ctaUrl" TEXT,
    "audience" TEXT NOT NULL DEFAULT 'ALL',
    "frequency" TEXT NOT NULL DEFAULT 'SESSION',
    "device" TEXT NOT NULL DEFAULT 'ALL',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "backgroundColor" TEXT,
    "textColor" TEXT,
    "dismissible" BOOLEAN NOT NULL DEFAULT true,
    "status" "CmsStatus" NOT NULL DEFAULT 'DRAFT',
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsAnnouncement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsTranslation" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsTranslation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsRevision" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "actorUserId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CmsRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsAuditLog" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CmsAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsSetting" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CmsSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsContentEvent" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "event" TEXT NOT NULL DEFAULT 'VIEW',
    "path" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CmsContentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CmsHeroSlide_status_sortOrder_idx" ON "CmsHeroSlide"("status", "sortOrder");

-- CreateIndex
CREATE INDEX "CmsHeroSlide_status_startAt_endAt_idx" ON "CmsHeroSlide"("status", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "CmsHeroSlide_locale_device_idx" ON "CmsHeroSlide"("locale", "device");

-- CreateIndex
CREATE INDEX "CmsBanner_placement_status_sortOrder_idx" ON "CmsBanner"("placement", "status", "sortOrder");

-- CreateIndex
CREATE INDEX "CmsBanner_status_startAt_endAt_idx" ON "CmsBanner"("status", "startAt", "endAt");

-- CreateIndex
CREATE UNIQUE INDEX "CmsPage_slug_key" ON "CmsPage"("slug");

-- CreateIndex
CREATE INDEX "CmsPage_status_slug_idx" ON "CmsPage"("status", "slug");

-- CreateIndex
CREATE INDEX "CmsPage_pageType_status_idx" ON "CmsPage"("pageType", "status");

-- CreateIndex
CREATE INDEX "CmsPage_includeInSitemap_status_idx" ON "CmsPage"("includeInSitemap", "status");

-- CreateIndex
CREATE INDEX "CmsPageSection_surface_status_sortOrder_idx" ON "CmsPageSection"("surface", "status", "sortOrder");

-- CreateIndex
CREATE INDEX "CmsPageSection_pageId_sortOrder_idx" ON "CmsPageSection"("pageId", "sortOrder");

-- CreateIndex
CREATE INDEX "CmsSectionTemplate_sectionType_isActive_idx" ON "CmsSectionTemplate"("sectionType", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "CmsMediaFolder_slug_key" ON "CmsMediaFolder"("slug");

-- CreateIndex
CREATE INDEX "CmsMediaFolder_parentId_sortOrder_idx" ON "CmsMediaFolder"("parentId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CmsMediaAsset_storageKey_key" ON "CmsMediaAsset"("storageKey");

-- CreateIndex
CREATE INDEX "CmsMediaAsset_folderId_createdAt_idx" ON "CmsMediaAsset"("folderId", "createdAt");

-- CreateIndex
CREATE INDEX "CmsMediaAsset_kind_archivedAt_idx" ON "CmsMediaAsset"("kind", "archivedAt");

-- CreateIndex
CREATE INDEX "CmsMediaUsage_entityType_entityId_idx" ON "CmsMediaUsage"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "CmsMediaUsage_assetId_entityType_entityId_field_key" ON "CmsMediaUsage"("assetId", "entityType", "entityId", "field");

-- CreateIndex
CREATE UNIQUE INDEX "CmsCampaign_slug_key" ON "CmsCampaign"("slug");

-- CreateIndex
CREATE INDEX "CmsCampaign_status_startAt_endAt_idx" ON "CmsCampaign"("status", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "CmsCampaign_slug_idx" ON "CmsCampaign"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "CmsBlogPost_slug_key" ON "CmsBlogPost"("slug");

-- CreateIndex
CREATE INDEX "CmsBlogPost_status_publishedAt_idx" ON "CmsBlogPost"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "CmsBlogPost_category_status_idx" ON "CmsBlogPost"("category", "status");

-- CreateIndex
CREATE INDEX "CmsNavigation_location_status_sortOrder_idx" ON "CmsNavigation"("location", "status", "sortOrder");

-- CreateIndex
CREATE INDEX "CmsNavigation_parentId_sortOrder_idx" ON "CmsNavigation"("parentId", "sortOrder");

-- CreateIndex
CREATE INDEX "CmsAnnouncement_kind_status_sortOrder_idx" ON "CmsAnnouncement"("kind", "status", "sortOrder");

-- CreateIndex
CREATE INDEX "CmsAnnouncement_status_startAt_endAt_idx" ON "CmsAnnouncement"("status", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "CmsTranslation_entityType_entityId_idx" ON "CmsTranslation"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "CmsTranslation_entityType_entityId_field_locale_key" ON "CmsTranslation"("entityType", "entityId", "field", "locale");

-- CreateIndex
CREATE INDEX "CmsRevision_entityType_entityId_createdAt_idx" ON "CmsRevision"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CmsRevision_entityType_entityId_revision_key" ON "CmsRevision"("entityType", "entityId", "revision");

-- CreateIndex
CREATE INDEX "CmsAuditLog_entityType_entityId_createdAt_idx" ON "CmsAuditLog"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "CmsAuditLog_actorUserId_createdAt_idx" ON "CmsAuditLog"("actorUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CmsSetting_key_key" ON "CmsSetting"("key");

-- CreateIndex
CREATE INDEX "CmsContentEvent_entityType_entityId_event_createdAt_idx" ON "CmsContentEvent"("entityType", "entityId", "event", "createdAt");

-- CreateIndex
CREATE INDEX "CmsContentEvent_createdAt_idx" ON "CmsContentEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "CmsPageSection" ADD CONSTRAINT "CmsPageSection_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "CmsPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CmsMediaFolder" ADD CONSTRAINT "CmsMediaFolder_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "CmsMediaFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CmsMediaAsset" ADD CONSTRAINT "CmsMediaAsset_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "CmsMediaFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CmsMediaUsage" ADD CONSTRAINT "CmsMediaUsage_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "CmsMediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CmsNavigation" ADD CONSTRAINT "CmsNavigation_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "CmsNavigation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
