-- CreateTable
CREATE TABLE "ProductMediaUpload" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "altText" TEXT NOT NULL,
    "colorName" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMediaUpload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductMediaUpload_storageKey_key" ON "ProductMediaUpload"("storageKey");

-- CreateIndex
CREATE INDEX "ProductMediaUpload_ownerUserId_token_sortOrder_idx" ON "ProductMediaUpload"("ownerUserId", "token", "sortOrder");

-- CreateIndex
CREATE INDEX "ProductMediaUpload_createdAt_idx" ON "ProductMediaUpload"("createdAt");
