-- CreateTable
CREATE TABLE "RecoveryJob" (
    "id" TEXT NOT NULL,
    "jobKey" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 8,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseExpiresAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "relatedEntityType" TEXT,
    "relatedEntityId" TEXT,
    "incidentId" TEXT,
    "payload" JSONB,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "RecoveryJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RecoveryJob_jobKey_key" ON "RecoveryJob"("jobKey");

-- CreateIndex
CREATE INDEX "RecoveryJob_status_availableAt_idx" ON "RecoveryJob"("status", "availableAt");

-- CreateIndex
CREATE INDEX "RecoveryJob_operation_createdAt_idx" ON "RecoveryJob"("operation", "createdAt");

-- CreateIndex
CREATE INDEX "RecoveryJob_relatedEntityType_relatedEntityId_idx" ON "RecoveryJob"("relatedEntityType", "relatedEntityId");
