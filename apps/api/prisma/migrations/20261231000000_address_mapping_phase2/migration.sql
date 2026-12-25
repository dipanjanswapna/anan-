-- Phase 2 customer address and courier mapping additions. All additive.
ALTER TABLE "CustomerAddress"
  ADD COLUMN "addressType" TEXT NOT NULL DEFAULT 'HOME',
  ADD COLUMN "altPhone" TEXT,
  ADD COLUMN "deliveryNote" TEXT;

ALTER TABLE "Order"
  ADD COLUMN "addressSnapshotVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "SellerPickupAddress"
  ADD COLUMN "divisionId" INTEGER,
  ADD COLUMN "districtId" INTEGER,
  ADD COLUMN "upazilaId" INTEGER,
  ADD COLUMN "unionId" INTEGER,
  ADD COLUMN "cityCorporationId" INTEGER,
  ADD COLUMN "postcodeId" INTEGER,
  ADD COLUMN "latitude" DOUBLE PRECISION,
  ADD COLUMN "longitude" DOUBLE PRECISION,
  ADD COLUMN "instructions" TEXT,
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "archivedAt" TIMESTAMP(3);

ALTER TABLE "CourierShipment"
  ADD COLUMN "pickupSnapshot" JSONB,
  ADD COLUMN "addressSnapshotVersion" INTEGER;

CREATE TABLE "CourierLocationMapping" (
    "id" TEXT NOT NULL,
    "provider" "CourierProvider" NOT NULL,
    "level" TEXT NOT NULL,
    "ananGeoId" INTEGER NOT NULL,
    "ananName" TEXT NOT NULL DEFAULT '',
    "providerCityId" INTEGER,
    "providerZoneId" INTEGER,
    "providerAreaId" INTEGER,
    "providerStoreId" TEXT NOT NULL DEFAULT '',
    "providerAreaName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'VERIFIED',
    "source" TEXT NOT NULL DEFAULT 'ADMIN',
    "verifiedAt" TIMESTAMP(3),
    "verifiedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CourierLocationMapping_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourierLocationMapping_provider_level_ananGeoId_providerStoreId_key"
  ON "CourierLocationMapping"("provider", "level", "ananGeoId", "providerStoreId");

CREATE INDEX "CourierLocationMapping_provider_ananGeoId_idx"
  ON "CourierLocationMapping"("provider", "ananGeoId");
