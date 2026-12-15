import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

type CartLine = { productId: string; variantId: string | null; quantity: number };

/**
 * Reserve stock for the ordered cart lines inside the caller's
 * transaction. Every line must reserve from the variant row (when the
 * line chose a variant) and from the product row; each reservation is a
 * conditional `updateMany`, so a concurrent checkout that overdraws the
 * same stock is refused (count 0) instead of overselling.
 */
export async function reserveCartStock(tx: Prisma.TransactionClient, cart: CartLine[]) {
  for (const item of cart) {
    // The variant row is the authoritative stock for the SKU that was
    // chosen; the product row keeps the aggregate that sellers browse.
    if (item.variantId) {
      const variantReserved = await tx.productVariant.updateMany({
        where: { id: item.variantId, productId: item.productId, stockOnHand: { gte: item.quantity } },
        data: { stockOnHand: { decrement: item.quantity } },
      });
      if (variantReserved.count !== 1) {
        throw new BadRequestException("Stock changed while placing your order. Please review your cart.");
      }
    }
    const reserved = await tx.product.updateMany({
      where: {
        id: item.productId,
        status: "APPROVED",
        stockOnHand: { gte: item.quantity },
        seller: { status: "APPROVED" },
        category: { isActive: true },
      },
      data: { stockOnHand: { decrement: item.quantity } },
    });
    if (reserved.count !== 1) throw new BadRequestException("Stock changed while placing your order. Please review your cart.");
  }
}
