-- Delivery permission engine and seller courier account approval (Phase 2).
--
-- Adds the Admin policy rows that decide whether sellers may use their own
-- courier credentials, plus the approval state and immutable review history of
-- each seller courier account.
--
-- Existing seller accounts keep working: every account whose connection test
-- had already passed becomes APPROVED, with one history row that says it was
-- grandfathered. All others start PENDING, so they cannot book until an Admin
-- reviews them. Seller-owned credentials default to OFF at the global level and
-- the ANAN central fallback stays ON, which keeps current booking behaviour.

-- CreateEnum
CREATE TYPE "CourierPermissionScope" AS ENUM ('GLOBAL', 'PROVIDER', 'SELLER');

-- CreateEnum
CREATE TYPE "CourierAccountApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "CourierAccountApprovalAction" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'CORRECTION_REQUESTED', 'SUSPENDED', 'REVOKED');

-- CreateTable
CREATE TABLE "CourierPermission" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "scope" "CourierPermissionScope" NOT NULL,
    "provider" "CourierProvider",
    "sellerId" TEXT,
    "allowSellerOwnCredentials" BOOLEAN,
    "allowSellerCourierConnection" BOOLEAN,
    "requireAdminApproval" BOOLEAN,
    "allowAutoApproval" BOOLEAN,
    "allowSellerDisconnect" BOOLEAN,
    "allowSellerSwitching" BOOLEAN,
    "allowCentralFallback" BOOLEAN,
    "allowSellerBulkBooking" BOOLEAN,
    "allowedProviders" TEXT NOT NULL DEFAULT '',
    "dailyShipmentLimit" INTEGER,
    "note" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourierPermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourierAccountApproval" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "action" "CourierAccountApprovalAction" NOT NULL,
    "actorUserId" TEXT,
    "actorRole" TEXT NOT NULL,
    "note" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierAccountApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CourierPermission_key_key" ON "CourierPermission"("key");

-- CreateIndex
CREATE INDEX "CourierPermission_scope_idx" ON "CourierPermission"("scope");

-- CreateIndex
CREATE INDEX "CourierPermission_sellerId_idx" ON "CourierPermission"("sellerId");

-- CreateIndex
CREATE INDEX "CourierPermission_provider_idx" ON "CourierPermission"("provider");

-- CreateIndex
CREATE INDEX "CourierAccountApproval_accountId_createdAt_idx" ON "CourierAccountApproval"("accountId", "createdAt");

-- AddForeignKey
ALTER TABLE "CourierPermission" ADD CONSTRAINT "CourierPermission_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourierAccountApproval" ADD CONSTRAINT "CourierAccountApproval_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "SellerCourierAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: approval state on seller courier accounts
ALTER TABLE "SellerCourierAccount"
    ADD COLUMN "approvalStatus" "CourierAccountApprovalStatus" NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "submittedAt" TIMESTAMP(3),
    ADD COLUMN "approvedAt" TIMESTAMP(3),
    ADD COLUMN "approvedByUserId" TEXT,
    ADD COLUMN "reviewNote" TEXT,
    ADD COLUMN "suspendedAt" TIMESTAMP(3);

-- Which kind of account booked a parcel (SELLER or CENTRAL). Null on old rows:
-- an unrecorded type is never guessed.
ALTER TABLE "CourierShipment" ADD COLUMN "accountType" TEXT;

-- Backfill: an account that was already connected keeps working.
UPDATE "SellerCourierAccount"
SET "approvalStatus" = 'APPROVED',
    "approvedAt" = COALESCE("lastTestedAt", CURRENT_TIMESTAMP),
    "submittedAt" = COALESCE("submittedAt", "createdAt"),
    "reviewNote" = 'Grandfathered at migration 20261228000000: the connection test had already passed.'
WHERE "connectionStatus" = 'CONNECTED';

UPDATE "SellerCourierAccount"
SET "submittedAt" = "createdAt"
WHERE "submittedAt" IS NULL;

-- Immutable history for the grandfathered rows.
INSERT INTO "CourierAccountApproval" ("id", "accountId", "action", "actorUserId", "actorRole", "note", "metadata", "createdAt")
SELECT
    'grandfather_' || "id",
    "id",
    'APPROVED',
    NULL,
    'SYSTEM',
    'Grandfathered at migration 20261228000000: the connection test had already passed.',
    jsonb_build_object('migration', '20261228000000_courier_permissions_and_approval'),
    COALESCE("lastTestedAt", CURRENT_TIMESTAMP)
FROM "SellerCourierAccount"
WHERE "connectionStatus" = 'CONNECTED';

-- Default global policy: seller-owned credentials OFF, approval required,
-- central fallback ON. Admin turns the seller switches on deliberately.
INSERT INTO "CourierPermission" (
    "id", "key", "scope", "provider", "sellerId",
    "allowSellerOwnCredentials", "allowSellerCourierConnection", "requireAdminApproval",
    "allowAutoApproval", "allowSellerDisconnect", "allowSellerSwitching",
    "allowCentralFallback", "allowSellerBulkBooking",
    "allowedProviders", "dailyShipmentLimit", "note", "updatedByUserId", "createdAt", "updatedAt"
) VALUES (
    'courier_permission_global', 'GLOBAL', 'GLOBAL', NULL, NULL,
    FALSE, FALSE, TRUE,
    FALSE, FALSE, FALSE,
    TRUE, FALSE,
    '', NULL, 'Default policy at migration 20261228000000.', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
);

-- Provider-wise switch for seller-owned credentials: off for every provider.
INSERT INTO "CourierPermission" (
    "id", "key", "scope", "provider", "sellerId",
    "allowSellerOwnCredentials",
    "allowedProviders", "dailyShipmentLimit", "note", "updatedByUserId", "createdAt", "updatedAt"
) VALUES
    ('courier_permission_provider_steadfast', 'PROVIDER:STEADFAST', 'PROVIDER', 'STEADFAST', NULL, FALSE, '', NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('courier_permission_provider_pathao', 'PROVIDER:PATHAO', 'PROVIDER', 'PATHAO', NULL, FALSE, '', NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('courier_permission_provider_redx', 'PROVIDER:REDX', 'PROVIDER', 'REDX', NULL, FALSE, '', NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('courier_permission_provider_carrybee', 'PROVIDER:CARRYBEE', 'PROVIDER', 'CARRYBEE', NULL, FALSE, '', NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('courier_permission_provider_paperfly', 'PROVIDER:PAPERFLY', 'PROVIDER', 'PAPERFLY', NULL, FALSE, '', NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('courier_permission_provider_ecourier', 'PROVIDER:ECOURIER', 'PROVIDER', 'ECOURIER', NULL, FALSE, '', NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
