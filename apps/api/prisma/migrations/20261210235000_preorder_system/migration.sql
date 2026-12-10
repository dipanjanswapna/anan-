-- Pre-order selling mode: campaign, reservation, advance payment and history.

CREATE TYPE "PreOrderStatus" AS ENUM ('PENDING_APPROVAL', 'ACTIVE', 'CLOSED', 'STOCK_ARRIVED', 'ALLOCATING', 'FULFILLING', 'COMPLETED', 'SUSPENDED', 'REJECTED');
CREATE TYPE "PreOrderAdvanceType" AS ENUM ('NONE', 'PERCENT', 'FIXED');
CREATE TYPE "PreOrderBalanceTiming" AS ENUM ('ON_STOCK_ARRIVAL', 'BEFORE_SHIPMENT', 'ON_DELIVERY');
CREATE TYPE "PreOrderReservationStatus" AS ENUM ('RESERVED', 'ALLOCATED', 'FULFILLED', 'CANCELLED', 'EXPIRED');
CREATE TYPE "PreOrderPaymentStatus" AS ENUM ('NO_PAYMENT_REQUIRED', 'PENDING', 'PARTIALLY_PAID', 'PAID', 'REFUNDED');
CREATE TYPE "PreOrderPaymentMethod" AS ENUM ('MANUAL_MFS', 'BANK_TRANSFER', 'GATEWAY');

CREATE TABLE "PreOrderCampaign" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "status" "PreOrderStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3),
    "expectedStockArrival" TIMESTAMP(3),
    "expectedDeliveryFrom" TIMESTAMP(3),
    "expectedDeliveryTo" TIMESTAMP(3),
    "minQuantity" INTEGER,
    "maxQuantity" INTEGER,
    "targetQuantity" INTEGER,
    "advanceType" "PreOrderAdvanceType" NOT NULL DEFAULT 'NONE',
    "advancePercent" INTEGER,
    "advancePaisa" BIGINT,
    "balanceDueTiming" "PreOrderBalanceTiming" NOT NULL DEFAULT 'ON_STOCK_ARRIVAL',
    "description" TEXT,
    "terms" TEXT,
    "allocationPolicy" TEXT NOT NULL,
    "cancellationPolicy" TEXT NOT NULL,
    "priceSnapshotPaisa" BIGINT NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "stockArrivedQty" INTEGER,
    "stockArrivedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PreOrderCampaign_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PreOrderReservation" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "reservationCode" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPricePaisa" BIGINT NOT NULL,
    "advanceDuePaisa" BIGINT NOT NULL DEFAULT 0,
    "paidPaisa" BIGINT NOT NULL DEFAULT 0,
    "status" "PreOrderReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "paymentStatus" "PreOrderPaymentStatus" NOT NULL DEFAULT 'NO_PAYMENT_REQUIRED',
    "termsSnapshot" TEXT NOT NULL,
    "expectedDeliveryFrom" TIMESTAMP(3),
    "expectedDeliveryTo" TIMESTAMP(3),
    "note" TEXT,
    "cancelledReason" TEXT,
    "allocatedAt" TIMESTAMP(3),
    "fulfilledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PreOrderReservation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PreOrderPayment" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "method" "PreOrderPaymentMethod" NOT NULL DEFAULT 'MANUAL_MFS',
    "reference" TEXT,
    "status" "PreOrderPaymentStatus" NOT NULL DEFAULT 'PAID',
    "refundedPaisa" BIGINT NOT NULL DEFAULT 0,
    "recordedByUserId" TEXT,
    "recordedByRole" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PreOrderPayment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PreOrderEvent" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "reservationId" TEXT,
    "actorRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PreOrderEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PreOrderCampaign_productId_key" ON "PreOrderCampaign"("productId");
CREATE INDEX "PreOrderCampaign_sellerId_status_idx" ON "PreOrderCampaign"("sellerId", "status");
CREATE INDEX "PreOrderCampaign_status_startAt_idx" ON "PreOrderCampaign"("status", "startAt");

CREATE UNIQUE INDEX "PreOrderReservation_reservationCode_key" ON "PreOrderReservation"("reservationCode");
CREATE UNIQUE INDEX "PreOrderReservation_campaignId_customerId_key" ON "PreOrderReservation"("campaignId", "customerId");
CREATE INDEX "PreOrderReservation_campaignId_status_createdAt_idx" ON "PreOrderReservation"("campaignId", "status", "createdAt");
CREATE INDEX "PreOrderReservation_customerId_createdAt_idx" ON "PreOrderReservation"("customerId", "createdAt");

CREATE INDEX "PreOrderPayment_reservationId_createdAt_idx" ON "PreOrderPayment"("reservationId", "createdAt");

CREATE INDEX "PreOrderEvent_campaignId_createdAt_idx" ON "PreOrderEvent"("campaignId", "createdAt");

ALTER TABLE "PreOrderCampaign" ADD CONSTRAINT "PreOrderCampaign_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreOrderCampaign" ADD CONSTRAINT "PreOrderCampaign_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PreOrderReservation" ADD CONSTRAINT "PreOrderReservation_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PreOrderCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreOrderReservation" ADD CONSTRAINT "PreOrderReservation_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreOrderPayment" ADD CONSTRAINT "PreOrderPayment_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "PreOrderReservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreOrderEvent" ADD CONSTRAINT "PreOrderEvent_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PreOrderCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreOrderEvent" ADD CONSTRAINT "PreOrderEvent_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "PreOrderReservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
