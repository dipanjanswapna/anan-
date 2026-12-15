import { ConflictException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

/**
 * Mark an order's online payment as paid.
 *
 * The claim is conditional on the order not being cancelled: an order that
 * was cancelled before the gateway callback cannot become PAID. A cancelled
 * order keeps its CANCELLED status; the gateway charge is handled by the
 * refund workflow, not by marking a cancelled order paid.
 * A duplicate callback (order already PAID) is a no-op.
 */
export async function claimOrderPaymentPaid(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
  const claimed = await tx.order.updateMany({
    where: { id: orderId, paymentStatus: { not: "PAID" }, status: { not: "CANCELLED" } },
    data: { paymentStatus: "PAID" },
  });
  if (claimed.count === 1) return;
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
  if (!order || order.status === "CANCELLED") {
    throw new ConflictException("Order is cancelled, so its payment cannot be confirmed.");
  }
}
