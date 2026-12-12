-- Gateway refund ledger: one row per provider refund attempt.
-- SSLCommerz (bank-tran refe_id) and bKash merchant (trx) keep their own
-- identity; the money rules are shared (cap at the paid attempt, one
-- stable client reference reused on every retry).

CREATE TYPE "GatewayRefundStatus" AS ENUM ('INITIATED', 'ACCEPTED', 'COMPLETED', 'FAILED', 'VERIFY_FAILED', 'REVIEW_REQUIRED');

CREATE TYPE "GatewayRefundProvider" AS ENUM ('SSLCOMMERZ', 'BKASH');

CREATE TABLE "GatewayRefund" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "reservationId" TEXT,
    "returnRequestId" TEXT,
    "attemptId" TEXT NOT NULL,
    "provider" "GatewayRefundProvider" NOT NULL,
    "status" "GatewayRefundStatus" NOT NULL DEFAULT 'INITIATED',
    "amountPaisa" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BDT',
    "clientReference" TEXT NOT NULL,
    "providerRefundId" TEXT,
    "failureReason" TEXT,
    "requestedByUserId" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GatewayRefund_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GatewayRefund_clientReference_key" ON "GatewayRefund"("clientReference");
CREATE INDEX "GatewayRefund_orderId_createdAt_idx" ON "GatewayRefund"("orderId", "createdAt");
CREATE INDEX "GatewayRefund_returnRequestId_idx" ON "GatewayRefund"("returnRequestId");
CREATE INDEX "GatewayRefund_reservationId_idx" ON "GatewayRefund"("reservationId");
CREATE INDEX "GatewayRefund_status_createdAt_idx" ON "GatewayRefund"("status", "createdAt");

ALTER TABLE "GatewayRefund" ADD CONSTRAINT "GatewayRefund_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
