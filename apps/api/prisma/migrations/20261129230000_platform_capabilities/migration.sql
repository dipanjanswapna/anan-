-- CreateEnum
CREATE TYPE "CapabilityStatus" AS ENUM ('LIVE', 'PARTIAL', 'PLANNED', 'TARGET');

-- CreateEnum
CREATE TYPE "LaunchPhaseStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'DONE');

-- CreateTable
CREATE TABLE "PlatformCapability" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" "CapabilityStatus" NOT NULL,
    "summary" TEXT NOT NULL,
    "detail" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformCapability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportSlaTarget" (
    "id" TEXT NOT NULL,
    "priority" TEXT NOT NULL,
    "targetMinutes" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportSlaTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LaunchPhase" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" "LaunchPhaseStatus" NOT NULL DEFAULT 'PENDING',
    "detail" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LaunchPhase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformCapability_key_key" ON "PlatformCapability"("key");

-- CreateIndex
CREATE INDEX "PlatformCapability_area_sortOrder_idx" ON "PlatformCapability"("area", "sortOrder");

-- CreateIndex
CREATE INDEX "PlatformCapability_status_idx" ON "PlatformCapability"("status");

-- CreateIndex
CREATE UNIQUE INDEX "SupportSlaTarget_priority_key" ON "SupportSlaTarget"("priority");

-- CreateIndex
CREATE UNIQUE INDEX "LaunchPhase_key_key" ON "LaunchPhase"("key");
