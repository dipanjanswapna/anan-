/**
 * GTIN (EAN/UPC) validation — the check-digit maths every barcode uses.
 *
 * A GTIN is 8 (EAN-8), 12 (UPC-A), 13 (EAN-13) or 14 (ITF-14) digits. The last
 * digit is computed from the others: from the right, digits in odd positions
 * (counting the check digit itself as position 1) are ×3, even positions ×1;
 * the check digit makes the total a multiple of 10. A seller-typed barcode
 * that fails this is a typo, not a barcode, so the API refuses it. The
 * server-generated 89… barcodes also use this, so every stored barcode is a
 * real, scannable GTIN.
 */

export const GTIN_LENGTHS = [8, 12, 13, 14] as const;

export function isGtinLength(value: string): boolean {
  return (GTIN_LENGTHS as readonly number[]).includes(value.length);
}

/** The check digit for the given digits (without check digit). */
export function gtinCheckDigit(digitsWithoutCheck: string): string {
  let sum = 0;
  // Walk right-to-left; the digit next to the check digit is ×3.
  for (let index = 0; index < digitsWithoutCheck.length; index += 1) {
    const digit = digitsWithoutCheck.charCodeAt(digitsWithoutCheck.length - 1 - index) - 48;
    sum += index % 2 === 0 ? digit * 3 : digit;
  }
  return String((10 - (sum % 10)) % 10);
}

/** True when the value is all digits, a valid GTIN length, and passes the check. */
export function isValidGtin(value: string): boolean {
  if (!/^\d+$/.test(value) || !isGtinLength(value)) return false;
  return gtinCheckDigit(value.slice(0, -1)) === value.slice(-1);
}

/** Append the correct check digit to a digit string (used for generated codes). */
export function withGtinCheckDigit(body: string): string {
  return body + gtinCheckDigit(body);
}
