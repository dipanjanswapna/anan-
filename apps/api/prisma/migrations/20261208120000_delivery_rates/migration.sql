-- Delivery pricing is data, not a hardcoded zero.
--
-- One row per destination division (`DEFAULT` is the fallback), holding the
-- cash-on-delivery shipping fee, an optional free-delivery subtotal threshold
-- and the delivery window the checkout quotes. No existing table is altered.

CREATE TABLE "DeliveryRate" (
    "id" TEXT NOT NULL,
    "division" TEXT NOT NULL,
    "feePaisa" BIGINT NOT NULL,
    "freeAboveSubtotalPaisa" BIGINT,
    "minDays" INTEGER NOT NULL DEFAULT 2,
    "maxDays" INTEGER NOT NULL DEFAULT 5,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryRate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeliveryRate_division_key" ON "DeliveryRate"("division");
