-- Seller-facing notices. No foreign key: a notice must survive a store rename
-- and is small, append-only data read by sellerProfileId.
CREATE TABLE "SellerNotification" (
    "id" TEXT NOT NULL,
    "sellerProfileId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SellerNotification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SellerNotification_sellerProfileId_readAt_createdAt_idx" ON "SellerNotification"("sellerProfileId", "readAt", "createdAt");
CREATE INDEX "SellerNotification_createdAt_idx" ON "SellerNotification"("createdAt");
