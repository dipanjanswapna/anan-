CREATE TABLE "ProductSuspension" (
  "id"                 TEXT NOT NULL,
  "productId"          TEXT NOT NULL,
  "reason"             TEXT NOT NULL,
  "previousStatus"     TEXT NOT NULL,
  "suspendedByUserId"  TEXT,
  "suspendedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sellerResponse"     TEXT,
  "correctiveAction"   TEXT,
  "evidence"           TEXT,
  "internalNotes"      TEXT,
  "reinstatedAt"       TIMESTAMP(3),
  "reinstatedByUserId" TEXT,
  "reinstatementNote"  TEXT,

  CONSTRAINT "ProductSuspension_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductSuspension_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ProductSuspension_productId_suspendedAt_idx" ON "ProductSuspension"("productId", "suspendedAt");
