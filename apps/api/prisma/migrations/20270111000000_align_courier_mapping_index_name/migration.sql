-- PostgreSQL truncates identifiers to 63 characters. The migration
-- 20261231000000_address_mapping_phase2 asked for a 67-character unique index
-- name, so the live index is stored as the first 63 characters
-- (CourierLocationMapping_provider_level_ananGeoId_providerStoreId).
-- Prisma expects a 63-character name that keeps the `_key` suffix
-- (CourierLocationMapping_provider_level_ananGeoId_providerSto_key).
-- Rename the existing index so replaying every migration matches schema.prisma.
-- The DO block is safe on a database that already has Prisma's name.
DO $$
BEGIN
  IF to_regclass('"CourierLocationMapping_provider_level_ananGeoId_providerStoreId"') IS NOT NULL
     AND to_regclass('"CourierLocationMapping_provider_level_ananGeoId_providerSto_key"') IS NULL THEN
    ALTER INDEX "CourierLocationMapping_provider_level_ananGeoId_providerStoreId"
      RENAME TO "CourierLocationMapping_provider_level_ananGeoId_providerSto_key";
  END IF;
END $$;
