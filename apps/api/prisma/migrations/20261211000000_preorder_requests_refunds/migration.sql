-- Pre-order date change requests, advance refunds and campaign completion.

ALTER TABLE "PreOrderCampaign" ADD COLUMN "completedAt" TIMESTAMP(3);

CREATE TYPE "PreOrderChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "PreOrderRefundStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PAID', 'REJECTED');

CREATE TABLE "PreOrderChangeRequest" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "requestedByUserId" TEXT,
    "proposedStartAt" TIMESTAMP(3) NOT NULL,
    "proposedEndAt" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "status" "PreOrderChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PreOrderChangeRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PreOrderRefund" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "status" "PreOrderRefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "reason" TEXT,
    "reference" TEXT,
    "processedByUserId" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PreOrderRefund_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PreOrderChangeRequest_campaignId_status_idx" ON "PreOrderChangeRequest"("campaignId", "status");
CREATE INDEX "PreOrderChangeRequest_status_createdAt_idx" ON "PreOrderChangeRequest"("status", "createdAt");

CREATE UNIQUE INDEX "PreOrderRefund_reservationId_key" ON "PreOrderRefund"("reservationId");
CREATE INDEX "PreOrderRefund_status_createdAt_idx" ON "PreOrderRefund"("status", "createdAt");
CREATE INDEX "PreOrderRefund_customerId_createdAt_idx" ON "PreOrderRefund"("customerId", "createdAt");

ALTER TABLE "PreOrderChangeRequest" ADD CONSTRAINT "PreOrderChangeRequest_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PreOrderCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreOrderRefund" ADD CONSTRAINT "PreOrderRefund_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PreOrderCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreOrderRefund" ADD CONSTRAINT "PreOrderRefund_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "PreOrderReservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreOrderRefund" ADD CONSTRAINT "PreOrderRefund_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
