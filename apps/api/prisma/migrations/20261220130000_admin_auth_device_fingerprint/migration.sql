-- Admin auth device fingerprint: track the user agent on every identity event
-- so new-device detection can compare a composite (IP + user agent) fingerprint
-- instead of the IP alone, and suspicious-login checks can spot distributed
-- and credential-stuffing patterns. Append-only; never edit prior migrations.

ALTER TABLE "AuthIdentityLog"
  ADD COLUMN "userAgent" TEXT;

CREATE INDEX "AuthIdentityLog_userId_ipAddress_createdAt_idx"
  ON "AuthIdentityLog"("userId", "ipAddress", "createdAt");

CREATE INDEX "AuthIdentityLog_ipAddress_createdAt_idx"
  ON "AuthIdentityLog"("ipAddress", "createdAt");
