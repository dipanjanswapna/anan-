-- One REFUND row per seller order forced a second partial refund to be
-- silently skipped, so the seller was never debited for it. The unique key
-- becomes (sellerOrderId, kind, reference): SALE/COMMISSION use the fixed
-- reference 'delivery', and each refund/reversal carries its own reference.
ALTER TABLE "SellerLedgerEntry" ADD COLUMN "reference" TEXT NOT NULL DEFAULT '';

DROP INDEX "SellerLedgerEntry_sellerOrderId_kind_key";

CREATE UNIQUE INDEX "SellerLedgerEntry_sellerOrderId_kind_reference_key"
  ON "SellerLedgerEntry"("sellerOrderId", "kind", "reference");
