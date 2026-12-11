-- Short-lived second-factor handles for admin password sign-in.
CREATE TABLE "AdminMfaChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "challengeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminMfaChallenge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AdminMfaChallenge_challengeHash_key" ON "AdminMfaChallenge"("challengeHash");

CREATE INDEX "AdminMfaChallenge_userId_consumedAt_expiresAt_idx" ON "AdminMfaChallenge"("userId", "consumedAt", "expiresAt");

CREATE INDEX "AdminMfaChallenge_expiresAt_idx" ON "AdminMfaChallenge"("expiresAt");

ALTER TABLE "AdminMfaChallenge" ADD CONSTRAINT "AdminMfaChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
