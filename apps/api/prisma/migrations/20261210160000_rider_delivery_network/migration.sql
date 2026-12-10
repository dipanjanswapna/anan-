-- Rider network, delivery assignments and subsidy reversals (hybrid delivery phase 3-7)
CREATE TYPE "RiderStatus" AS ENUM ('AVAILABLE', 'ON_DELIVERY', 'OFF_DUTY', 'SUSPENDED');
CREATE TYPE "RiderAssignmentStatus" AS ENUM ('ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'CANCELLED');

ALTER TABLE "ReturnRequest"
  ADD COLUMN "subsidyReversalPaisa" BIGINT,
  ADD COLUMN "subsidySellerSharePaisa" BIGINT,
  ADD COLUMN "subsidyPlatformSharePaisa" BIGINT;

CREATE TABLE "Rider" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "vehicleType" TEXT NOT NULL DEFAULT 'Motorbike',
  "vehicleNumber" TEXT,
  "coverageArea" TEXT,
  "status" "RiderStatus" NOT NULL DEFAULT 'AVAILABLE',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Rider_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Rider_userId_key" ON "Rider"("userId");
CREATE UNIQUE INDEX "Rider_phone_key" ON "Rider"("phone");
CREATE INDEX "Rider_status_isActive_idx" ON "Rider"("status", "isActive");
ALTER TABLE "Rider" ADD CONSTRAINT "Rider_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DeliveryAssignment" (
  "id" TEXT NOT NULL,
  "sellerOrderId" TEXT NOT NULL,
  "riderId" TEXT NOT NULL,
  "status" "RiderAssignmentStatus" NOT NULL DEFAULT 'ASSIGNED',
  "assignedByUserId" TEXT,
  "note" TEXT,
  "pickedUpAt" TIMESTAMP(3),
  "outForDeliveryAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "failureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryAssignment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DeliveryAssignment_riderId_status_createdAt_idx" ON "DeliveryAssignment"("riderId", "status", "createdAt");
CREATE INDEX "DeliveryAssignment_sellerOrderId_createdAt_idx" ON "DeliveryAssignment"("sellerOrderId", "createdAt");
ALTER TABLE "DeliveryAssignment" ADD CONSTRAINT "DeliveryAssignment_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeliveryAssignment" ADD CONSTRAINT "DeliveryAssignment_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "Rider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "DeliverySubsidyReversal" (
  "id" TEXT NOT NULL,
  "subsidyId" TEXT NOT NULL,
  "sellerOrderId" TEXT NOT NULL,
  "returnRequestId" TEXT,
  "refundAmountPaisa" BIGINT NOT NULL,
  "reversalPaisa" BIGINT NOT NULL,
  "sellerSharePaisa" BIGINT NOT NULL DEFAULT 0,
  "platformSharePaisa" BIGINT NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL DEFAULT 'RETURN_REFUND',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeliverySubsidyReversal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DeliverySubsidyReversal_returnRequestId_key" ON "DeliverySubsidyReversal"("returnRequestId");
CREATE INDEX "DeliverySubsidyReversal_sellerOrderId_createdAt_idx" ON "DeliverySubsidyReversal"("sellerOrderId", "createdAt");
CREATE INDEX "DeliverySubsidyReversal_createdAt_idx" ON "DeliverySubsidyReversal"("createdAt");
ALTER TABLE "DeliverySubsidyReversal" ADD CONSTRAINT "DeliverySubsidyReversal_subsidyId_fkey" FOREIGN KEY ("subsidyId") REFERENCES "DeliverySubsidy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeliverySubsidyReversal" ADD CONSTRAINT "DeliverySubsidyReversal_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeliverySubsidyReversal" ADD CONSTRAINT "DeliverySubsidyReversal_returnRequestId_fkey" FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
