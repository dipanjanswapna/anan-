-- Seller Authorization: roles, permissions, staff membership and audit.
-- Append-only; never edit prior migrations.

CREATE TABLE IF NOT EXISTS "SellerRole" (
  "id"          TEXT PRIMARY KEY,
  "key"         TEXT NOT NULL UNIQUE,
  "name"        TEXT NOT NULL,
  "description" TEXT,
  "isSystem"    BOOLEAN NOT NULL DEFAULT true,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "SellerPermission" (
  "id"          TEXT PRIMARY KEY,
  "key"         TEXT NOT NULL UNIQUE,
  "description" TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "SellerRolePermission" (
  "roleId"       TEXT NOT NULL REFERENCES "SellerRole"("id") ON DELETE CASCADE,
  "permissionId" TEXT NOT NULL REFERENCES "SellerPermission"("id") ON DELETE CASCADE,
  PRIMARY KEY ("roleId", "permissionId")
);

CREATE TABLE IF NOT EXISTS "SellerStaff" (
  "id"        TEXT PRIMARY KEY,
  "storeId"   TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "roleId"    TEXT NOT NULL REFERENCES "SellerRole"("id") ON DELETE RESTRICT,
  "status"    TEXT NOT NULL DEFAULT 'ACTIVE',
  "invitedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("storeId", "userId")
);

CREATE INDEX IF NOT EXISTS "SellerStaff_storeId_idx" ON "SellerStaff"("storeId");
CREATE INDEX IF NOT EXISTS "SellerStaff_userId_idx" ON "SellerStaff"("userId");

CREATE TABLE IF NOT EXISTS "SellerStaffPermission" (
  "staffId"      TEXT NOT NULL REFERENCES "SellerStaff"("id") ON DELETE CASCADE,
  "permissionId" TEXT NOT NULL REFERENCES "SellerPermission"("id") ON DELETE CASCADE,
  "granted"      BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY ("staffId", "permissionId")
);

CREATE TABLE IF NOT EXISTS "SellerAuthorizationAudit" (
  "id"          TEXT PRIMARY KEY,
  "actorId"     TEXT,
  "actorType"   TEXT NOT NULL,
  "storeId"     TEXT,
  "eventType"   TEXT NOT NULL,
  "resourceType" TEXT,
  "resourceId"  TEXT,
  "outcome"     TEXT NOT NULL,
  "metadata"    JSONB,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "SellerAuthorizationAudit_storeId_createdAt_idx"
  ON "SellerAuthorizationAudit"("storeId", "createdAt");
CREATE INDEX IF NOT EXISTS "SellerAuthorizationAudit_actorId_createdAt_idx"
  ON "SellerAuthorizationAudit"("actorId", "createdAt");