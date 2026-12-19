-- Seller chooses a sign-in password with the application. The hash is copied
-- to the seller User on approval, so login works only after approval.
ALTER TABLE "SellerApplication" ADD COLUMN "passwordHash" TEXT;
