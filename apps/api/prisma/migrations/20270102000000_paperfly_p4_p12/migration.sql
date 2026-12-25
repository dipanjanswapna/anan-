-- Paperfly P4-P12: webhook inbox fields, COD account type, remittance evidence.
ALTER TABLE "CourierWebhookEvent"
  ADD COLUMN "eventName" TEXT,
  ADD COLUMN "processedAt" TIMESTAMP(3),
  ADD COLUMN "error" TEXT;

ALTER TABLE "CodSettlement"
  ADD COLUMN "accountType" TEXT;

CREATE TABLE "PaperflyRemittance" (
  "id" TEXT NOT NULL,
  "accountType" TEXT NOT NULL,
  "paymentReference" TEXT NOT NULL,
  "amountPaisa" BIGINT NOT NULL,
  "paidAt" TIMESTAMP(3) NOT NULL,
  "note" TEXT,
  "recordedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaperflyRemittance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaperflyRemittance_paymentReference_key" ON "PaperflyRemittance"("paymentReference");
CREATE INDEX "PaperflyRemittance_accountType_paidAt_idx" ON "PaperflyRemittance"("accountType", "paidAt");
