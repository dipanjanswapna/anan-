-- CreateEnum
CREATE TYPE "SellerLedgerKind" AS ENUM ('SALE', 'COMMISSION', 'REFUND', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "SellerPayoutStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PAID', 'REJECTED');

-- AlterTable
ALTER TABLE "SellerOrder" ADD COLUMN     "commissionRateBps" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "SellerLedgerEntry" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "sellerOrderId" TEXT,
    "payoutId" TEXT,
    "kind" "SellerLedgerKind" NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "description" TEXT NOT NULL,
    "availableAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SellerLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SellerPayout" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "status" "SellerPayoutStatus" NOT NULL DEFAULT 'REQUESTED',
    "amountPaisa" BIGINT NOT NULL,
    "method" TEXT NOT NULL,
    "accountReference" TEXT NOT NULL,
    "note" TEXT,
    "rejectionReason" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedByUserId" TEXT,
    "paidAt" TIMESTAMP(3),
    "payoutReference" TEXT,

    CONSTRAINT "SellerPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SellerLedgerEntry_sellerId_availableAt_idx" ON "SellerLedgerEntry"("sellerId", "availableAt");

-- CreateIndex
CREATE INDEX "SellerLedgerEntry_payoutId_idx" ON "SellerLedgerEntry"("payoutId");

-- CreateIndex
CREATE UNIQUE INDEX "SellerLedgerEntry_sellerOrderId_kind_key" ON "SellerLedgerEntry"("sellerOrderId", "kind");

-- CreateIndex
CREATE INDEX "SellerPayout_sellerId_status_requestedAt_idx" ON "SellerPayout"("sellerId", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "SellerPayout_status_requestedAt_idx" ON "SellerPayout"("status", "requestedAt");

-- AddForeignKey
ALTER TABLE "SellerLedgerEntry" ADD CONSTRAINT "SellerLedgerEntry_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SellerLedgerEntry" ADD CONSTRAINT "SellerLedgerEntry_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SellerLedgerEntry" ADD CONSTRAINT "SellerLedgerEntry_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "SellerPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SellerPayout" ADD CONSTRAINT "SellerPayout_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
