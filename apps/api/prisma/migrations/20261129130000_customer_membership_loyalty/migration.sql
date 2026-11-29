CREATE TYPE "LoyaltyTier" AS ENUM ('BRONZE', 'SILVER', 'GOLD', 'PLATINUM');
CREATE TYPE "LoyaltyLedgerType" AS ENUM ('ORDER_EARN', 'ADMIN_ADJUSTMENT');

CREATE TABLE "LoyaltyAccount" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pointsBalance" INTEGER NOT NULL DEFAULT 0,
  "lifetimeSpendPaisa" BIGINT NOT NULL DEFAULT 0,
  "tier" "LoyaltyTier" NOT NULL DEFAULT 'BRONZE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LoyaltyAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LoyaltyLedger" (
  "id" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "sellerOrderId" TEXT,
  "type" "LoyaltyLedgerType" NOT NULL,
  "points" INTEGER NOT NULL,
  "amountPaisa" BIGINT NOT NULL DEFAULT 0,
  "description" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoyaltyLedger_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LoyaltyAccount_userId_key" ON "LoyaltyAccount"("userId");
CREATE INDEX "LoyaltyAccount_tier_lifetimeSpendPaisa_idx" ON "LoyaltyAccount"("tier", "lifetimeSpendPaisa");
CREATE UNIQUE INDEX "LoyaltyLedger_sellerOrderId_key" ON "LoyaltyLedger"("sellerOrderId");
CREATE INDEX "LoyaltyLedger_userId_createdAt_idx" ON "LoyaltyLedger"("userId", "createdAt");
CREATE INDEX "LoyaltyLedger_accountId_createdAt_idx" ON "LoyaltyLedger"("accountId", "createdAt");

ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LoyaltyLedger" ADD CONSTRAINT "LoyaltyLedger_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "LoyaltyAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LoyaltyLedger" ADD CONSTRAINT "LoyaltyLedger_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_pointsBalance_check" CHECK ("pointsBalance" >= 0);
ALTER TABLE "LoyaltyLedger" ADD CONSTRAINT "LoyaltyLedger_points_nonzero_check" CHECK ("points" <> 0);

ALTER TABLE "SellerOrder" ADD COLUMN "loyaltyCreditedAt" TIMESTAMP(3);
CREATE INDEX "SellerOrder_loyaltyCreditedAt_idx" ON "SellerOrder"("loyaltyCreditedAt");
