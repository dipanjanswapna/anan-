-- Marks the platform owner so ordinary administrators cannot create or remove
-- other administrators. Defaults to false: no existing account gains power.
ALTER TABLE "User" ADD COLUMN "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false;
