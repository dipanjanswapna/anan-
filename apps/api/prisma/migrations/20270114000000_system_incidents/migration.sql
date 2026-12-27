-- System incidents and auditable incident actions for the failure platform.
CREATE TABLE "SystemIncident" (
    "id" TEXT NOT NULL,
    "incidentKey" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "errorCode" TEXT,
    "sanitizedMessage" TEXT,
    "subsystem" TEXT,
    "relatedEntityType" TEXT,
    "relatedEntityId" TEXT,
    "orderId" TEXT,
    "paymentId" TEXT,
    "shipmentId" TEXT,
    "sellerId" TEXT,
    "customerId" TEXT,
    "provider" TEXT,
    "financialExposure" BOOLEAN NOT NULL DEFAULT false,
    "recoveryPolicy" TEXT,
    "recoveryState" TEXT NOT NULL DEFAULT 'NONE',
    "attemptCount" INTEGER NOT NULL DEFAULT 1,
    "firstOccurrenceAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastOccurrenceAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "escalationRequired" BOOLEAN NOT NULL DEFAULT false,
    "resolutionEvidence" JSONB,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemIncident_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SystemIncident_incidentKey_key" ON "SystemIncident"("incidentKey");
CREATE INDEX "SystemIncident_status_severity_createdAt_idx" ON "SystemIncident"("status", "severity", "createdAt");
CREATE INDEX "SystemIncident_category_createdAt_idx" ON "SystemIncident"("category", "createdAt");
CREATE INDEX "SystemIncident_relatedEntityType_relatedEntityId_idx" ON "SystemIncident"("relatedEntityType", "relatedEntityId");
CREATE INDEX "SystemIncident_orderId_idx" ON "SystemIncident"("orderId");
CREATE INDEX "SystemIncident_recoveryState_updatedAt_idx" ON "SystemIncident"("recoveryState", "updatedAt");

CREATE TABLE "IncidentAction" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IncidentAction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "IncidentAction_incidentId_createdAt_idx" ON "IncidentAction"("incidentId", "createdAt");

ALTER TABLE "IncidentAction"
  ADD CONSTRAINT "IncidentAction_incidentId_fkey"
  FOREIGN KEY ("incidentId") REFERENCES "SystemIncident"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
