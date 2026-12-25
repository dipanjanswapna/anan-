-- Pickup stage as its own shipment status, plus seller bulk pickup batches.
ALTER TYPE "ShipmentStatus" ADD VALUE IF NOT EXISTS 'PICKUP_REQUESTED';

ALTER TABLE "CourierShipment" ADD COLUMN "pickupBatchId" TEXT;

CREATE TABLE "PickupBatch" (
    "id" TEXT NOT NULL,
    "sellerProfileId" TEXT NOT NULL,
    "pickupAddressId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "note" TEXT,
    "handoverNote" TEXT,
    "shipmentCount" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handedOverAt" TIMESTAMP(3),
    CONSTRAINT "PickupBatch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PickupBatch_sellerProfileId_status_createdAt_idx" ON "PickupBatch"("sellerProfileId", "status", "createdAt");
CREATE INDEX "CourierShipment_pickupBatchId_idx" ON "CourierShipment"("pickupBatchId");

ALTER TABLE "PickupBatch" ADD CONSTRAINT "PickupBatch_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PickupBatch" ADD CONSTRAINT "PickupBatch_pickupAddressId_fkey" FOREIGN KEY ("pickupAddressId") REFERENCES "SellerPickupAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourierShipment" ADD CONSTRAINT "CourierShipment_pickupBatchId_fkey" FOREIGN KEY ("pickupBatchId") REFERENCES "PickupBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
