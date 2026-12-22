-- Allow several return requests over time for one seller order.
-- The old one-to-one unique index blocked a second request after a partial
-- return or a rejection. Keep an index for the per-order lookups.

DROP INDEX IF EXISTS "ReturnRequest_sellerOrderId_key";

CREATE INDEX IF NOT EXISTS "ReturnRequest_sellerOrderId_createdAt_idx"
  ON "ReturnRequest"("sellerOrderId", "createdAt");
