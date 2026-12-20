-- Add Google subject column to User for safe identity tracking.
-- One Google account can link to at most one ANAN account.
ALTER TABLE "User" ADD COLUMN "googleSub" TEXT;
CREATE UNIQUE INDEX "User_googleSub_key" ON "User"("googleSub");
