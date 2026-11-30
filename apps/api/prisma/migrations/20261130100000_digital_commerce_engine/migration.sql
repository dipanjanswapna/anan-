-- CreateEnum
CREATE TYPE "DigitalDeliveryMode" AS ENUM ('CODE_POOL', 'MANUAL', 'PROVIDER_API', 'INSTANT_DOWNLOAD');

-- CreateEnum
CREATE TYPE "DigitalProductStatus" AS ENUM ('DRAFT', 'APPROVED', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DigitalOrderStatus" AS ENUM ('PENDING_PAYMENT', 'PAID', 'QUEUED', 'PROCESSING', 'DELIVERED', 'PARTIALLY_DELIVERED', 'FAILED', 'REQUIRES_REVIEW', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED');

-- CreateEnum
CREATE TYPE "DigitalFulfillmentStatus" AS ENUM ('QUEUED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'MANUAL_REVIEW', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DigitalCodeStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'DELIVERED', 'VOID');

-- CreateEnum
CREATE TYPE "DigitalPaymentMethod" AS ENUM ('MANUAL', 'BKASH', 'NAGAD', 'SSLCOMMERZ', 'WALLET');

-- CreateTable
CREATE TABLE "DigitalProductType" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameBn" TEXT,
    "description" TEXT,
    "inputSchema" JSONB NOT NULL,
    "defaultDeliveryMode" "DigitalDeliveryMode" NOT NULL DEFAULT 'MANUAL',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DigitalProductType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalProduct" (
    "id" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "sellerId" TEXT,
    "nameEn" TEXT NOT NULL,
    "nameBn" TEXT,
    "slug" TEXT NOT NULL,
    "shortDescription" TEXT,
    "description" TEXT,
    "instructions" TEXT,
    "terms" TEXT,
    "deliveryMode" "DigitalDeliveryMode" NOT NULL,
    "supplierKey" TEXT,
    "downloadUrl" TEXT,
    "imageUrl" TEXT,
    "region" TEXT,
    "costPaisa" BIGINT NOT NULL DEFAULT 0,
    "pricePaisa" BIGINT NOT NULL,
    "compareAtPricePaisa" BIGINT,
    "slaMinutes" INTEGER NOT NULL DEFAULT 15,
    "refundable" BOOLEAN NOT NULL DEFAULT true,
    "status" "DigitalProductStatus" NOT NULL DEFAULT 'DRAFT',
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DigitalProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalPlan" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "pricePaisa" BIGINT NOT NULL,
    "costPaisa" BIGINT NOT NULL DEFAULT 0,
    "durationDays" INTEGER,
    "stockLabel" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DigitalPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalSupplier" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'MANUAL',
    "contactNote" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DigitalSupplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalCode" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "planId" TEXT,
    "codeEncrypted" TEXT NOT NULL,
    "label" TEXT,
    "status" "DigitalCodeStatus" NOT NULL DEFAULT 'AVAILABLE',
    "orderItemId" TEXT,
    "reservedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DigitalCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalOrder" (
    "id" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "DigitalOrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "paymentMethod" "DigitalPaymentMethod" NOT NULL DEFAULT 'MANUAL',
    "paymentReference" TEXT,
    "paidAt" TIMESTAMP(3),
    "paidByUserId" TEXT,
    "subtotalPaisa" BIGINT NOT NULL,
    "totalPaisa" BIGINT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DigitalOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalOrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "planId" TEXT,
    "productNameEn" TEXT NOT NULL,
    "planName" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitPricePaisa" BIGINT NOT NULL,
    "lineTotalPaisa" BIGINT NOT NULL,
    "input" JSONB NOT NULL,
    "fulfillmentStatus" "DigitalFulfillmentStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "providerRef" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DigitalOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalDelivery" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "codeId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DigitalDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalOrderEvent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorRole" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "note" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DigitalOrderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DigitalProductType_code_key" ON "DigitalProductType"("code");

-- CreateIndex
CREATE INDEX "DigitalProductType_isActive_sortOrder_idx" ON "DigitalProductType"("isActive", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "DigitalProduct_slug_key" ON "DigitalProduct"("slug");

-- CreateIndex
CREATE INDEX "DigitalProduct_status_sortOrder_idx" ON "DigitalProduct"("status", "sortOrder");

-- CreateIndex
CREATE INDEX "DigitalProduct_typeId_status_idx" ON "DigitalProduct"("typeId", "status");

-- CreateIndex
CREATE INDEX "DigitalProduct_sellerId_status_idx" ON "DigitalProduct"("sellerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DigitalPlan_sku_key" ON "DigitalPlan"("sku");

-- CreateIndex
CREATE INDEX "DigitalPlan_productId_isActive_sortOrder_idx" ON "DigitalPlan"("productId", "isActive", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "DigitalSupplier_key_key" ON "DigitalSupplier"("key");

-- CreateIndex
CREATE INDEX "DigitalCode_productId_status_createdAt_idx" ON "DigitalCode"("productId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "DigitalCode_planId_status_idx" ON "DigitalCode"("planId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DigitalOrder_orderNumber_key" ON "DigitalOrder"("orderNumber");

-- CreateIndex
CREATE INDEX "DigitalOrder_userId_createdAt_idx" ON "DigitalOrder"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "DigitalOrder_status_createdAt_idx" ON "DigitalOrder"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DigitalOrder_userId_idempotencyKey_key" ON "DigitalOrder"("userId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "DigitalOrderItem_orderId_idx" ON "DigitalOrderItem"("orderId");

-- CreateIndex
CREATE INDEX "DigitalOrderItem_fulfillmentStatus_createdAt_idx" ON "DigitalOrderItem"("fulfillmentStatus", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DigitalDelivery_codeId_key" ON "DigitalDelivery"("codeId");

-- CreateIndex
CREATE INDEX "DigitalDelivery_orderId_createdAt_idx" ON "DigitalDelivery"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "DigitalDelivery_itemId_idx" ON "DigitalDelivery"("itemId");

-- CreateIndex
CREATE INDEX "DigitalOrderEvent_orderId_createdAt_idx" ON "DigitalOrderEvent"("orderId", "createdAt");

-- AddForeignKey
ALTER TABLE "DigitalProduct" ADD CONSTRAINT "DigitalProduct_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "DigitalProductType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalProduct" ADD CONSTRAINT "DigitalProduct_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalPlan" ADD CONSTRAINT "DigitalPlan_productId_fkey" FOREIGN KEY ("productId") REFERENCES "DigitalProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalCode" ADD CONSTRAINT "DigitalCode_productId_fkey" FOREIGN KEY ("productId") REFERENCES "DigitalProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalCode" ADD CONSTRAINT "DigitalCode_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DigitalPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalOrder" ADD CONSTRAINT "DigitalOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalOrderItem" ADD CONSTRAINT "DigitalOrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DigitalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalOrderItem" ADD CONSTRAINT "DigitalOrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "DigitalProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalOrderItem" ADD CONSTRAINT "DigitalOrderItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DigitalPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalDelivery" ADD CONSTRAINT "DigitalDelivery_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DigitalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalDelivery" ADD CONSTRAINT "DigitalDelivery_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "DigitalOrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalDelivery" ADD CONSTRAINT "DigitalDelivery_codeId_fkey" FOREIGN KEY ("codeId") REFERENCES "DigitalCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalOrderEvent" ADD CONSTRAINT "DigitalOrderEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DigitalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
