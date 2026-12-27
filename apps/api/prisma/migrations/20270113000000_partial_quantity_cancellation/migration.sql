-- Partial quantity cancellation: track how many units of each order line
-- have been cancelled, so stock and totals can be adjusted without losing
-- the original ordered quantity.
ALTER TABLE "OrderItem" ADD COLUMN "cancelledQuantity" INTEGER NOT NULL DEFAULT 0;
