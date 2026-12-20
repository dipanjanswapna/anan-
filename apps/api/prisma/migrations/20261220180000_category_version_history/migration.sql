-- Category version history: one immutable snapshot per category change, used by
-- the Admin version list and restore action. Append-only; never edit prior migrations.

CREATE TABLE "CategoryVersion" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT,
    "version" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "actorUserId" TEXT,
    "snapshot" JSONB NOT NULL,
    "changed" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CategoryVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CategoryVersion_categoryId_version_key" ON "CategoryVersion"("categoryId", "version");
CREATE INDEX "CategoryVersion_categoryId_createdAt_idx" ON "CategoryVersion"("categoryId", "createdAt");
CREATE INDEX "CategoryVersion_actorUserId_createdAt_idx" ON "CategoryVersion"("actorUserId", "createdAt");

ALTER TABLE "CategoryVersion" ADD CONSTRAINT "CategoryVersion_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CategoryVersion" ADD CONSTRAINT "CategoryVersion_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
