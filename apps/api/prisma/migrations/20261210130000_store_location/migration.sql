-- Bangladesh location select for seller stores: store the picked division,
-- district, upazila and postcode IDs alongside the existing address/city text.
ALTER TABLE "SellerProfile" ADD COLUMN "division" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN "district" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN "upazila" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN "postalCode" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN "divisionId" INTEGER;
ALTER TABLE "SellerProfile" ADD COLUMN "districtId" INTEGER;
ALTER TABLE "SellerProfile" ADD COLUMN "upazilaId" INTEGER;
ALTER TABLE "SellerProfile" ADD COLUMN "postcodeId" INTEGER;
