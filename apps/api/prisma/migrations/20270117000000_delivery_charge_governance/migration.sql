-- Delivery-charge governance: admin policy, seller per-store mode,
-- order snapshot columns, per-variant weight. Append-only, additive.
CREATE TABLE "DeliveryChargePolicy" (
    "id" TEXT NOT NULL DEFAULT 'platform',
    "sellerOverrideAllowed" BOOLEAN NOT NULL DEFAULT true,
    "sellerMinFeePaisa" BIGINT NOT NULL DEFAULT 0,
    "sellerMaxFeePaisa" BIGINT NOT NULL DEFAULT 30000,
    "maxDeliveryFeePaisa" BIGINT,
    "codFeePaisa" BIGINT NOT NULL DEFAULT 0,
    "freeAboveSubtotalPaisa" BIGINT,
    "includedWeightGrams" INTEGER NOT NULL DEFAULT 1000,
    "defaultWeightGrams" INTEGER NOT NULL DEFAULT 500,
    "returnSellerFaultPayer" TEXT NOT NULL DEFAULT 'SELLER',
    "returnChangeOfMindPayer" TEXT NOT NULL DEFAULT 'CUSTOMER',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeliveryChargePolicy_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SellerDeliverySetting" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'PLATFORM',
    "insideDhakaFeePaisa" BIGINT,
    "outsideDhakaFeePaisa" BIGINT,
    "freeAbovePaisa" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SellerDeliverySetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SellerDeliverySetting_sellerId_key" ON "SellerDeliverySetting"("sellerId");
ALTER TABLE "SellerDeliverySetting" ADD CONSTRAINT "SellerDeliverySetting_sellerId_fkey"
  FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SellerOrder" ADD COLUMN "deliveryZone" TEXT;
ALTER TABLE "SellerOrder" ADD COLUMN "deliveryWeightFeePaisa" BIGINT;
ALTER TABLE "SellerOrder" ADD COLUMN "deliveryCodFeePaisa" BIGINT;
ALTER TABLE "SellerOrder" ADD COLUMN "deliveryGrossFeePaisa" BIGINT;
ALTER TABLE "SellerOrder" ADD COLUMN "deliveryBearer" TEXT;
ALTER TABLE "SellerOrder" ADD COLUMN "deliveryReason" TEXT;
ALTER TABLE "ProductVariant" ADD COLUMN "weightGrams" INTEGER;
