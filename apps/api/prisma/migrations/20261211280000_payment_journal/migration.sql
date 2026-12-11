-- Append-only payment proof journal: one row per money movement, unique key per
-- posting so a retry never duplicates money.
CREATE TABLE "PaymentJournalEntry" (
    "id" TEXT NOT NULL,
    "entryKey" TEXT NOT NULL,
    "orderId" TEXT,
    "sellerOrderId" TEXT,
    "kind" TEXT NOT NULL,
    "fromAccount" TEXT NOT NULL,
    "toAccount" TEXT NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentJournalEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentJournalEntry_entryKey_key" ON "PaymentJournalEntry"("entryKey");
CREATE INDEX "PaymentJournalEntry_orderId_createdAt_idx" ON "PaymentJournalEntry"("orderId", "createdAt");
CREATE INDEX "PaymentJournalEntry_sellerOrderId_createdAt_idx" ON "PaymentJournalEntry"("sellerOrderId", "createdAt");
CREATE INDEX "PaymentJournalEntry_kind_createdAt_idx" ON "PaymentJournalEntry"("kind", "createdAt");
