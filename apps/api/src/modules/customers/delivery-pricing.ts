/**
 * Delivery pricing rules.
 *
 * The checkout prices delivery from the `DeliveryRate` table, one row per
 * destination division plus a `DEFAULT` fallback. Addresses are free text, so
 * the division is normalised (case, punctuation, common English spellings and
 * Bangla names) before lookup. Everything here is pure so the fee rules are
 * unit-testable without a database.
 */

export const DEFAULT_DIVISION_KEY = "DEFAULT";

export type DeliveryRateRow = {
  division: string;
  feePaisa: bigint;
  freeAboveSubtotalPaisa: bigint | null;
  /** Extra fee per started 500 g of billable weight. 0 = weight is free. */
  weightFeePerStepPaisa?: bigint | null;
  minDays: number;
  maxDays: number;
};

export type DeliveryPrice = {
  feePaisa: bigint;
  freeShippingApplied: boolean;
  minDays: number;
  maxDays: number;
};

const DIVISION_ALIASES: Record<string, string> = {
  dhaka: "DHAKA",
  dacca: "DHAKA",
  "ঢাকা": "DHAKA",
  chattogram: "CHATTOGRAM",
  chittagong: "CHATTOGRAM",
  "চট্টগ্রাম": "CHATTOGRAM",
  khulna: "KHULNA",
  "খুলনা": "KHULNA",
  rajshahi: "RAJSHAHI",
  "রাজশাহী": "RAJSHAHI",
  sylhet: "SYLHET",
  "সিলেট": "SYLHET",
  barishal: "BARISHAL",
  barisal: "BARISHAL",
  "বরিশাল": "BARISHAL",
  rangpur: "RANGPUR",
  "রংপুর": "RANGPUR",
  mymensingh: "MYMENSINGH",
  maimansingh: "MYMENSINGH",
  "ময়মনসিংহ": "MYMENSINGH",
};

/** Canonical division key, or "" when the address does not name one we know. */
export function normalizeDivision(value: string | null | undefined): string {
  const cleaned = (value ?? "").trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  const alias = DIVISION_ALIASES[cleaned.toLowerCase()] ?? DIVISION_ALIASES[cleaned];
  if (alias) return alias;
  return cleaned.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/**
 * Exact division first, then the `DEFAULT` fallback row, then null. No row is
 * guessed from another division: an unknown address must not be charged a fee
 * that belongs to somewhere else.
 */
export function resolveDeliveryRate(rates: DeliveryRateRow[], division: string | null | undefined): DeliveryRateRow | null {
  const wanted = normalizeDivision(division);
  const exact = wanted ? rates.find((rate) => normalizeDivision(rate.division) === wanted) : undefined;
  if (exact) return exact;
  return rates.find((rate) => normalizeDivision(rate.division) === DEFAULT_DIVISION_KEY) ?? null;
}

/** Fee for one seller shipment at this subtotal. */
export function priceDelivery(rate: DeliveryRateRow, subtotalPaisa: bigint): DeliveryPrice {
  const eligible = rate.freeAboveSubtotalPaisa !== null && subtotalPaisa >= rate.freeAboveSubtotalPaisa;
  return {
    feePaisa: eligible ? 0n : rate.feePaisa,
    freeShippingApplied: eligible,
    minDays: rate.minDays,
    maxDays: rate.maxDays,
  };
}
