CREATE TABLE "AdminToolRun" (
  "id"             TEXT NOT NULL,
  "tool"           TEXT NOT NULL,
  "productId"      TEXT,
  "adminUserId"    TEXT,
  "jobId"          TEXT,
  "serviceVersion" TEXT,
  "modelVersion"   TEXT,
  "analyzedAt"     TIMESTAMP(3),
  "latencyMs"      INTEGER,
  "status"         TEXT NOT NULL DEFAULT 'SUCCESS',
  "result"         JSONB,
  "error"          TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AdminToolRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminToolRun_productId_tool_createdAt_idx" ON "AdminToolRun"("productId", "tool", "createdAt");
CREATE INDEX "AdminToolRun_tool_createdAt_idx" ON "AdminToolRun"("tool", "createdAt");
CREATE INDEX "AdminToolRun_adminUserId_createdAt_idx" ON "AdminToolRun"("adminUserId", "createdAt");
CREATE INDEX "AdminToolRun_jobId_idx" ON "AdminToolRun"("jobId");
