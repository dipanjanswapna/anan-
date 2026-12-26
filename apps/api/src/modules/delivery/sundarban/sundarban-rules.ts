/** Pure Sundarban manual courier rules. No database, no network. */

export const SUNDARBAN_MAX_PARCELS = 200;
export const SUNDARBAN_MIN_WEIGHT_GRAMS = 200;
export const SUNDARBAN_MAX_WEIGHT_GRAMS = 15000;
export const SUNDARBAN_DEFAULT_WEIGHT_GRAMS_PER_UNIT = 500;
export const SUNDARBAN_NOTE_MAX = 300;
export const SUNDARBAN_HANDOVER_NOTE_MAX = 500;
export const SUNDARBAN_COD_FEE_PERCENT = 1;

export type SundarbanCostRateTable = {
  weightSlabs: { maxGrams: number; pricePaisa: number }[];
  codFeePercent: number;
  homeDeliveryPaisa: number;
};

export const DEFAULT_SUNDARBAN_RATE_TABLE: SundarbanCostRateTable = {
  weightSlabs: [
    { maxGrams: 500, pricePaisa: 6000 },
    { maxGrams: 1000, pricePaisa: 8000 },
    { maxGrams: 2000, pricePaisa: 11000 },
    { maxGrams: 5000, pricePaisa: 16000 },
    { maxGrams: 15000, pricePaisa: 25000 },
  ],
  codFeePercent: 1,
  homeDeliveryPaisa: 0,
};

export function clampWeight(grams: number): number {
  const n = Number.isFinite(grams) ? Math.round(grams) : SUNDARBAN_MIN_WEIGHT_GRAMS;
  return Math.max(SUNDARBAN_MIN_WEIGHT_GRAMS, Math.min(SUNDARBAN_MAX_WEIGHT_GRAMS, n));
}

export function estimateWeightGrams(items: { quantity?: number }[]): number {
  const total = (items ?? []).reduce((sum, item) => sum + (item.quantity ?? 1) * SUNDARBAN_DEFAULT_WEIGHT_GRAMS_PER_UNIT, 0);
  return clampWeight(total || SUNDARBAN_MIN_WEIGHT_GRAMS);
}

export function calculateSundarbanCost(input: { weightGrams: number; codAmountPaisa: number; homeDelivery: boolean }, rates: SundarbanCostRateTable = DEFAULT_SUNDARBAN_RATE_TABLE): { deliveryPaisa: number; codFeePaisa: number; homeDeliveryPaisa: number; totalPaisa: number } {
  const weight = clampWeight(input.weightGrams);
  const slab = rates.weightSlabs.find((s) => weight <= s.maxGrams) ?? rates.weightSlabs[rates.weightSlabs.length - 1];
  const deliveryPaisa = slab?.pricePaisa ?? 0;
  const codFeePaisa = input.codAmountPaisa > 0 ? Math.round((input.codAmountPaisa * (rates.codFeePercent ?? 0)) / 100) : 0;
  const homeDeliveryPaisa = input.homeDelivery ? (rates.homeDeliveryPaisa ?? 0) : 0;
  return { deliveryPaisa, codFeePaisa, homeDeliveryPaisa, totalPaisa: deliveryPaisa + codFeePaisa + homeDeliveryPaisa };
}

export function normalizeTrackingImportRow(input: { cnNumber?: string; status?: string; note?: string }): { cnNumber: string; status: string; note: string | null } {
  const cn = String(input?.cnNumber ?? "").trim();
  if (!cn) throw new Error("CN number is required.");
  const status = String(input?.status ?? "").trim().toUpperCase();
  if (!status) throw new Error("Status is required.");
  const noteText = String(input?.note ?? "").trim();
  return { cnNumber: cn, status, note: noteText ? noteText.slice(0, 500) : null };
}

export function normalizeReturnInput(input: { itemIds?: string[]; sellerOrderIds?: string[]; cnNumbers?: string[]; note?: string; evidence?: string; returnedAt?: string }): { itemIds: string[]; sellerOrderIds: string[]; cnNumbers: string[]; note: string | null; evidence: string | null; returnedAt: Date | null } {
  const itemIds = Array.from(new Set((input?.itemIds ?? []).map((id) => String(id ?? "").trim()).filter(Boolean)));
  const sellerOrderIds = Array.from(new Set((input?.sellerOrderIds ?? []).map((id) => String(id ?? "").trim()).filter(Boolean)));
  const cnNumbers = Array.from(new Set((input?.cnNumbers ?? []).map((id) => String(id ?? "").trim()).filter(Boolean)));
  if (!itemIds.length && !sellerOrderIds.length && !cnNumbers.length) throw new Error("Select at least one item, order, or CN to return.");
  const noteText = String(input?.note ?? "").trim();
  const evidenceText = String(input?.evidence ?? "").trim();
  const returnedAt = input?.returnedAt ? new Date(input.returnedAt) : null;
  if (returnedAt && Number.isNaN(returnedAt.getTime())) throw new Error("Invalid return date.");
  return { itemIds, sellerOrderIds, cnNumbers, note: noteText ? noteText.slice(0, 500) : null, evidence: evidenceText ? evidenceText.slice(0, 1000) : null, returnedAt };
}

export function normalizeCodReconciliationRow(input: { invoiceNo?: string; settledAmountPaisa?: number }): { invoiceNo: string; settledAmountPaisa: number } {
  const invoice = String(input?.invoiceNo ?? "").trim();
  if (!invoice) throw new Error("Invoice number is required.");
  const amount = Number(input?.settledAmountPaisa);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Settled amount must be a non-negative number.");
  return { invoiceNo: invoice, settledAmountPaisa: Math.round(amount) };
}
