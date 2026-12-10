-- COD settlement records, structured failed-delivery attempts, and
-- independently tracked return shipments. All additive: no existing row
-- changes meaning, and COD never becomes SETTLED from delivery alone.

CREATE TYPE "DeliveryFailureReason" AS ENUM ('CUSTOMER_UNAVAILABLE', 'WRONG_ADDRESS', 'CUSTOMER_REFUSED', 'PARCEL_DAMAGED', 'PARCEL_LOST', 'DELAYED', 'COURIER_ERROR', 'OTHER');
CREATE TYPE "CodSettlementStatus" AS ENUM ('NOT_APPLICABLE', 'EXPECTED', 'COLLECTED', 'REMITTANCE_PENDING', 'REMITTED', 'RECONCILIATION_REQUIRED', 'SETTLED', 'DISPUTED');
CREATE TYPE "ReturnShipmentStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PICKUP_SCHEDULED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED_TO_SELLER', 'REJECTED', 'CANCELLED');

ALTER TABLE "CourierShipment" ADD COLUMN "failureReason" "DeliveryFailureReason";
ALTER TABLE "CourierShipment" ADD COLUMN "lastFailedAttemptAt" TIMESTAMP(3);
ALTER TABLE "CourierShipment" ADD COLUMN "failedAttemptCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "DeliveryFailureAttempt" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "sellerOrderId" TEXT NOT NULL,
    "reason" "DeliveryFailureReason" NOT NULL,
    "note" TEXT,
    "source" TEXT NOT NULL DEFAULT 'COURIER',
    "providerStatus" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeliveryFailureAttempt_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DeliveryFailureAttempt_shipmentId_occurredAt_idx" ON "DeliveryFailureAttempt"("shipmentId", "occurredAt");
CREATE INDEX "DeliveryFailureAttempt_sellerOrderId_occurredAt_idx" ON "DeliveryFailureAttempt"("sellerOrderId", "occurredAt");
ALTER TABLE "DeliveryFailureAttempt" ADD CONSTRAINT "DeliveryFailureAttempt_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "CourierShipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CodSettlement" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT,
    "sellerOrderId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "status" "CodSettlementStatus" NOT NULL DEFAULT 'EXPECTED',
    "expectedAmountPaisa" BIGINT NOT NULL,
    "collectedAmountPaisa" BIGINT,
    "collectedAt" TIMESTAMP(3),
    "remittedAmountPaisa" BIGINT,
    "remittedAt" TIMESTAMP(3),
    "sellerPayablePaisa" BIGINT,
    "commissionPaisa" BIGINT,
    "adjustmentPaisa" BIGINT NOT NULL DEFAULT 0,
    "discrepancyNote" TEXT,
    "settledAt" TIMESTAMP(3),
    "settledByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CodSettlement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CodSettlement_shipmentId_key" ON "CodSettlement"("shipmentId");
CREATE UNIQUE INDEX "CodSettlement_sellerOrderId_key" ON "CodSettlement"("sellerOrderId");
CREATE INDEX "CodSettlement_sellerId_status_createdAt_idx" ON "CodSettlement"("sellerId", "status", "createdAt");
CREATE INDEX "CodSettlement_status_createdAt_idx" ON "CodSettlement"("status", "createdAt");
ALTER TABLE "CodSettlement" ADD CONSTRAINT "CodSettlement_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "CourierShipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CodSettlement" ADD CONSTRAINT "CodSettlement_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CodSettlement" ADD CONSTRAINT "CodSettlement_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ReturnShipment" (
    "id" TEXT NOT NULL,
    "returnRequestId" TEXT NOT NULL,
    "originalShipmentId" TEXT,
    "provider" "CourierProvider",
    "courierName" TEXT,
    "trackingNumber" TEXT,
    "trackingUrl" TEXT,
    "status" "ReturnShipmentStatus" NOT NULL DEFAULT 'REQUESTED',
    "providerStatus" TEXT,
    "pickupWindowNote" TEXT,
    "sellerReceivedAt" TIMESTAMP(3),
    "sellerConditionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReturnShipment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReturnShipment_returnRequestId_key" ON "ReturnShipment"("returnRequestId");
CREATE INDEX "ReturnShipment_status_updatedAt_idx" ON "ReturnShipment"("status", "updatedAt");
ALTER TABLE "ReturnShipment" ADD CONSTRAINT "ReturnShipment_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReturnShipment" ADD CONSTRAINT "ReturnShipment_originalShipmentId_fkey" FOREIGN KEY ("originalShipmentId") REFERENCES "CourierShipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ReturnShipmentEvent" (
    "id" TEXT NOT NULL,
    "returnShipmentId" TEXT NOT NULL,
    "status" "ReturnShipmentStatus" NOT NULL,
    "description" TEXT,
    "source" TEXT NOT NULL DEFAULT 'SYSTEM',
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReturnShipmentEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReturnShipmentEvent_returnShipmentId_occurredAt_idx" ON "ReturnShipmentEvent"("returnShipmentId", "occurredAt");
ALTER TABLE "ReturnShipmentEvent" ADD CONSTRAINT "ReturnShipmentEvent_returnShipmentId_fkey" FOREIGN KEY ("returnShipmentId") REFERENCES "ReturnShipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
