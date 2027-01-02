ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "vacationMode" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "vacationStartsAt" TIMESTAMP(3);
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "vacationEndsAt" TIMESTAMP(3);
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "vacationMessage" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "chatAutoReply" TEXT;
ALTER TABLE "SellerStaff" ALTER COLUMN "roleId" DROP NOT NULL;
ALTER TABLE "SellerStaff" ADD COLUMN IF NOT EXISTS "rolePreset" TEXT NOT NULL DEFAULT 'ORDER';
ALTER TABLE "SellerStaff" ADD COLUMN IF NOT EXISTS "permissionSet" JSONB;
ALTER TABLE "SellerStaff" ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3);
CREATE TABLE IF NOT EXISTS "ShopStaffInvite" (
  "id" TEXT NOT NULL, "storeId" TEXT NOT NULL, "email" TEXT, "phone" TEXT,
  "rolePreset" TEXT NOT NULL DEFAULT 'ORDER', "permissionSet" JSONB,
  "tokenHash" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3) NOT NULL, "invitedByUserId" TEXT NOT NULL,
  "acceptedByUserId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShopStaffInvite_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX IF NOT EXISTS "ShopStaffInvite_tokenHash_key" ON "ShopStaffInvite"("tokenHash");
CREATE INDEX IF NOT EXISTS "ShopStaffInvite_storeId_status_idx" ON "ShopStaffInvite"("storeId","status");
CREATE TABLE IF NOT EXISTS "ChatCannedReply" (
  "id" TEXT NOT NULL, "sellerId" TEXT NOT NULL, "title" TEXT NOT NULL, "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatCannedReply_pkey" PRIMARY KEY ("id"));
CREATE INDEX IF NOT EXISTS "ChatCannedReply_sellerId_idx" ON "ChatCannedReply"("sellerId");
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "lastSeenAt" TIMESTAMP(3);
