/**
 * Central shipment status transition engine.
 *
 * Allowed forward transitions:
 *   LABEL_CREATED     -> PICKED_UP
 *   PICKED_UP         -> IN_TRANSIT
 *   IN_TRANSIT        -> OUT_FOR_DELIVERY
 *   OUT_FOR_DELIVERY  -> DELIVERED | DELIVERY_FAILED
 *   DELIVERY_FAILED   -> OUT_FOR_DELIVERY (reattempt) | RETURNED
 *   DELIVERED         -> terminal
 *   RETURNED          -> terminal
 *
 * Exceptional corrections need an authorised Admin override with a reason.
 */
export type ShipmentLifecycleStatus =
  | "LABEL_CREATED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "DELIVERY_FAILED"
  | "RETURNED";

export const SHIPMENT_TRANSITIONS: Record<ShipmentLifecycleStatus, readonly ShipmentLifecycleStatus[]> = {
  LABEL_CREATED: ["PICKED_UP"],
  PICKED_UP: ["IN_TRANSIT"],
  IN_TRANSIT: ["OUT_FOR_DELIVERY"],
  OUT_FOR_DELIVERY: ["DELIVERED", "DELIVERY_FAILED"],
  DELIVERY_FAILED: ["OUT_FOR_DELIVERY", "RETURNED"],
  DELIVERED: [],
  RETURNED: [],
};

export function isShipmentStatus(value: string): value is ShipmentLifecycleStatus {
  return Object.prototype.hasOwnProperty.call(SHIPMENT_TRANSITIONS, value);
}

/** Same-status events are idempotent no-ops; every other move must be listed. */
export function canTransitionShipment(from: string, to: string): boolean {
  if (from === to) return true;
  if (!isShipmentStatus(from) || !isShipmentStatus(to)) return false;
  return SHIPMENT_TRANSITIONS[from].includes(to);
}

export function shipmentTransition(
  from: string,
  to: string,
  options: { override?: boolean } = {},
): { allowed: boolean; usedOverride: boolean; reason?: string } {
  if (canTransitionShipment(from, to)) return { allowed: true, usedOverride: false };
  if (options.override) return { allowed: true, usedOverride: true };
  return {
    allowed: false,
    usedOverride: false,
    reason: `Shipment status cannot change from ${from} to ${to}.`,
  };
}

/**
 * Statuses a seller may set from the manual courier screen.
 * DELIVERED is intentionally absent: only a signed courier webhook, an
 * authenticated rider confirmation or an Admin override may confirm delivery.
 * Finance and loyalty effects run only on those verified paths.
 */
export const SELLER_MANUAL_SHIPMENT_STATUSES = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERY_FAILED",
  "RETURNED",
] as const;

export type SellerManualShipmentStatus = (typeof SELLER_MANUAL_SHIPMENT_STATUSES)[number];

export function sellerManualMaySetStatus(status: string): status is SellerManualShipmentStatus {
  return (SELLER_MANUAL_SHIPMENT_STATUSES as readonly string[]).includes(status);
}

/** Proof sources accepted before delivery finance/loyalty is credited. */
export const VERIFIED_DELIVERY_SOURCES = [
  "COURIER_WEBHOOK",
  "COURIER_STATUS_REFRESHED",
  "RIDER_CONFIRMED",
  "ADMIN_OVERRIDE",
] as const;

export function isVerifiedDeliverySource(source: string): boolean {
  return (VERIFIED_DELIVERY_SOURCES as readonly string[]).includes(source);
}
