-- Track which delivery path handled an OTP challenge and whether the gateway
-- accepted the message. Labels only: no code, secret or provider credential is
-- stored here.
ALTER TABLE "OtpChallenge"
  ADD COLUMN "provider" TEXT,
  ADD COLUMN "providerStatus" TEXT,
  ADD COLUMN "sentAt" TIMESTAMP(3);
