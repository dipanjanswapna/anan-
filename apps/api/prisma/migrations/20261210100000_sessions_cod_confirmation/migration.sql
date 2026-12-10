-- Session tracking: the device and address first seen on a session, plus the
-- address of the most recent request.
ALTER TABLE "CustomerSession" ADD COLUMN "userAgent" TEXT;
ALTER TABLE "CustomerSession" ADD COLUMN "ipAddress" TEXT;
ALTER TABLE "CustomerSession" ADD COLUMN "lastUsedIp" TEXT;

-- Cash-on-delivery confirmation step before seller acceptance.
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'PENDING_ADMIN_CONFIRMATION';
ALTER TYPE "SellerOrderStatus" ADD VALUE IF NOT EXISTS 'AWAITING_ADMIN_CONFIRMATION';

ALTER TABLE "Order" ADD COLUMN "codConfirmedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "codConfirmedByUserId" TEXT;
ALTER TABLE "Order" ADD COLUMN "codDeclinedReason" TEXT;
