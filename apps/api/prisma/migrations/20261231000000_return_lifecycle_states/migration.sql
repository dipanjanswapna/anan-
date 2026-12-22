-- Expand the return request lifecycle with pickup, inspection, evidence and
-- dispute states. Existing states (REQUESTED, APPROVED, REJECTED,
-- ITEM_RECEIVED, REFUNDED) stay valid so older rows keep working.

ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'UNDER_REVIEW';
ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'PICKUP_SCHEDULED';
ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'PICKED_UP';
ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'RETURNED';
ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'INSPECTED';
ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'REFUND_PROCESSING';
ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'DISPUTED';
ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- Evidence and customer description.
ALTER TABLE "ReturnRequest"
  ADD COLUMN IF NOT EXISTS "evidenceUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "customerDescription" TEXT,
  ADD COLUMN IF NOT EXISTS "pickupScheduledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "pickedUpAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "returnedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "inspectedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "inspectionNote" TEXT,
  ADD COLUMN IF NOT EXISTS "inspectionResult" TEXT,
  ADD COLUMN IF NOT EXISTS "disputeReason" TEXT,
  ADD COLUMN IF NOT EXISTS "disputeOpenedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "ReturnRequest_status_createdAt_idx"
  ON "ReturnRequest"("status", "createdAt");