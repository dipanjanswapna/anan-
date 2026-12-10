-- A pre-order reservation becomes a real delivery order. The order carries the
-- shipping address and only the outstanding balance is collected as COD.

ALTER TABLE "Order" ADD COLUMN "codDuePaisa" BIGINT;

ALTER TABLE "PaymentAttempt" ADD COLUMN "preOrderAdvance" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "PreOrderPayment" ADD COLUMN "gatewayTranId" TEXT,
ADD COLUMN "gatewayBankTranId" TEXT;

ALTER TABLE "PreOrderRefund" ADD COLUMN "gatewayRefundRef" TEXT;

ALTER TABLE "PreOrderReservation" ADD COLUMN "addressSnapshot" JSONB,
ADD COLUMN "orderId" TEXT;

CREATE UNIQUE INDEX "PreOrderReservation_orderId_key" ON "PreOrderReservation"("orderId");

ALTER TABLE "PreOrderReservation" ADD CONSTRAINT "PreOrderReservation_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'PARTIALLY_PAID' BEFORE 'PAID';
