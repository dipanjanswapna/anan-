-- Durable delivery claim/lease for digital order items.
--
-- `PROCESSING` used to be a dead end: the attempt counter was incremented and
-- the status set inside a transaction, the supplier was called outside it, and
-- nothing scanned `PROCESSING` again. A worker crash between those two steps
-- left a paid order undelivered forever. The claim columns make the in-flight
-- state observable and recoverable:
--   claimOwner     idempotency token of the worker holding the attempt
--   claimExpiresAt when the attempt may be considered abandoned
-- Both are nullable, so existing rows keep working and no data is rewritten.

ALTER TABLE "DigitalOrderItem" ADD COLUMN     "claimExpiresAt" TIMESTAMP(3),
ADD COLUMN     "claimOwner" TEXT;

-- The recovery sweep looks for expired claims by status and expiry time.
CREATE INDEX "DigitalOrderItem_fulfillmentStatus_claimExpiresAt_idx" ON "DigitalOrderItem"("fulfillmentStatus", "claimExpiresAt");
