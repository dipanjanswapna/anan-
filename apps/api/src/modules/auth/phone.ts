/**
 * Bangladesh phone helpers.
 *
 * Seeded demo accounts store the local form (`01700000000`) while the OTP API
 * stores E.164 (`+8801700000000`). Every lookup goes through these helpers so
 * the same person is one account, not two.
 */

/** `01700000000`, `8801700000000`, `+8801700000000` → `+8801700000000`. */
export function toE164Bd(input: string): string {
  const digits = input.replace(/\D/g, "");
  let local: string | null = null;
  if (digits.startsWith("880")) local = `0${digits.slice(3)}`;
  else if (digits.startsWith("0")) local = digits;
  else if (digits.length === 10) local = `0${digits}`;

  if (!local || local.length !== 11) return input.trim();
  return `+880${local.slice(1)}`;
}

/** Both stored shapes for one number, newest canonical form first. */
export function bdPhoneVariants(input: string): string[] {
  const e164 = toE164Bd(input);
  if (!e164.startsWith("+880") || e164.length !== 14) return [input.trim()];
  return [e164, `0${e164.slice(4)}`];
}

/** Comparable digits, always in the local `01XXXXXXXXX` shape. */
export function normalizePhoneForCompare(input: string): string {
  const digits = input.replace(/\D/g, "");
  return digits.startsWith("880") ? `0${digits.slice(3)}` : digits;
}
