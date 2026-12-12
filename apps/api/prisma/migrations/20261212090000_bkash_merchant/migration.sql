-- bKash merchant (tokenized checkout) payments alongside SSLCommerz.
-- Additive only: one new provider value plus two proof columns on the attempt.
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'BKASH';
ALTER TABLE "PaymentAttempt" ADD COLUMN IF NOT EXISTS "bkashPaymentId" TEXT;
ALTER TABLE "PaymentAttempt" ADD COLUMN IF NOT EXISTS "bkashTrxId" TEXT;
-- Merchant is a distinct checkout path from the personal BKASH MFS number.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'BKASH_MERCHANT';
