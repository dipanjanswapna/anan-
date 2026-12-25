/**
 * Pure pickup-address policy: allowed types, booking eligibility and what a
 * seller edit may do to an Admin verification state.
 *
 * Rules:
 * - Only an Admin review sets VERIFIED / REJECTED / FLAGGED / SUSPENDED.
 * - A seller edit never clears a block. Editing a VERIFIED pickup sends it
 *   back to PENDING because the verified facts changed.
 * - Booking may use UNVERIFIED, PENDING or VERIFIED pickups; REJECTED,
 *   FLAGGED and SUSPENDED pickups are refused before any provider call.
 */

export const PICKUP_TYPES = ["SHOP", "MAIN_WAREHOUSE", "BRANCH", "PICKUP_POINT", "RETURN", "FULFILLMENT", "OTHER"] as const;
export type PickupType = (typeof PICKUP_TYPES)[number];

export type PickupVerification = "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED" | "FLAGGED" | "SUSPENDED";

export const ADMIN_REVIEW_DECISIONS = {
  VERIFY: "VERIFIED",
  REJECT: "REJECTED",
  FLAG: "FLAGGED",
  SUSPEND: "SUSPENDED",
} as const;
export type AdminReviewDecision = keyof typeof ADMIN_REVIEW_DECISIONS;

export function normalizePickupType(value: unknown): PickupType {
  const text = String(value ?? "").trim().toUpperCase();
  return (PICKUP_TYPES as readonly string[]).includes(text) ? (text as PickupType) : "SHOP";
}

/** Booking eligibility: blocked states are refused; the rest may book. */
export function pickupUsableForBooking(status: string | null | undefined): boolean {
  const text = String(status ?? "UNVERIFIED").trim().toUpperCase();
  return text !== "REJECTED" && text !== "FLAGGED" && text !== "SUSPENDED";
}

/** A seller edit can never verify or unblock a pickup. */
export function verificationAfterSellerEdit(previous: string | null | undefined, criticalChanged: boolean): PickupVerification {
  const prev = String(previous ?? "UNVERIFIED").toUpperCase() as PickupVerification;
  if (prev === "REJECTED" || prev === "FLAGGED" || prev === "SUSPENDED") return prev;
  if (prev === "VERIFIED") return criticalChanged ? "PENDING" : "VERIFIED";
  return "PENDING";
}

/** Review decisions that must carry a reason: reject, flag, suspend. */
export function reviewNeedsReason(decision: string): boolean {
  return decision !== "VERIFY";
}

/** Basic weekday list cleanup; unknown words are dropped, order kept. */
export function normalizePickupDays(value: unknown): string[] {
  const days = new Set(["SAT", "SUN", "MON", "TUE", "WED", "THU", "FRI"]);
  const list = Array.isArray(value) ? value : [];
  const out: string[] = [];
  for (const item of list) {
    const text = String(item ?? "").trim().toUpperCase().slice(0, 3);
    if (days.has(text) && !out.includes(text)) out.push(text);
  }
  return out;
}

/** Accept HH:MM 24-hour times only; anything else is refused, not guessed. */
export function normalizePickupTime(value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : null;
}
