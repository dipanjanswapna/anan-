-- Variant identity through cart → order → inventory.
--
-- CartItem and OrderItem gain a nullable `variantId`; existing rows stay NULL
-- and are treated as legacy non-variant lines, so no historical cart or order
-- record is silently mapped to an arbitrary colour/size. Order items also keep
-- a purchase-time snapshot (colour, size, SKU) so the order stays readable
-- after a variant row is deleted (`ON DELETE SET NULL`).
--
-- The cart survives one line per product today (`CartItem_userId_productId_key`).
-- A product with variants needs one line per variant, so that unique index is
-- replaced by a wider one. A product without variants still keeps a single
-- null-variant line; the cart service coalesces those rows explicitly.

-- DropIndex
DROP INDEX "CartItem_userId_productId_key";

-- AlterTable
ALTER TABLE "CartItem" ADD COLUMN     "variantId" TEXT;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "variantColorName" TEXT,
ADD COLUMN     "variantId" TEXT,
ADD COLUMN     "variantSize" TEXT,
ADD COLUMN     "variantSku" TEXT;

-- CreateIndex
CREATE INDEX "CartItem_variantId_idx" ON "CartItem"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "CartItem_userId_productId_variantId_key" ON "CartItem"("userId", "productId", "variantId");

-- CreateIndex
CREATE INDEX "OrderItem_variantId_idx" ON "OrderItem"("variantId");

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
