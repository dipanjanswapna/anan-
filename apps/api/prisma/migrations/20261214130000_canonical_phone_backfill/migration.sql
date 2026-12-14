-- Item 7: canonical E.164 backfill for the duplicate-phone cleanup.
--
-- Rows written before the canonical-phone rule kept the local form
-- (`017...`) in `phone` while `normalizedPhone` already carried the E.164
-- form (`+88017...`). This migration makes `phone` itself canonical where it
-- is safe to do so:
--
-- * The row has a verifiable Bangladeshi number in `normalizedPhone` and the
--   stored `phone` disagrees only in format (local `01...` vs E.164).
-- * No OTHER user's `phone` already holds the canonical value (otherwise the
--   rewrite would create a duplicate — that conflict is reported by
--   `scripts/report-duplicate-phones.mjs` for operator review, never merged
--   automatically).
--
-- `phoneVerifiedAt` is never touched here: a backfilled format does not prove
-- ownership, so legacy unverified accounts still verify once before buying.
UPDATE "User" AS u
SET "phone" = u."normalizedPhone"
WHERE u."normalizedPhone" ~ '^\+8801[3-9][0-9]{8}$'
  AND u."phone" IS NOT NULL
  AND u."phone" <> u."normalizedPhone"
  AND NOT EXISTS (
    SELECT 1 FROM "User" AS other
    WHERE other."id" <> u."id"
      AND other."normalizedPhone" = u."normalizedPhone"
  );
