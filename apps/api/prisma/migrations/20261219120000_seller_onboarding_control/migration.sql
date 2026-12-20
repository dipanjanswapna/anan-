-- Seller onboarding controlled settings + waitlist
ALTER TABLE "SellerApplication"
  ADD COLUMN IF NOT EXISTS "businessCategorySlug" TEXT,
  ADD COLUMN IF NOT EXISTS "phoneVerifiedAt" TIMESTAMP(3);

ALTER TABLE "SellerApplication" ALTER COLUMN "phone" DROP NOT NULL;

CREATE INDEX IF NOT EXISTS "SellerApplication_email_status_idx" ON "SellerApplication"("email", "status");
CREATE INDEX IF NOT EXISTS "SellerApplication_phone_status_idx" ON "SellerApplication"("phone", "status");

CREATE TABLE IF NOT EXISTS "SellerOnboardingSettings" (
  "id"                        TEXT NOT NULL DEFAULT 'default',
  "enabled"                   BOOLEAN NOT NULL DEFAULT false,
  "phoneRequired"             BOOLEAN NOT NULL DEFAULT true,
  "otpEnabled"                BOOLEAN NOT NULL DEFAULT true,
  "emailVerificationRequired" BOOLEAN NOT NULL DEFAULT true,
  "manualApproval"            BOOLEAN NOT NULL DEFAULT true,
  "waitingListEnabled"        BOOLEAN NOT NULL DEFAULT true,
  "businessDocsRequired"      BOOLEAN NOT NULL DEFAULT false,
  "autoApproval"              BOOLEAN NOT NULL DEFAULT false,
  "maxPending"                INTEGER NOT NULL DEFAULT 50,
  "dailyLimit"                INTEGER NOT NULL DEFAULT 10,
  "weeklyLimit"               INTEGER NOT NULL DEFAULT 50,
  "monthlyLimit"              INTEGER NOT NULL DEFAULT 150,
  "perCategoryLimit"          INTEGER NOT NULL DEFAULT 10,
  "cooldownHours"             INTEGER NOT NULL DEFAULT 24,
  "updatedAt"                 TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedByUserId"           TEXT,
  CONSTRAINT "SellerOnboardingSettings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "SellerOnboardingSettings" ("id") VALUES ('default') ON CONFLICT ("id") DO NOTHING;

CREATE TABLE IF NOT EXISTS "SellerApplicationWaitlist" (
  "id"               TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "email"            TEXT NOT NULL,
  "phone"            TEXT,
  "interestCategory" TEXT,
  "notify"           BOOLEAN NOT NULL DEFAULT true,
  "joinedAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status"           TEXT NOT NULL DEFAULT 'WAITING',
  "convertedAt"      TIMESTAMP(3),
  CONSTRAINT "SellerApplicationWaitlist_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SellerApplicationWaitlist_email_idx" ON "SellerApplicationWaitlist"("email");
CREATE INDEX IF NOT EXISTS "SellerApplicationWaitlist_status_joinedAt_idx" ON "SellerApplicationWaitlist"("status", "joinedAt");
