-- Digital commerce: recurring subscriptions, finance ledger and refund records.

ALTER TABLE "DigitalOrder"
  ADD COLUMN "autoRenew" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "autoRenewConsentAt" TIMESTAMP(3);

ALTER TABLE "DigitalOrderItem"
  ADD COLUMN "unitCostPaisa" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "lineCostPaisa" BIGINT NOT NULL DEFAULT 0;

CREATE TYPE "DigitalSubscriptionStatus" AS ENUM ('ACTIVE', 'EXPIRING', 'CANCELLED', 'EXPIRED');
CREATE TYPE "DigitalRenewalStatus" AS ENUM ('PENDING', 'PAID', 'CANCELLED', 'FAILED');
CREATE TYPE "DigitalLedgerKind" AS ENUM ('SALE', 'REFUND', 'ADJUSTMENT');

CREATE TABLE "DigitalSubscription" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "orderItemId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "planId" TEXT,
  "status" "DigitalSubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
  "autoRenew" BOOLEAN NOT NULL DEFAULT false,
  "consentAt" TIMESTAMP(3),
  "startsAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "durationDays" INTEGER NOT NULL,
  "renewalPricePaisa" BIGINT NOT NULL,
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DigitalSubscription_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DigitalRenewal" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "status" "DigitalRenewalStatus" NOT NULL DEFAULT 'PENDING',
  "amountPaisa" BIGINT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "paymentReference" TEXT,
  "note" TEXT,
  "processedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DigitalRenewal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DigitalRefund" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "amountPaisa" BIGINT NOT NULL,
  "reason" TEXT,
  "actorUserId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'RECORDED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DigitalRefund_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DigitalLedgerEntry" (
  "id" TEXT NOT NULL,
  "dedupeKey" TEXT NOT NULL,
  "kind" "DigitalLedgerKind" NOT NULL,
  "orderId" TEXT,
  "refundId" TEXT,
  "amountPaisa" BIGINT NOT NULL,
  "costPaisa" BIGINT NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'BDT',
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DigitalLedgerEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DigitalSubscription_orderItemId_key" ON "DigitalSubscription"("orderItemId");
CREATE INDEX "DigitalSubscription_userId_status_idx" ON "DigitalSubscription"("userId", "status");
CREATE INDEX "DigitalSubscription_status_expiresAt_idx" ON "DigitalSubscription"("status", "expiresAt");
CREATE INDEX "DigitalRenewal_subscriptionId_createdAt_idx" ON "DigitalRenewal"("subscriptionId", "createdAt");
CREATE INDEX "DigitalRenewal_status_createdAt_idx" ON "DigitalRenewal"("status", "createdAt");
CREATE UNIQUE INDEX "DigitalRefund_orderId_key" ON "DigitalRefund"("orderId");
CREATE INDEX "DigitalRefund_createdAt_idx" ON "DigitalRefund"("createdAt");
CREATE UNIQUE INDEX "DigitalLedgerEntry_dedupeKey_key" ON "DigitalLedgerEntry"("dedupeKey");
CREATE INDEX "DigitalLedgerEntry_kind_createdAt_idx" ON "DigitalLedgerEntry"("kind", "createdAt");
CREATE INDEX "DigitalLedgerEntry_orderId_idx" ON "DigitalLedgerEntry"("orderId");

ALTER TABLE "DigitalSubscription" ADD CONSTRAINT "DigitalSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DigitalSubscription" ADD CONSTRAINT "DigitalSubscription_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DigitalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DigitalSubscription" ADD CONSTRAINT "DigitalSubscription_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "DigitalOrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DigitalSubscription" ADD CONSTRAINT "DigitalSubscription_productId_fkey" FOREIGN KEY ("productId") REFERENCES "DigitalProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DigitalSubscription" ADD CONSTRAINT "DigitalSubscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DigitalPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DigitalRenewal" ADD CONSTRAINT "DigitalRenewal_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "DigitalSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DigitalRefund" ADD CONSTRAINT "DigitalRefund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DigitalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DigitalLedgerEntry" ADD CONSTRAINT "DigitalLedgerEntry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DigitalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
