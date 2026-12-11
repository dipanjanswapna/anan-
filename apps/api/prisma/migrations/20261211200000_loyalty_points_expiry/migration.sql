-- Points earned on delivered orders expire 24 months after they are earned.
-- The sweep writes one POINT_EXPIRY ledger row per expired ORDER_EARN row.
ALTER TYPE "LoyaltyLedgerType" ADD VALUE IF NOT EXISTS 'POINT_EXPIRY';

-- The expiry sweep scans ORDER_EARN rows ordered by age.
CREATE INDEX "LoyaltyLedger_type_createdAt_idx" ON "LoyaltyLedger" ("type", "createdAt");
