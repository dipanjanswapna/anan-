-- R2: RedX central account store registry. Append-only: reuses the existing
-- CourierAccount and CourierApiHealthLog tables; adds only RedxStore.

-- CreateTable
CREATE TABLE "RedxStore" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "areaName" TEXT,
    "areaId" INTEGER,
    "phone" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RedxStore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RedxStore_accountId_storeId_key" ON "RedxStore"("accountId", "storeId");

-- CreateIndex
CREATE INDEX "RedxStore_accountId_idx" ON "RedxStore"("accountId");

-- AddForeignKey
ALTER TABLE "RedxStore" ADD CONSTRAINT "RedxStore_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CourierAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
