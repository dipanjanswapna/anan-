-- Personal-number mobile money (bKash, Nagad, Rocket, uPay).
--
-- There is no merchant API here: the buyer sends money to the platform's own
-- number, and the payment is verified from the Android SMS forwarder webhook
-- (PayTrace SxR / bKash Sync compatible) or from an Admin decision.
--
-- Purely additive: four new PaymentMethod values and three new tables. Existing
-- orders keep their current method and payment status.

-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'BKASH';
ALTER TYPE "PaymentMethod" ADD VALUE 'NAGAD';
ALTER TYPE "PaymentMethod" ADD VALUE 'ROCKET';
ALTER TYPE "PaymentMethod" ADD VALUE 'UPAY';

-- CreateEnum
CREATE TYPE "MfsPlatform" AS ENUM ('BKASH', 'NAGAD', 'ROCKET', 'UPAY');

-- CreateEnum
CREATE TYPE "MfsPaymentStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateTable
CREATE TABLE "MfsPaymentSetting" (
    "id" TEXT NOT NULL,
    "platform" "MfsPlatform" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "accountNumber" TEXT NOT NULL DEFAULT '',
    "accountName" TEXT NOT NULL DEFAULT '',
    "instructions" TEXT NOT NULL DEFAULT '',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MfsPaymentSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MfsPayment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" "MfsPlatform" NOT NULL,
    "senderNumber" TEXT NOT NULL,
    "trxId" TEXT NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "status" "MfsPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "note" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MfsPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MfsIncomingSms" (
    "id" TEXT NOT NULL,
    "platform" "MfsPlatform" NOT NULL,
    "trxId" TEXT NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "sender" TEXT NOT NULL,
    "rawMessage" TEXT,
    "matchedPaymentId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MfsIncomingSms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MfsPaymentSetting_platform_key" ON "MfsPaymentSetting"("platform");

-- CreateIndex
CREATE UNIQUE INDEX "MfsPayment_platform_trxId_key" ON "MfsPayment"("platform", "trxId");

-- CreateIndex
CREATE INDEX "MfsPayment_orderId_idx" ON "MfsPayment"("orderId");

-- CreateIndex
CREATE INDEX "MfsPayment_status_createdAt_idx" ON "MfsPayment"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MfsIncomingSms_platform_trxId_key" ON "MfsIncomingSms"("platform", "trxId");

-- CreateIndex
CREATE INDEX "MfsIncomingSms_receivedAt_idx" ON "MfsIncomingSms"("receivedAt");

-- AddForeignKey
ALTER TABLE "MfsPayment" ADD CONSTRAINT "MfsPayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
