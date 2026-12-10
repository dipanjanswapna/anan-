-- Append-only courier booking attempt history.
-- Every booking try (success or failure) writes one row. A retry never
-- overwrites the earlier failed attempt, so the seller and Admin can audit
-- exactly what happened, with which courier, and in which order.

CREATE TABLE "CourierBookingAttempt" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "sellerOrderId" TEXT NOT NULL,
    "provider" "CourierProvider" NOT NULL,
    "sellerCourierAccountId" TEXT,
    "success" BOOLEAN NOT NULL,
    "providerReference" TEXT,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "attemptNumber" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierBookingAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourierBookingAttempt_shipmentId_createdAt_idx" ON "CourierBookingAttempt"("shipmentId", "createdAt");
CREATE INDEX "CourierBookingAttempt_sellerOrderId_createdAt_idx" ON "CourierBookingAttempt"("sellerOrderId", "createdAt");

ALTER TABLE "CourierBookingAttempt" ADD CONSTRAINT "CourierBookingAttempt_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "CourierShipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourierBookingAttempt" ADD CONSTRAINT "CourierBookingAttempt_sellerCourierAccountId_fkey" FOREIGN KEY ("sellerCourierAccountId") REFERENCES "SellerCourierAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
