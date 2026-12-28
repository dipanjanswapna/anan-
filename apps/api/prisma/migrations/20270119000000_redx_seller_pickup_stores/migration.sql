-- Seller ↔ RedX pickup store mapping (store itself lives on RedX).
-- Additive only; no token/secret columns.
CREATE TABLE "SellerRedxPickupStore" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "redxStoreId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "areaId" INTEGER,
    "areaName" TEXT,
    "accountType" TEXT NOT NULL DEFAULT 'SELLER',
    "environment" TEXT NOT NULL DEFAULT 'production',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SellerRedxPickupStore_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SellerRedxPickupStore_sellerId_redxStoreId_accountType_key"
    ON "SellerRedxPickupStore"("sellerId", "redxStoreId", "accountType");
CREATE INDEX "SellerRedxPickupStore_sellerId_isDefault_idx"
    ON "SellerRedxPickupStore"("sellerId", "isDefault");
ALTER TABLE "SellerRedxPickupStore" ADD CONSTRAINT "SellerRedxPickupStore_sellerId_fkey"
    FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
