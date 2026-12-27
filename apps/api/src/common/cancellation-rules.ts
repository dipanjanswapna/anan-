/**
 * Pure rules for partial-quantity cancellation.
 *
 * A cancellation may target a subset of the items in an order (or seller
 * order) and a partial quantity of each. These helpers validate the
 * requested cancellation lines against what was actually ordered and what
 * has already been cancelled, without touching the database.
 */

export interface CancellableOrderItem {
  id: string;
  quantity: number;
}

export interface RequestedCancellationItem {
  orderItemId: string;
  quantity: number;
}

export interface ValidatedCancellationItem {
  orderItemId: string;
  quantity: number;
}

export type CancellationValidationResult =
  | { ok: true; items: ValidatedCancellationItem[] }
  | { ok: false; message: string };

export function maxCancellableQuantity(
  orderedQuantity: number,
  alreadyCancelledQuantity: number,
): number {
  return Math.max(0, orderedQuantity - alreadyCancelledQuantity);
}

export function validateCancellationItems(
  available: readonly CancellableOrderItem[],
  requested: readonly RequestedCancellationItem[] | undefined,
  alreadyCancelled: Readonly<Record<string, number>> = {},
): CancellationValidationResult {
  const availableById = new Map(available.map((item) => [item.id, item.quantity]));

  // When no lines are supplied the caller is cancelling the whole parcel.
  if (!requested || requested.length === 0) {
    const items: ValidatedCancellationItem[] = [];
    for (const item of available) {
      const remaining = maxCancellableQuantity(item.quantity, alreadyCancelled[item.id] ?? 0);
      if (remaining > 0) items.push({ orderItemId: item.id, quantity: remaining });
    }
    if (items.length === 0) {
      return { ok: false, message: "There is nothing left to cancel for this order." };
    }
    return { ok: true, items };
  }

  const totals = new Map<string, number>();
  for (const line of requested) {
    if (typeof line.orderItemId !== "string" || line.orderItemId.trim() === "") {
      return { ok: false, message: "Each cancellation line must name an order item." };
    }
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      return { ok: false, message: "Cancellation quantity must be a positive whole number." };
    }
    const id = line.orderItemId.trim();
    totals.set(id, (totals.get(id) ?? 0) + line.quantity);
  }

  const items: ValidatedCancellationItem[] = [];
  for (const [orderItemId, quantity] of totals) {
    const orderedQuantity = availableById.get(orderItemId);
    if (orderedQuantity === undefined) {
      return { ok: false, message: "A cancellation line names an item that is not in this order." };
    }
    const remaining = maxCancellableQuantity(orderedQuantity, alreadyCancelled[orderItemId] ?? 0);
    if (quantity > remaining) {
      return {
        ok: false,
        message: remaining === 0
          ? "This item has already been fully cancelled."
          : `Cancellation quantity for an item cannot exceed ${remaining}.`,
      };
    }
    items.push({ orderItemId, quantity });
  }

  if (items.length === 0) {
    return { ok: false, message: "At least one item must be selected for cancellation." };
  }
  return { ok: true, items };
}
