-- RouteXpress courier delivery: provider bookings on CourierShipment, one
-- Admin switch per courier, and raw webhook bookkeeping for idempotent retries.

-- CreateEnum
CREATE TYPE "CourierProvider" AS ENUM ('STEADFAST', 'PATHAO', 'REDX', 'CARRYBEE', 'PAPERFLY', 'ECOURIER');

-- AlterTable
ALTER TABLE "CourierShipment"
    ADD COLUMN     "provider" "CourierProvider",
    ADD COLUMN     "consignmentId" TEXT,
    ADD COLUMN     "merchantOrderId" TEXT,
    ADD COLUMN     "providerStatus" TEXT,
    ADD COLUMN     "codAmountPaisa" BIGINT,
    ADD COLUMN     "deliveryChargePaisa" BIGINT,
    ADD COLUMN     "bookedAt" TIMESTAMP(3),
    ADD COLUMN     "cancelledAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CourierSetting" (
    "id" TEXT NOT NULL,
    "provider" "CourierProvider" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "environment" TEXT NOT NULL DEFAULT 'production',
    "storeId" TEXT NOT NULL DEFAULT '',
    "storeName" TEXT NOT NULL DEFAULT '',
    "webhookSecret" TEXT NOT NULL DEFAULT '',
    "hasCredentials" BOOLEAN NOT NULL DEFAULT false,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourierSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourierWebhookEvent" (
    "id" TEXT NOT NULL,
    "provider" "CourierProvider" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "consignment" TEXT,
    "status" TEXT,
    "rawBody" JSONB,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CourierSetting_provider_key" ON "CourierSetting"("provider");

-- CreateIndex
CREATE UNIQUE INDEX "CourierWebhookEvent_provider_dedupeKey_key" ON "CourierWebhookEvent"("provider", "dedupeKey");

-- CreateIndex
CREATE INDEX "CourierShipment_provider_consignmentId_idx" ON "CourierShipment"("provider", "consignmentId");

CREATE INDEX "CourierShipment_provider_trackingNumber_idx" ON "CourierShipment"("provider", "trackingNumber");

CREATE INDEX "CourierWebhookEvent_provider_createdAt_idx" ON "CourierWebhookEvent"("provider", "createdAt");
