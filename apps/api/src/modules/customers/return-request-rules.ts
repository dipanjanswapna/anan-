/**
 * Pure rules for item-level return requests.
 *
 * A return request may target a subset of the items in a seller order and
 * a partial quantity of each. These helpers validate the requested lines
 * against what was actually bought and what has already been returned,
 * without touching the database.
 */

export interface ReturnableOrderItem {
  id: string;
  quantity: number;
}

export interface RequestedReturnItem {
  orderItemId: string;
  quantity: number;
}

export interface ValidatedReturnItem {
  orderItemId: string;
  quantity: number;
}

export type ReturnValidationResult =
  | { ok: true; items: ValidatedReturnItem[] }
  | { ok: false; message: string };

export function maxReturnableQuantity(
  availableQuantity: number,
  alreadyReturnedQuantity: number,
): number {
  return Math.max(0, availableQuantity - alreadyReturnedQuantity);
}

export function validateReturnItems(
  available: readonly ReturnableOrderItem[],
  requested: readonly RequestedReturnItem[] | undefined,
  alreadyReturned: Readonly<Record<string, number>> = {},
): ReturnValidationResult {
  const availableById = new Map(available.map((item) => [item.id, item.quantity]));

  // When no lines are supplied the customer is returning the whole parcel.
  if (!requested || requested.length === 0) {
    const items: ValidatedReturnItem[] = [];
    for (const item of available) {
      const remaining = maxReturnableQuantity(item.quantity, alreadyReturned[item.id] ?? 0);
      if (remaining > 0) items.push({ orderItemId: item.id, quantity: remaining });
    }
    if (items.length === 0) {
      return { ok: false, message: "There is nothing left to return for this order." };
    }
    return { ok: true, items };
  }

  // Collapse duplicate lines for the same item so the cap is checked on the
  // total requested quantity, not per line.
  const totals = new Map<string, number>();
  for (const line of requested) {
    if (typeof line.orderItemId !== "string" || line.orderItemId.trim() === "") {
      return { ok: false, message: "Each return line must name an order item." };
    }
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      return { ok: false, message: "Return quantity must be a positive whole number." };
    }
    const id = line.orderItemId.trim();
    totals.set(id, (totals.get(id) ?? 0) + line.quantity);
  }

  const items: ValidatedReturnItem[] = [];
  for (const [orderItemId, quantity] of totals) {
    const availableQuantity = availableById.get(orderItemId);
    if (availableQuantity === undefined) {
      return { ok: false, message: "A return line names an item that is not in this order." };
    }
    const remaining = maxReturnableQuantity(availableQuantity, alreadyReturned[orderItemId] ?? 0);
    if (quantity > remaining) {
      return {
        ok: false,
        message: remaining === 0
          ? "This item has already been fully returned."
          : `Return quantity for an item cannot exceed ${remaining}.`,
      };
    }
    items.push({ orderItemId, quantity });
  }

  if (items.length === 0) {
    return { ok: false, message: "At least one item must be selected for return." };
  }
  return { ok: true, items };
}
