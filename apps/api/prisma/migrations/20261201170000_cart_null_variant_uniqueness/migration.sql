-- Additive: close the PostgreSQL NULL-distinct gap in CartItem uniqueness.
--
-- The existing `CartItem_userId_productId_variantId_key` unique constraint
-- treats NULL variantId values as distinct, so two rows with variantId = NULL
-- for the same (userId, productId) could coexist. This partial unique index
-- makes the non-variant case unique without rewriting historical data.
CREATE UNIQUE INDEX "CartItem_userId_productId_null_variant_key"
  ON "CartItem" ("userId", "productId")
  WHERE "variantId" IS NULL;
