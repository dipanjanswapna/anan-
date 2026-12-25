/**
 * One Bangladeshi phone normalizer for the whole API.
 *
 * Accepts local (01XXXXXXXXX), +880 1XXXXXXXXX, 880 1XXXXXXXXX and
 * 00880 1XXXXXXXXX forms and returns the local 11-digit form. Junk letters are
 * dropped; the result is not claimed valid until `isValidBdMobile` says so.
 */
export function normalizeBdPhone(value: unknown): string {
  let digits = String(value ?? "").replace(/[^0-9]/g, "");
  if (digits.startsWith("00880") && digits.length >= 15) digits = `0${digits.slice(5)}`;
  else if (digits.startsWith("880") && digits.length >= 13) digits = `0${digits.slice(3)}`;
  return digits;
}

/** True for a local 11-digit BD mobile number (01[3-9]XXXXXXXX). */
export function isValidBdMobile(value: unknown): boolean {
  return /^01[3-9]\d{8}$/.test(normalizeBdPhone(value));
}
