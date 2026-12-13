-- AlterTable
ALTER TABLE "AdminMfaChallenge" ADD COLUMN     "failedAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "method" TEXT NOT NULL DEFAULT 'OTP';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mfaEnrolledAt" TIMESTAMP(3),
ADD COLUMN     "mfaRecoveryCodes" TEXT;

-- CreateTable
CREATE TABLE "MfaRecoveryUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MfaRecoveryUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MfaRecoveryUsage_userId_createdAt_idx" ON "MfaRecoveryUsage"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "MfaRecoveryUsage" ADD CONSTRAINT "MfaRecoveryUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

