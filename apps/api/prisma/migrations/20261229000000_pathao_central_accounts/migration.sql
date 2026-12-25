-- Phase 4: ANAN central Pathao account, token lifecycle, provider stores and
-- API health. Append-only: nothing above is edited, and no existing table or
-- data is changed.

-- CreateTable
CREATE TABLE "CourierAccount" (
    "id" TEXT NOT NULL,
    "provider" "CourierProvider" NOT NULL,
    "name" TEXT NOT NULL,
    "isCentral" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "environment" TEXT NOT NULL DEFAULT 'production',
    "credentialsEncrypted" TEXT NOT NULL DEFAULT '',
    "encryptedFields" TEXT NOT NULL DEFAULT '',
    "lastTestedAt" TIMESTAMP(3),
    "lastTestError" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourierAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PathaoToken" (
    "id" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL,
    "accountId" TEXT,
    "accessTokenEncrypted" TEXT NOT NULL DEFAULT '',
    "refreshTokenEncrypted" TEXT NOT NULL DEFAULT '',
    "expiresAt" TIMESTAMP(3),
    "refreshExpiresAt" TIMESTAMP(3),
    "lastRefreshedAt" TIMESTAMP(3),
    "lastFailedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PathaoToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PathaoStore" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "cityId" INTEGER,
    "zoneId" INTEGER,
    "hubId" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "isDefaultStore" BOOLEAN NOT NULL DEFAULT false,
    "isDefaultReturnStore" BOOLEAN NOT NULL DEFAULT false,
    "approvalState" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "approvedEvidenceAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PathaoStore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourierApiHealthLog" (
    "id" TEXT NOT NULL,
    "provider" "CourierProvider" NOT NULL,
    "action" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "statusCode" INTEGER,
    "latencyMs" INTEGER,
    "errorCode" TEXT,
    "message" TEXT,
    "accountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierApiHealthLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CourierAccount_provider_isCentral_key" ON "CourierAccount"("provider", "isCentral");

-- CreateIndex
CREATE UNIQUE INDEX "PathaoToken_accountKey_key" ON "PathaoToken"("accountKey");

-- CreateIndex
CREATE INDEX "PathaoToken_expiresAt_idx" ON "PathaoToken"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "PathaoStore_accountId_storeId_key" ON "PathaoStore"("accountId", "storeId");

-- CreateIndex
CREATE INDEX "PathaoStore_accountId_approvalState_idx" ON "PathaoStore"("accountId", "approvalState");

-- CreateIndex
CREATE INDEX "CourierApiHealthLog_provider_createdAt_idx" ON "CourierApiHealthLog"("provider", "createdAt");

-- CreateIndex
CREATE INDEX "CourierApiHealthLog_accountId_createdAt_idx" ON "CourierApiHealthLog"("accountId", "createdAt");

-- AddForeignKey
ALTER TABLE "PathaoToken" ADD CONSTRAINT "PathaoToken_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CourierAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PathaoStore" ADD CONSTRAINT "PathaoStore_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CourierAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourierApiHealthLog" ADD CONSTRAINT "CourierApiHealthLog_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CourierAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
