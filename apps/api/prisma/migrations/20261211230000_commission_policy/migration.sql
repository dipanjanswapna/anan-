-- Platform commission policy and an append-only change trail.
CREATE TYPE "CommissionScope" AS ENUM ('DEFAULT', 'STORE');

CREATE TABLE "CommissionPolicy" (
    "id" TEXT NOT NULL DEFAULT 'platform',
    "defaultRateBps" INTEGER NOT NULL DEFAULT 1000,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommissionPolicy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StoreCommissionChange" (
    "id" TEXT NOT NULL,
    "scope" "CommissionScope" NOT NULL,
    "sellerProfileId" TEXT,
    "storeName" TEXT NOT NULL,
    "oldRateBps" INTEGER NOT NULL,
    "newRateBps" INTEGER NOT NULL,
    "reason" TEXT,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreCommissionChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StoreCommissionChange_sellerProfileId_createdAt_idx" ON "StoreCommissionChange"("sellerProfileId", "createdAt");
CREATE INDEX "StoreCommissionChange_createdAt_idx" ON "StoreCommissionChange"("createdAt");

-- Start from a 10% default only when the row is first created by the app.
