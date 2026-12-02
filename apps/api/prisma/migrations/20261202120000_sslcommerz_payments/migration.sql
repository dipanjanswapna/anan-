-- SSLCommerz hosted checkout (sandbox-first) payment records.
--
-- Purely additive: one new value on the existing PaymentMethod enum and two new
-- tables. No existing order, cart or ledger column is rewritten, so the COD path
-- keeps its current defaults and a rollback only has to drop the new objects.
--
-- `PaymentAttempt.tranId` is the value sent to SSLCommerz as `tran_id` and is
-- unique, so a callback can never be matched to two orders. `amountPaisa` is the
-- trusted server-side amount; the provider decimal is only produced at the
-- boundary. `PaymentNotification.fingerprint` is a hash of the identifying
-- callback fields, which makes a repeated IPN delivery a no-op at the database
-- level instead of a second fulfilment.

-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'SSLCOMMERZ';

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('SSLCOMMERZ');

-- CreateEnum
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('INITIATED', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED', 'REVIEW_REQUIRED');

-- CreateEnum
CREATE TYPE "PaymentNotificationState" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateTable
CREATE TABLE "PaymentAttempt" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "PaymentProvider" NOT NULL DEFAULT 'SSLCOMMERZ',
    "status" "PaymentAttemptStatus" NOT NULL DEFAULT 'INITIATED',
    "currency" TEXT NOT NULL DEFAULT 'BDT',
    "amountPaisa" BIGINT NOT NULL,
    "tranId" TEXT NOT NULL,
    "sessionKey" TEXT,
    "gatewayUrl" TEXT,
    "valId" TEXT,
    "bankTranId" TEXT,
    "cardBrand" TEXT,
    "riskLevel" INTEGER,
    "failureReason" TEXT,
    "paidAt" TIMESTAMP(3),
    "validatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentNotification" (
    "id" TEXT NOT NULL,
    "provider" "PaymentProvider" NOT NULL DEFAULT 'SSLCOMMERZ',
    "fingerprint" TEXT NOT NULL,
    "tranId" TEXT NOT NULL,
    "attemptId" TEXT,
    "status" TEXT NOT NULL,
    "valId" TEXT,
    "state" "PaymentNotificationState" NOT NULL DEFAULT 'RECEIVED',
    "payload" JSONB NOT NULL,
    "failure" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_tranId_key" ON "PaymentAttempt"("tranId");

-- CreateIndex
CREATE INDEX "PaymentAttempt_orderId_idx" ON "PaymentAttempt"("orderId");

-- CreateIndex
CREATE INDEX "PaymentAttempt_status_createdAt_idx" ON "PaymentAttempt"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentNotification_fingerprint_key" ON "PaymentNotification"("fingerprint");

-- CreateIndex
CREATE INDEX "PaymentNotification_tranId_idx" ON "PaymentNotification"("tranId");

-- AddForeignKey
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentNotification" ADD CONSTRAINT "PaymentNotification_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;
