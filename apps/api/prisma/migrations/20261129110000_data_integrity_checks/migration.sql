-- Enforce core marketplace invariants in PostgreSQL, not only in API DTOs.
-- NOT VALID allows a staged rollout on populated databases; VALIDATE below makes
-- this migration fail closed if any pre-existing row violates the invariant.

ALTER TABLE "Product"
  ADD CONSTRAINT "Product_pricePaisa_nonnegative_check"
  CHECK ("pricePaisa" >= 0) NOT VALID;
ALTER TABLE "Product"
  VALIDATE CONSTRAINT "Product_pricePaisa_nonnegative_check";

ALTER TABLE "Product"
  ADD CONSTRAINT "Product_compareAtPricePaisa_nonnegative_check"
  CHECK ("compareAtPricePaisa" IS NULL OR "compareAtPricePaisa" >= 0) NOT VALID;
ALTER TABLE "Product"
  VALIDATE CONSTRAINT "Product_compareAtPricePaisa_nonnegative_check";

ALTER TABLE "Product"
  ADD CONSTRAINT "Product_stockOnHand_nonnegative_check"
  CHECK ("stockOnHand" >= 0) NOT VALID;
ALTER TABLE "Product"
  VALIDATE CONSTRAINT "Product_stockOnHand_nonnegative_check";

ALTER TABLE "CartItem"
  ADD CONSTRAINT "CartItem_quantity_positive_check"
  CHECK ("quantity" > 0) NOT VALID;
ALTER TABLE "CartItem"
  VALIDATE CONSTRAINT "CartItem_quantity_positive_check";

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_amounts_nonnegative_check"
  CHECK ("subtotalPaisa" >= 0 AND "deliveryFeePaisa" >= 0 AND "totalPaisa" >= 0) NOT VALID;
ALTER TABLE "Order"
  VALIDATE CONSTRAINT "Order_amounts_nonnegative_check";

ALTER TABLE "SellerOrder"
  ADD CONSTRAINT "SellerOrder_amounts_nonnegative_check"
  CHECK ("subtotalPaisa" >= 0 AND "deliveryFeePaisa" >= 0) NOT VALID;
ALTER TABLE "SellerOrder"
  VALIDATE CONSTRAINT "SellerOrder_amounts_nonnegative_check";

ALTER TABLE "OrderItem"
  ADD CONSTRAINT "OrderItem_amounts_and_quantity_check"
  CHECK (
    "quantity" > 0
    AND "unitPricePaisa" >= 0
    AND "lineTotalPaisa" >= 0
    AND "lineTotalPaisa" = "quantity"::BIGINT * "unitPricePaisa"
  ) NOT VALID;
ALTER TABLE "OrderItem"
  VALIDATE CONSTRAINT "OrderItem_amounts_and_quantity_check";

ALTER TABLE "ProductImage"
  ADD CONSTRAINT "ProductImage_sizeBytes_positive_check"
  CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 10485760) NOT VALID;
ALTER TABLE "ProductImage"
  VALIDATE CONSTRAINT "ProductImage_sizeBytes_positive_check";

ALTER TABLE "OtpChallenge"
  ADD CONSTRAINT "OtpChallenge_attempts_nonnegative_check"
  CHECK ("attempts" >= 0) NOT VALID;
ALTER TABLE "OtpChallenge"
  VALIDATE CONSTRAINT "OtpChallenge_attempts_nonnegative_check";

ALTER TABLE "SocialRateLimitBucket"
  ADD CONSTRAINT "SocialRateLimitBucket_count_nonnegative_check"
  CHECK ("count" >= 0) NOT VALID;
ALTER TABLE "SocialRateLimitBucket"
  VALIDATE CONSTRAINT "SocialRateLimitBucket_count_nonnegative_check";
