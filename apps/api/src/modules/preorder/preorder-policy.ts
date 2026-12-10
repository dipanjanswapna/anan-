/**
 * Pre-order business rules.
 *
 * The seller chooses the advance. ANAN never invents an advance amount and
 * never changes one after customers have agreed to it. While a campaign is
 * running (or its stock is being allocated) the same listing cannot be bought
 * through the normal cart: checkout must go through a reservation.
 */
import { BadRequestException } from "@nestjs/common";
import type { PreOrderAdvanceType, PreOrderPaymentStatus, PreOrderStatus } from "@prisma/client";

export const PREORDER_OPEN_STATUSES: PreOrderStatus[] = ["PENDING_APPROVAL", "ACTIVE"];
export const PREORDER_LOCKED_STATUSES: PreOrderStatus[] = ["ACTIVE", "CLOSED", "STOCK_ARRIVED", "ALLOCATING", "FULFILLING"];

/** True while the campaign blocks normal Add to Cart / Buy Now for this product. */
export function preOrderBlocksSale(status: PreOrderStatus | null | undefined): boolean {
  return Boolean(status && PREORDER_LOCKED_STATUSES.includes(status));
}

/** Blocks the normal cart path with a clear message the customer can act on. */
export function assertNotPreOrder(status: PreOrderStatus | null | undefined): void {
  if (preOrderBlocksSale(status)) {
    throw new BadRequestException(
      "This product is in pre-order. Use Pre-order Now on the product page to reserve it.",
    );
  }
}

export function acceptsReservations(
  status: PreOrderStatus,
  startAt: Date,
  endAt: Date | null,
  now = new Date(),
): boolean {
  if (status !== "ACTIVE") return false;
  if (startAt.getTime() > now.getTime()) return false;
  if (endAt && endAt.getTime() <= now.getTime()) return false;
  return true;
}

/** Advance owed for one line, rounded to the nearest paisa. */
export function advanceDuePaisa(
  settings: { advanceType: PreOrderAdvanceType; advancePercent: number | null; advancePaisa: bigint | null },
  unitPricePaisa: bigint,
  quantity: number,
): bigint {
  if (settings.advanceType === "NONE") return 0n;
  const line = unitPricePaisa * BigInt(quantity);
  if (settings.advanceType === "PERCENT") {
    const percent = BigInt(Math.min(100, Math.max(0, settings.advancePercent ?? 0)));
    return (line * percent + 50n) / 100n;
  }
  const fixed = settings.advancePaisa ?? 0n;
  return fixed * BigInt(quantity);
}

export function reservationPaymentStatus(advanceDue: bigint, paid: bigint): PreOrderPaymentStatus {
  if (advanceDue <= 0n) return "NO_PAYMENT_REQUIRED";
  if (paid <= 0n) return "PENDING";
  if (paid >= advanceDue) return "PAID";
  return "PARTIALLY_PAID";
}

/** Remaining balance on a reservation: full value minus what has been paid. */
export function outstandingPaisa(unitPricePaisa: bigint, quantity: number, paid: bigint): bigint {
  const total = unitPricePaisa * BigInt(quantity);
  const left = total - paid;
  return left > 0n ? left : 0n;
}
