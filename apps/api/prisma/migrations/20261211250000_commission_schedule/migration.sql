-- Commission rates that start later. The API worker applies them when due.
CREATE TABLE "CommissionSchedule" (
    "id" TEXT NOT NULL,
    "scope" "CommissionScope" NOT NULL,
    "sellerProfileId" TEXT,
    "rateBps" INTEGER NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "createdByUserId" TEXT,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionSchedule_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CommissionSchedule_appliedAt_effectiveAt_idx" ON "CommissionSchedule"("appliedAt", "effectiveAt");
CREATE INDEX "CommissionSchedule_sellerProfileId_appliedAt_idx" ON "CommissionSchedule"("sellerProfileId", "appliedAt");
