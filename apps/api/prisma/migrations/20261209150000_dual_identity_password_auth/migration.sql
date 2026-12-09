-- Dual identity (email + phone) and password authentication.
ALTER TYPE "OtpPurpose" ADD VALUE IF NOT EXISTS 'PHONE_VERIFICATION';
ALTER TYPE "OtpPurpose" ADD VALUE IF NOT EXISTS 'PASSWORD_RESET';

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "normalizedEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "normalizedPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lockedUntil" TIMESTAMP(3);

-- Backfill the lookup columns from the existing values. Nothing is verified by
-- this step: verification timestamps are left exactly as they are.
UPDATE "User"
SET "normalizedEmail" = lower(btrim("email"))
WHERE "email" IS NOT NULL AND "normalizedEmail" IS NULL;

UPDATE "User"
SET "normalizedPhone" = CASE
  WHEN regexp_replace("phone", '\D', '', 'g') LIKE '880%'
    THEN '+880' || substr(regexp_replace("phone", '\D', '', 'g'), 4)
  WHEN regexp_replace("phone", '\D', '', 'g') LIKE '0%'
    AND length(regexp_replace("phone", '\D', '', 'g')) = 11
    THEN '+880' || substr(regexp_replace("phone", '\D', '', 'g'), 2)
  ELSE regexp_replace("phone", '\D', '', 'g')
END
WHERE "phone" IS NOT NULL AND "normalizedPhone" IS NULL;

-- These indexes fail the migration on purpose when two existing rows share a
-- number (for example `017...` and `+88017...`). Merging two real accounts is a
-- business decision, so an operator must resolve it; the migration never drops
-- an identity silently.
CREATE UNIQUE INDEX IF NOT EXISTS "User_normalizedEmail_key" ON "User"("normalizedEmail");
CREATE UNIQUE INDEX IF NOT EXISTS "User_normalizedPhone_key" ON "User"("normalizedPhone");

CREATE TABLE IF NOT EXISTS "AuthIdentityLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "action" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "identifier" TEXT,
  "ipAddress" TEXT,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthIdentityLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AuthIdentityLog_userId_createdAt_idx" ON "AuthIdentityLog"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuthIdentityLog_action_createdAt_idx" ON "AuthIdentityLog"("action", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AuthIdentityLog_userId_fkey'
  ) THEN
    ALTER TABLE "AuthIdentityLog"
      ADD CONSTRAINT "AuthIdentityLog_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
