-- Pickup address Phase 1 schema additions. All additive.
CREATE TYPE "PickupVerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'FLAGGED', 'SUSPENDED');

ALTER TABLE "SellerPickupAddress"
  ADD COLUMN "pickupType" TEXT NOT NULL DEFAULT 'SHOP',
  ADD COLUMN "businessName" TEXT,
  ADD COLUMN "designation" TEXT,
  ADD COLUMN "altPhone" TEXT,
  ADD COLUMN "landmark" TEXT,
  ADD COLUMN "mapLink" TEXT,
  ADD COLUMN "pickupDays" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "startTime" TEXT,
  ADD COLUMN "endTime" TEXT,
  ADD COLUMN "preferredTime" TEXT,
  ADD COLUMN "emergencyContactName" TEXT,
  ADD COLUMN "emergencyContactPhone" TEXT,
  ADD COLUMN "riderInstructions" TEXT,
  ADD COLUMN "verificationStatus" "PickupVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN "verificationNote" TEXT,
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "verifiedByUserId" TEXT,
  ADD COLUMN "lastUsedAt" TIMESTAMP(3),
  ADD COLUMN "createdByUserId" TEXT,
  ADD COLUMN "updatedByUserId" TEXT;

CREATE INDEX "SellerPickupAddress_verificationStatus_idx" ON "SellerPickupAddress"("verificationStatus");

CREATE TABLE "PickupAddressAudit" (
    "id" TEXT NOT NULL,
    "pickupAddressId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorRole" TEXT NOT NULL,
    "note" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PickupAddressAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PickupAddressAudit_pickupAddressId_createdAt_idx" ON "PickupAddressAudit"("pickupAddressId", "createdAt");
CREATE INDEX "PickupAddressAudit_sellerId_createdAt_idx" ON "PickupAddressAudit"("sellerId", "createdAt");

ALTER TABLE "PickupAddressAudit" ADD CONSTRAINT "PickupAddressAudit_pickupAddressId_fkey"
  FOREIGN KEY ("pickupAddressId") REFERENCES "SellerPickupAddress"("id") ON DELETE CASCADE ON UPDATE CASCADE;
