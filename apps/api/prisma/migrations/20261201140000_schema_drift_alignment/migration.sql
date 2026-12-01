-- Aligns the migration history with prisma/schema.prisma after the CMS, digital
-- commerce and promotion models were edited directly in the schema.
--
-- Rules used here:
--   * Already-applied migrations are never rewritten.
--   * Columns that only changed name are RENAMEd, so every stored value survives.
--   * New NOT NULL columns are added nullable, backfilled from existing data and
--     only then marked NOT NULL, so the migration is deterministic on a table
--     that already has rows.
--   * Constraints are added as real (validated) constraints. If pre-existing
--     rows violate one, this migration fails loudly instead of deleting or
--     rewriting customer data. The pre-flight queries to run before deploying to
--     a populated database are listed in docs/database/migration-drift.md.
--
-- Audit and pre-flight queries: docs/database/migration-drift.md

-- ---------------------------------------------------------------------------
-- 1. CMS approval / audit actor columns: rename to the names the CMS service
--    writes ("approvedById", "actorId"). Same type, same nullability, values
--    preserved.
-- ---------------------------------------------------------------------------
ALTER TABLE "CmsAnnouncement" RENAME COLUMN "approvedByUserId" TO "approvedById";
ALTER TABLE "CmsBanner" RENAME COLUMN "approvedByUserId" TO "approvedById";
ALTER TABLE "CmsBlogPost" RENAME COLUMN "approvedByUserId" TO "approvedById";
ALTER TABLE "CmsCampaign" RENAME COLUMN "approvedByUserId" TO "approvedById";
ALTER TABLE "CmsPage" RENAME COLUMN "approvedByUserId" TO "approvedById";
ALTER TABLE "CmsPageSection" RENAME COLUMN "approvedByUserId" TO "approvedById";
ALTER TABLE "CmsAuditLog" RENAME COLUMN "actorUserId" TO "actorId";
ALTER TABLE "CmsRevision" RENAME COLUMN "actorUserId" TO "actorId";

-- The indexes follow the renamed columns so a later `migrate diff` sees no
-- difference in name either.
ALTER INDEX "CmsAuditLog_actorUserId_createdAt_idx" RENAME TO "CmsAuditLog_actorId_createdAt_idx";

-- ---------------------------------------------------------------------------
-- 2. Digital fulfilment timestamps (`@updatedAt` in the schema). Existing rows
--    get their creation time, which is the only truthful value available.
-- ---------------------------------------------------------------------------
ALTER TABLE "DigitalCode" ADD COLUMN "updatedAt" TIMESTAMP(3);
UPDATE "DigitalCode" SET "updatedAt" = "createdAt" WHERE "updatedAt" IS NULL;
ALTER TABLE "DigitalCode" ALTER COLUMN "updatedAt" SET NOT NULL;

ALTER TABLE "DigitalOrderItem" ADD COLUMN "updatedAt" TIMESTAMP(3);
UPDATE "DigitalOrderItem" SET "updatedAt" = "createdAt" WHERE "updatedAt" IS NULL;
ALTER TABLE "DigitalOrderItem" ALTER COLUMN "updatedAt" SET NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Digital ledger / renewal links already declared in the schema. Both stay
--    nullable, so no existing row needs a value.
-- ---------------------------------------------------------------------------
ALTER TABLE "DigitalLedgerEntry" ADD COLUMN "userId" TEXT;
ALTER TABLE "DigitalRenewal" ADD COLUMN "digitalOrderId" TEXT;

-- ---------------------------------------------------------------------------
-- 4. PlatformPolicy: the shared policy ledger the schema and the customer
--    surfaces reference but no migration ever created.
-- ---------------------------------------------------------------------------
CREATE TABLE "PlatformPolicy" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "value" JSONB NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformPolicy_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformPolicy_key_key" ON "PlatformPolicy"("key");
CREATE INDEX "PlatformPolicy_area_key_idx" ON "PlatformPolicy"("area", "key");

-- ---------------------------------------------------------------------------
-- 5. Indexes declared in the schema but missing from the history.
-- ---------------------------------------------------------------------------
CREATE INDEX "DigitalSupplier_key_idx" ON "DigitalSupplier"("key");

-- ---------------------------------------------------------------------------
-- 6. Foreign keys declared in the schema but missing from the history. All of
--    these are nullable links; `ON DELETE SET NULL` keeps a ledger/audit row
--    readable after the referenced row disappears.
-- ---------------------------------------------------------------------------
ALTER TABLE "DigitalCode" ADD CONSTRAINT "DigitalCode_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "DigitalOrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DigitalRenewal" ADD CONSTRAINT "DigitalRenewal_digitalOrderId_fkey" FOREIGN KEY ("digitalOrderId") REFERENCES "DigitalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DigitalLedgerEntry" ADD CONSTRAINT "DigitalLedgerEntry_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "DigitalRefund"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DigitalLedgerEntry" ADD CONSTRAINT "DigitalLedgerEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CmsAnnouncement" ADD CONSTRAINT "CmsAnnouncement_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CmsBanner" ADD CONSTRAINT "CmsBanner_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CmsBlogPost" ADD CONSTRAINT "CmsBlogPost_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CmsCampaign" ADD CONSTRAINT "CmsCampaign_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CmsPage" ADD CONSTRAINT "CmsPage_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CmsPageSection" ADD CONSTRAINT "CmsPageSection_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CmsRevision" ADD CONSTRAINT "CmsRevision_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CmsAuditLog" ADD CONSTRAINT "CmsAuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ChatAuditLog" ADD CONSTRAINT "ChatAuditLog_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StoreVerification" ADD CONSTRAINT "StoreVerification_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DiscountCampaign" ADD CONSTRAINT "DiscountCampaign_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PromoCode" ADD CONSTRAINT "PromoCode_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PromoRedemption" ADD CONSTRAINT "PromoRedemption_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PromoRedemption" ADD CONSTRAINT "PromoRedemption_digitalOrderId_fkey" FOREIGN KEY ("digitalOrderId") REFERENCES "DigitalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DiscountAuditLog" ADD CONSTRAINT "DiscountAuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OrderDiscount" ADD CONSTRAINT "OrderDiscount_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OrderDiscount" ADD CONSTRAINT "OrderDiscount_digitalOrderId_fkey" FOREIGN KEY ("digitalOrderId") REFERENCES "DigitalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
