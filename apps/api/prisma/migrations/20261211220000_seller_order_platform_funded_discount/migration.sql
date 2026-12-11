-- Platform-funded discounts (platform campaigns and loyalty points) are paid
-- by ANAN. The seller still earns the full item price, so the checkout stores
-- the platform-funded paisa per seller order and the delivery ledger adds it
-- back to the commission base. Existing orders default to 0, which matches
-- the old behaviour exactly.
ALTER TABLE "SellerOrder" ADD COLUMN "platformFundedDiscountPaisa" BIGINT NOT NULL DEFAULT 0;
