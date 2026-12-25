-- Append-only audit for customer delivery address create/update/delete.
CREATE TABLE "CustomerAddressAudit" (
  "id" TEXT NOT NULL,
  "addressId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "changedFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "snapshot" JSONB,
  "actorRole" TEXT NOT NULL DEFAULT 'CUSTOMER',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerAddressAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomerAddressAudit_addressId_createdAt_idx" ON "CustomerAddressAudit"("addressId", "createdAt");
CREATE INDEX "CustomerAddressAudit_customerId_createdAt_idx" ON "CustomerAddressAudit"("customerId", "createdAt");
