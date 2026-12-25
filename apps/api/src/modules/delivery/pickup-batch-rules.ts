/** Pure pickup batch rules. No database, no network. */

export const PICKUP_BATCH_MAX_SHIPMENTS = 100;
export const PICKUP_BATCH_NOTE_MAX = 300;

export type PickupBatchInput = { shipmentIds: string[]; pickupAddressId?: string; note?: string };

/**
 * Clean one batch request: trim ids, drop blanks and duplicates, refuse an
 * empty or over-large selection. Returns the ids in request order.
 */
export function normalizePickupBatch(input: PickupBatchInput | null | undefined): { shipmentIds: string[]; pickupAddressId: string | null; note: string | null } {
  const raw = Array.isArray(input?.shipmentIds) ? input.shipmentIds : [];
  const ids = Array.from(new Set(raw.map((id) => String(id ?? "").trim()).filter(Boolean)));
  if (!ids.length) throw new Error("Select at least one parcel for pickup.");
  if (ids.length > PICKUP_BATCH_MAX_SHIPMENTS) {
    throw new Error(`A pickup batch can hold at most ${PICKUP_BATCH_MAX_SHIPMENTS} parcels.`);
  }
  const pickupAddressId = String(input?.pickupAddressId ?? "").trim() || null;
  const noteText = String(input?.note ?? "").trim();
  if (noteText.length > PICKUP_BATCH_NOTE_MAX) throw new Error(`The pickup note is longer than ${PICKUP_BATCH_NOTE_MAX} characters.`);
  return { shipmentIds: ids, pickupAddressId, note: noteText || null };
}

/** A batch handover note follows the same limit. */
export function normalizeHandoverNote(note: string | null | undefined): string | null {
  const text = String(note ?? "").trim();
  if (text.length > PICKUP_BATCH_NOTE_MAX) throw new Error(`The handover note is longer than ${PICKUP_BATCH_NOTE_MAX} characters.`);
  return text || null;
}
