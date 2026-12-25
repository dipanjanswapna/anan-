-- Cached Pathao city/zone/area lookup for seller and admin screens.
CREATE TABLE "PathaoLocationCache" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "providerId" INTEGER NOT NULL,
  "parentId" INTEGER,
  "name" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PathaoLocationCache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PathaoLocationCache_kind_providerId_key" ON "PathaoLocationCache"("kind", "providerId");
CREATE INDEX "PathaoLocationCache_kind_parentId_idx" ON "PathaoLocationCache"("kind", "parentId");
