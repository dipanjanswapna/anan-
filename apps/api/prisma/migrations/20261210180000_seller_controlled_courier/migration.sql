-- Seller-controlled courier fulfillment.
-- Each seller connects their own courier accounts, pickup addresses and a
-- default courier. Couriers book with the seller's own credentials.

-- Seller courier connections (one row per seller + provider).
CREATE TABLE IF NOT EXISTS "SellerCourierAccount" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "provider" "CourierProvider" NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "credentialsEncrypted" TEXT NOT NULL DEFAULT '',
    "encryptedFields" TEXT NOT NULL DEFAULT '',
    "apiBaseUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "connectionStatus" TEXT NOT NULL DEFAULT 'UNTESTED',
    "lastTestedAt" TIMESTAMP(3),
    "lastTestError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SellerCourierAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SellerCourierAccount_sellerId_provider_key" ON "SellerCourierAccount"("sellerId", "provider");
CREATE INDEX IF NOT EXISTS "SellerCourierAccount_sellerId_isActive_idx" ON "SellerCourierAccount"("sellerId", "isActive");
ALTER TABLE "SellerCourierAccount" ADD CONSTRAINT "SellerCourierAccount_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seller pickup addresses. A seller can keep several (home / warehouse / shop)
-- and pick one per parcel at booking time.
CREATE TABLE IF NOT EXISTS "SellerPickupAddress" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "contactName" TEXT,
    "phone" TEXT,
    "addressLine" TEXT NOT NULL,
    "area" TEXT,
    "upazila" TEXT,
    "district" TEXT,
    "division" TEXT,
    "postalCode" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SellerPickupAddress_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SellerPickupAddress_sellerId_idx" ON "SellerPickupAddress"("sellerId");
ALTER TABLE "SellerPickupAddress" ADD CONSTRAINT "SellerPickupAddress_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Per-seller courier preferences: default courier, default pickup, booking mode.
CREATE TABLE IF NOT EXISTS "SellerCourierPreferences" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL UNIQUE,
    "defaultCourierAccountId" TEXT,
    "defaultPickupAddressId" TEXT,
    "bookingMode" TEXT NOT NULL DEFAULT 'MANUAL',
    "serviceType" TEXT NOT NULL DEFAULT 'STANDARD',
    "codEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SellerCourierPreferences_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "SellerCourierPreferences" ADD CONSTRAINT "SellerCourierPreferences_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SellerCourierPreferences" ADD CONSTRAINT "SellerCourierPreferences_defaultCourierAccountId_fkey" FOREIGN KEY ("defaultCourierAccountId") REFERENCES "SellerCourierAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SellerCourierPreferences" ADD CONSTRAINT "SellerCourierPreferences_defaultPickupAddressId_fkey" FOREIGN KEY ("defaultPickupAddressId") REFERENCES "SellerPickupAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Shipment fulfillment columns: who books it, with which account, parcel size,
-- and which pickup point the courier collects from.
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "sellerCourierAccountId" TEXT;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "pickupAddressId" TEXT;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "parcelWeightGrams" INTEGER;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "parcelLengthCm" INTEGER;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "parcelWidthCm" INTEGER;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "parcelHeightCm" INTEGER;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "readyAt" TIMESTAMP(3);
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "bookingReference" TEXT;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "bookingAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "lastBookingError" TEXT;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "actualCourierChargePaisa" BIGINT;
ALTER TABLE "CourierShipment" ADD COLUMN IF NOT EXISTS "customerDeliveryChargePaisa" BIGINT;
CREATE UNIQUE INDEX IF NOT EXISTS "CourierShipment_idempotencyKey_key" ON "CourierShipment"("idempotencyKey");
CREATE UNIQUE INDEX IF NOT EXISTS "CourierShipment_bookingReference_key" ON "CourierShipment"("bookingReference");
ALTER TABLE "CourierShipment" ADD CONSTRAINT "CourierShipment_sellerCourierAccountId_fkey" FOREIGN KEY ("sellerCourierAccountId") REFERENCES "SellerCourierAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourierShipment" ADD CONSTRAINT "CourierShipment_pickupAddressId_fkey" FOREIGN KEY ("pickupAddressId") REFERENCES "SellerPickupAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seller order fulfillment state (parcel ready / rejected reason).
ALTER TABLE "SellerOrder" ADD COLUMN IF NOT EXISTS "parcelReadyAt" TIMESTAMP(3);
ALTER TABLE "SellerOrder" ADD COLUMN IF NOT EXISTS "parcelWeightGrams" INTEGER;
ALTER TABLE "SellerOrder" ADD COLUMN IF NOT EXISTS "parcelLengthCm" INTEGER;
ALTER TABLE "SellerOrder" ADD COLUMN IF NOT EXISTS "parcelWidthCm" INTEGER;
ALTER TABLE "SellerOrder" ADD COLUMN IF NOT EXISTS "parcelHeightCm" INTEGER;
ALTER TABLE "SellerOrder" ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT;

-- Shipment events now say how the status arrived: verified courier event,
-- seller manual update, or system booking. Old rows stay valid ("COURIER").
ALTER TABLE "ShipmentEvent" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'COURIER';
