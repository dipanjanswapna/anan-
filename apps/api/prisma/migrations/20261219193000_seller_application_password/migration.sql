-- Seller chooses a sign-in password with the application. The hash is copied
-- to the seller User on approval, so login works only after approval.
-- IF NOT EXISTS keeps the deploy safe if the column was added manually first.
ALTER TABLE "SellerApplication" ADD COLUMN IF NOT EXISTS "passwordHash" TEXT;
