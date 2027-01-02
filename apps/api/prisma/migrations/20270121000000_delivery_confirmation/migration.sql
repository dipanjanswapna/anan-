CREATE TYPE "DeliveryConfirmationStatus" AS ENUM ('PENDING','COURIER_DELIVERED','PIN_CONFIRMED','CUSTOMER_CONFIRMED','AUTO_CONFIRMED','ADMIN_CONFIRMED','DISPUTED');
CREATE TABLE IF NOT EXISTS "DeliveryConfirmation" (
  "id" TEXT NOT NULL, "sellerOrderId" TEXT NOT NULL,
  "status" "DeliveryConfirmationStatus" NOT NULL DEFAULT 'PENDING',
  "pinHash" TEXT, "customerPin" TEXT, "pinExpiresAt" TIMESTAMP(3), "pinAttempts" INTEGER NOT NULL DEFAULT 0,
  "pinIssuedAt" TIMESTAMP(3), "courierDeliveredAt" TIMESTAMP(3),
  "confirmedAt" TIMESTAMP(3), "confirmedBy" TEXT, "disputeReason" TEXT, "disputedAt" TIMESTAMP(3),
  "codCollectedPaisa" BIGINT, "photoUrl" TEXT, "adminReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeliveryConfirmation_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryConfirmation_sellerOrderId_key" ON "DeliveryConfirmation"("sellerOrderId");
CREATE INDEX IF NOT EXISTS "DeliveryConfirmation_status_courierDeliveredAt_idx" ON "DeliveryConfirmation"("status","courierDeliveredAt");
ALTER TABLE "DeliveryConfirmation" ADD CONSTRAINT "DeliveryConfirmation_sellerOrderId_fkey"
  FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
