-- Reconciliation: schema.prisma gained User.mfaSecret / User.mfaEnabled
-- (2026-12-13 security increment) without a migration, and the Meta ads
-- migration created a unique index on MetaAdAccount(sellerId, adAccountRef)
-- that the current datamodel does not declare. The datamodel is unchanged by
-- this migration: the MFA columns are added, and the undeclared unique index
-- is dropped. Dropping it is safe because no code path relies on it (the
-- service resolves duplicates with findFirst and updates by id), and because
-- PostgreSQL treats NULL sellerId values as distinct, so the index never
-- enforced uniqueness for company accounts anyway.
-- Generated from the reviewed diff:
--   prisma migrate diff --from-url $DATABASE_URL --to-schema-datamodel prisma/schema.prisma --script

-- DropIndex
DROP INDEX "MetaAdAccount_sellerId_adAccountRef_key";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mfaSecret" TEXT;
