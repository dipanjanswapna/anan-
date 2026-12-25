-- Sundarban Courier Service: manual physical handover + bulk Excel framework.
CREATE TABLE "SundarbanBranch" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "district" TEXT NOT NULL,
  "thana" TEXT,
  "address" TEXT NOT NULL,
  "phone" TEXT,
  "branchType" TEXT NOT NULL DEFAULT 'BRANCH',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SundarbanBranch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SundarbanBranch_district_active_idx" ON "SundarbanBranch"("district", "active");

CREATE TABLE "SundarbanBatch" (
  "id" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "branchId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'READY_FOR_EXPORT',
  "totalParcels" INTEGER NOT NULL DEFAULT 0,
  "totalCodPaisa" BIGINT NOT NULL DEFAULT 0,
  "note" TEXT,
  "exportedAt" TIMESTAMP(3),
  "handedOverAt" TIMESTAMP(3),
  "handoverParcelCount" INTEGER,
  "handoverNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SundarbanBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SundarbanBatch_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SundarbanBatch_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "SundarbanBranch"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "SundarbanBatch_sellerId_createdAt_idx" ON "SundarbanBatch"("sellerId", "createdAt");
CREATE INDEX "SundarbanBatch_status_createdAt_idx" ON "SundarbanBatch"("status", "createdAt");

CREATE TABLE "SundarbanBatchItem" (
  "id" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "sellerOrderId" TEXT NOT NULL,
  "courierShipmentId" TEXT,
  "cnNumber" TEXT,
  "status" TEXT NOT NULL DEFAULT 'READY_FOR_EXPORT',
  "weightGrams" INTEGER,
  "codAmountPaisa" BIGINT,
  "homeDelivery" BOOLEAN NOT NULL DEFAULT true,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SundarbanBatchItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SundarbanBatchItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "SundarbanBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SundarbanBatchItem_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SundarbanBatchItem_courierShipmentId_fkey" FOREIGN KEY ("courierShipmentId") REFERENCES "CourierShipment"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SundarbanBatchItem_courierShipmentId_key" ON "SundarbanBatchItem"("courierShipmentId");
CREATE UNIQUE INDEX "SundarbanBatchItem_cnNumber_key" ON "SundarbanBatchItem"("cnNumber");
CREATE INDEX "SundarbanBatchItem_batchId_idx" ON "SundarbanBatchItem"("batchId");
CREATE INDEX "SundarbanBatchItem_sellerOrderId_idx" ON "SundarbanBatchItem"("sellerOrderId");
