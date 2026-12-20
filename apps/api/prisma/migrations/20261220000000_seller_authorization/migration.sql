-- Seller Authorization: roles, permissions, staff membership and audit.
-- Append-only; never edit prior migrations.

CREATE TABLE "SellerRole" (
  "id"          TEXT NOT NULL,
  "key"         TEXT NOT NULL,
  "name"        TEXT NOT NULL,
  "description" TEXT,
  "isSystem"    BOOLEAN NOT NULL DEFAULT true,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SellerRole_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SellerRole_key_key" ON "SellerRole"("key");

CREATE TABLE "SellerPermission" (
  "id"          TEXT NOT NULL,
  "key"         TEXT NOT NULL,
  "description" TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SellerPermission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SellerPermission_key_key" ON "SellerPermission"("key");

CREATE TABLE "SellerRolePermission" (
  "roleId"       TEXT NOT NULL,
  "permissionId" TEXT NOT NULL,
  CONSTRAINT "SellerRolePermission_pkey" PRIMARY KEY ("roleId", "permissionId")
);

ALTER TABLE "SellerRolePermission"
  ADD CONSTRAINT "SellerRolePermission_roleId_fkey"
  FOREIGN KEY ("roleId") REFERENCES "SellerRole"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SellerRolePermission"
  ADD CONSTRAINT "SellerRolePermission_permissionId_fkey"
  FOREIGN KEY ("permissionId") REFERENCES "SellerPermission"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SellerStaff" (
  "id"              TEXT NOT NULL,
  "storeId"         TEXT NOT NULL,
  "userId"          TEXT NOT NULL,
  "roleId"          TEXT NOT NULL,
  "status"          TEXT NOT NULL DEFAULT 'ACTIVE',
  "invitedByUserId" TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SellerStaff_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SellerStaff_storeId_userId_key" ON "SellerStaff"("storeId", "userId");
CREATE INDEX "SellerStaff_storeId_idx" ON "SellerStaff"("storeId");
CREATE INDEX "SellerStaff_userId_idx" ON "SellerStaff"("userId");

ALTER TABLE "SellerStaff"
  ADD CONSTRAINT "SellerStaff_roleId_fkey"
  FOREIGN KEY ("roleId") REFERENCES "SellerRole"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SellerStaffPermission" (
  "staffId"      TEXT NOT NULL,
  "permissionId" TEXT NOT NULL,
  "granted"      BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "SellerStaffPermission_pkey" PRIMARY KEY ("staffId", "permissionId")
);

ALTER TABLE "SellerStaffPermission"
  ADD CONSTRAINT "SellerStaffPermission_staffId_fkey"
  FOREIGN KEY ("staffId") REFERENCES "SellerStaff"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SellerStaffPermission"
  ADD CONSTRAINT "SellerStaffPermission_permissionId_fkey"
  FOREIGN KEY ("permissionId") REFERENCES "SellerPermission"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SellerAuthorizationAudit" (
  "id"           TEXT NOT NULL,
  "actorId"      TEXT,
  "actorType"    TEXT NOT NULL,
  "storeId"      TEXT,
  "eventType"    TEXT NOT NULL,
  "resourceType" TEXT,
  "resourceId"   TEXT,
  "outcome"      TEXT NOT NULL,
  "metadata"     JSONB,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SellerAuthorizationAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SellerAuthorizationAudit_storeId_createdAt_idx"
  ON "SellerAuthorizationAudit"("storeId", "createdAt");
CREATE INDEX "SellerAuthorizationAudit_actorId_createdAt_idx"
  ON "SellerAuthorizationAudit"("actorId", "createdAt");