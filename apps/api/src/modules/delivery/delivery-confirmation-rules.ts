import { createHash, randomInt, timingSafeEqual } from "node:crypto";
/**
 * Delivery confirmation rules. States:
 * PENDING (PIN issued, out for delivery) → PIN_CONFIRMED (rider entered the
 * customer's PIN) | COURIER_DELIVERED (courier webhook) → CUSTOMER_CONFIRMED
 * ("পণ্য পেয়েছি") | AUTO_CONFIRMED (after admin-set hours, no dispute) |
 * DISPUTED ("পাইনি/সমস্যা") | ADMIN_CONFIRMED (manual, reason + audit).
 * Seller payable + loyalty points are released only after a confirmed state;
 * a dispute freezes both.
 */
export const CONFIRMED_STATES = ["PIN_CONFIRMED", "CUSTOMER_CONFIRMED", "AUTO_CONFIRMED", "ADMIN_CONFIRMED"] as const;
export const PIN_TTL_HOURS = 72;
export const PIN_MAX_ATTEMPTS = 5;
export const DEFAULT_AUTO_CONFIRM_HOURS = 48;
export function isConfirmed(status: string): boolean { return (CONFIRMED_STATES as readonly string[]).includes(status); }
export function payoutBlocked(status: string | null | undefined): boolean {
  return status === "DISPUTED" || status === "PENDING" || status === "COURIER_DELIVERED";
}
export function generatePin(): string { return String(randomInt(100000, 1000000)); }
export function hashPin(sellerOrderId: string, pin: string): string {
  return createHash("sha256").update(`anan-delivery-pin:${sellerOrderId}:${pin}`).digest("hex");
}
export function verifyPinHash(sellerOrderId: string, pin: string, storedHash: string): boolean {
  const a = Buffer.from(hashPin(sellerOrderId, pin)); const b = Buffer.from(storedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}
export type PinCheck = { ok: boolean; code: "OK" | "WRONG_PIN" | "EXPIRED" | "LOCKED" | "ALREADY_CONFIRMED" | "DISPUTED"; messageBn: string; messageEn: string };
export function checkPin(input: { status: string; pinHash: string | null; pinExpiresAt: Date | null; pinAttempts: number; sellerOrderId: string; pin: string; now: Date }): PinCheck {
  if (isConfirmed(input.status)) return { ok: false, code: "ALREADY_CONFIRMED", messageBn: "ডেলিভারি আগেই নিশ্চিত করা হয়েছে।", messageEn: "Delivery is already confirmed." };
  if (input.status === "DISPUTED") return { ok: false, code: "DISPUTED", messageBn: "এই ডেলিভারি নিয়ে বিরোধ চলছে — Admin দেখবেন।", messageEn: "This delivery is disputed; Admin will review." };
  if (input.pinAttempts >= PIN_MAX_ATTEMPTS) return { ok: false, code: "LOCKED", messageBn: "অনেকবার ভুল PIN দেওয়া হয়েছে। নতুন PIN পাঠাতে বলুন।", messageEn: "Too many wrong PIN attempts. Ask for a new PIN." };
  if (!input.pinHash || !input.pinExpiresAt || input.pinExpiresAt <= input.now)
    return { ok: false, code: "EXPIRED", messageBn: "PIN-এর মেয়াদ শেষ। নতুন PIN পাঠানো হচ্ছে।", messageEn: "PIN expired. A new PIN will be sent." };
  if (!/^\d{6}$/.test(input.pin) || !verifyPinHash(input.sellerOrderId, input.pin, input.pinHash))
    return { ok: false, code: "WRONG_PIN", messageBn: "PIN মিলছে না। কাস্টমারের কাছ থেকে আবার জেনে নিন।", messageEn: "PIN does not match. Ask the customer again." };
  return { ok: true, code: "OK", messageBn: "ডেলিভারি নিশ্চিত হয়েছে।", messageEn: "Delivery confirmed." };
}
export function autoConfirmDue(input: { status: string; courierDeliveredAt: Date | null; now: Date; autoConfirmHours?: number }): boolean {
  if (input.status !== "COURIER_DELIVERED" || !input.courierDeliveredAt) return false;
  const hours = input.autoConfirmHours ?? DEFAULT_AUTO_CONFIRM_HOURS;
  return input.now.getTime() - input.courierDeliveredAt.getTime() >= hours * 3600_000;
}
