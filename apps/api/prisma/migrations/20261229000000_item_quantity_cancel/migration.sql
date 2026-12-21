-- Item-quantity cancellation: keep the cancelled unit count on the line while
-- quantity/lineTotalPaisa/discountPaisa store only the active part.

ALTER TABLE "OrderItem"
  ADD COLUMN "cancelledQuantity" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "OrderItem"
  ADD CONSTRAINT "OrderItem_cancelledQuantity_nonnegative_check"
  CHECK ("cancelledQuantity" >= 0);
