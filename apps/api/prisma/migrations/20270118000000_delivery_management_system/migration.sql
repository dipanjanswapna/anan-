-- Delivery management system: partner registry + auto-booking queue state.
-- Additive only. Credentials are never stored in DeliveryPartner;
-- credentialEnvPrefix holds an env-var NAME prefix only.
CREATE TABLE "DeliveryPartner" (
    "id" TEXT NOT NULL,
    "ownerType" TEXT NOT NULL DEFAULT 'PLATFORM',
    "sellerId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'CUSTOM_MANUAL',
    "provider" "CourierProvider",
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "coverageZones" TEXT[] NOT NULL DEFAULT ARRAY['ALL_BANGLADESH'],
    "coverageDistricts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "baseRateInsidePaisa" BIGINT,
    "baseRateOutsidePaisa" BIGINT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "environment" TEXT NOT NULL DEFAULT 'production',
    "credentialEnvPrefix" TEXT,
    "notes" TEXT,
    "lastTestedAt" TIMESTAMP(3),
    "lastTestStatus" TEXT,
    "lastTestMessage" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeliveryPartner_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DeliveryPartner_ownerType_enabled_priority_idx" ON "DeliveryPartner"("ownerType", "enabled", "priority");
CREATE INDEX "DeliveryPartner_sellerId_enabled_idx" ON "DeliveryPartner"("sellerId", "enabled");
CREATE INDEX "DeliveryPartner_provider_idx" ON "DeliveryPartner"("provider");
ALTER TABLE "DeliveryPartner" ADD CONSTRAINT "DeliveryPartner_sellerId_fkey"
    FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CourierShipment" ADD COLUMN "partnerId" TEXT;
ALTER TABLE "CourierShipment" ADD COLUMN "manualPartnerName" TEXT;
ALTER TABLE "CourierShipment" ADD COLUMN "manualPartnerPhone" TEXT;
ALTER TABLE "CourierShipment" ADD COLUMN "autoBookingStatus" TEXT;
ALTER TABLE "CourierShipment" ADD COLUMN "autoBookingAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CourierShipment" ADD COLUMN "nextAutoRetryAt" TIMESTAMP(3);
ALTER TABLE "CourierShipment" ADD COLUMN "lastAutoBookingError" TEXT;
CREATE INDEX "CourierShipment_partnerId_status_idx" ON "CourierShipment"("partnerId", "status");
CREATE INDEX "CourierShipment_autoBookingStatus_nextAutoRetryAt_idx" ON "CourierShipment"("autoBookingStatus", "nextAutoRetryAt");
ALTER TABLE "CourierShipment" ADD CONSTRAINT "CourierShipment_partnerId_fkey"
    FOREIGN KEY ("partnerId") REFERENCES "DeliveryPartner"("id") ON DELETE SET NULL ON UPDATE CASCADE;
