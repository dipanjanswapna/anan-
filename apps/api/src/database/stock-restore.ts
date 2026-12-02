import type { Prisma } from "@prisma/client";

/** Minimal order-line shape needed to put inventory back. */
export type StockRestoreLine = {
  productId: string;
  variantId: string | null;
  quantity: number;
};

/**
 * Put back exactly what checkout took out.
 *
 * Checkout deducts the selected `ProductVariant.stockOnHand` (the authoritative
 * per-SKU count) and the product aggregate in the same transaction. Every
 * release path — customer cancellation, seller rejection, the acceptance-expiry
 * sweep — must mirror both, or a colour/size silently drifts from the product
 * total. Lines created before variant-aware checkout have no variant and only
 * touch the aggregate.
 *
 * Callers are expected to have already guarded the state transition (only a
 * pending order may be cancelled), so this never restores twice.
 */
export async function restoreOrderItemStock(tx: Prisma.TransactionClient, line: StockRestoreLine) {
  if (line.variantId) {
    // updateMany keeps a deleted variant from throwing; the aggregate below
    // still restores the product-level count.
    await tx.productVariant.updateMany({
      where: { id: line.variantId, productId: line.productId },
      data: { stockOnHand: { increment: line.quantity } },
    });
  }
  await tx.product.update({
    where: { id: line.productId },
    data: { stockOnHand: { increment: line.quantity } },
  });
}
