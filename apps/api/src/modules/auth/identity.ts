import { toE164Bd } from "./phone";

/**
 * One account, two login identities.
 *
 * Every lookup and every uniqueness check goes through these helpers. A user
 * who signs up with an email and later adds a phone number keeps one User row,
 * one cart, one order history and one wallet.
 */

export const EMAIL_MAX = 254;

/** Lower-case and trim so `Ayesha@Example.COM` and `ayesha@example.com` match. */
export function normalizeEmail(input: string): string {
  return input.normalize("NFKC").trim().toLowerCase();
}

export function isEmailShape(input: string): boolean {
  const value = normalizeEmail(input);
  return value.length <= EMAIL_MAX && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

/** True when the identifier looks like a mobile number rather than an email. */
export function looksLikePhone(input: string): boolean {
  return /^\+?[\d][\d\s-]{6,}$/.test(input.trim());
}

/**
 * Canonical phone key. Bangladesh numbers become `+8801XXXXXXXXX`; other
 * international numbers keep their `+` and digits so a supported foreign
 * number is still one identity.
 */
export function normalizePhoneKey(input: string): string {
  const raw = input.trim();
  // `00880...` is the international prefix written the other way round.
  const trimmed = raw.startsWith("00") ? `+${raw.slice(2)}` : raw;
  const bangladesh = toE164Bd(trimmed);
  if (/^\+8801[3-9]\d{8}$/.test(bangladesh)) return bangladesh;
  const digits = trimmed.replace(/[^\d]/g, "");
  if (trimmed.startsWith("+") && digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return trimmed;
}

/** A number Anan can deliver an SMS to and treat as a verified identity. */
export function isVerifiablePhone(input: string): boolean {
  const key = normalizePhoneKey(input);
  return /^\+8801[3-9]\d{8}$/.test(key) || /^\+\d{8,15}$/.test(key);
}

/** `+8801712345678` -> `+8801******678`; safe to store in an audit row. */
export function maskIdentifier(input: string): string {
  if (isEmailShape(input)) {
    const [local, domain] = normalizeEmail(input).split("@");
    const head = local.slice(0, 1);
    return `${head}***@${domain}`;
  }
  const digits = input.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  return `***${digits.slice(-4)}`;
}
