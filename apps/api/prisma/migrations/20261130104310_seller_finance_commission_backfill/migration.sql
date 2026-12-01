-- Existing seller orders predate the commission snapshot. Copy the store's
-- current rate so the lazy ledger backfill does not settle them at 0%.
UPDATE "SellerOrder" AS so
SET "commissionRateBps" = sp."commissionRateBps"
FROM "SellerProfile" AS sp
WHERE sp."id" = so."sellerId"
  AND so."commissionRateBps" = 0;
