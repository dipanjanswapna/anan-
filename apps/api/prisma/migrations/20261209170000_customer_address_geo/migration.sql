-- Coordinates and stable geocode IDs on a saved delivery address.
--
-- The administrative geography itself is published by the web app as static
-- JSON built from `data/geo` (github.com/nuhil/bangladesh-geocode). Keeping a
-- second copy in PostgreSQL was removed, so these columns are plain scalars:
-- the address text stays authoritative and old rows keep working.
--
-- Purely additive.

ALTER TABLE "CustomerAddress"
  ADD COLUMN "divisionId" INTEGER,
  ADD COLUMN "districtId" INTEGER,
  ADD COLUMN "upazilaId" INTEGER,
  ADD COLUMN "unionId" INTEGER,
  ADD COLUMN "cityCorporationId" INTEGER,
  ADD COLUMN "postcodeId" INTEGER,
  ADD COLUMN "latitude" DOUBLE PRECISION,
  ADD COLUMN "longitude" DOUBLE PRECISION;
