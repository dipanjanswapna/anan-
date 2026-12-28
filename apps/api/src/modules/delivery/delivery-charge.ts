/**
 * Delivery-charge governance: who decides what, in one pure module.
 *
 * ADMIN owns the policy (zones, base fee, extra weight fee, free threshold,
 * cap, COD fee, whether sellers may override and within which bounds, and
 * who pays return delivery). SELLER chooses a per-store mode inside those
 * bounds. CUSTOMER sees the per-seller breakdown before ordering; the
 * server quote (customer-commerce pricedCheckout) is the only authority
 * and snapshots zone/base/weight/COD/bearer/reason on the seller order.
 *
 * Money is integer paisa. The DEFAULT_* values below are editable
 * fallbacks used only when the database has no admin row yet — they are
 * labelled as defaults in the Admin UI, never silently seeded.
 */
import { normalizeDivision, type DeliveryRateRow } from "../customers/delivery-pricing";

export const ZONE_INSIDE_DHAKA = "INSIDE_DHAKA";
export const ZONE_OUTSIDE_DHAKA = "OUTSIDE_DHAKA";
export type DeliveryZone = typeof ZONE_INSIDE_DHAKA | typeof ZONE_OUTSIDE_DHAKA;

/** Editable code fallbacks (Admin UI can save real rows over these). */
export const DEFAULT_ZONE_RATES: Record<DeliveryZone, DeliveryRateRow> = {
  INSIDE_DHAKA: { division: ZONE_INSIDE_DHAKA, feePaisa: 6000n, freeAboveSubtotalPaisa: 100000n, weightFeePerStepPaisa: 1000n, minDays: 1, maxDays: 3 },
  OUTSIDE_DHAKA: { division: ZONE_OUTSIDE_DHAKA, feePaisa: 12000n, freeAboveSubtotalPaisa: 100000n, weightFeePerStepPaisa: 1000n, minDays: 2, maxDays: 5 },
};

export type DeliveryChargePolicy = {
  sellerOverrideAllowed: boolean;
  sellerMinFeePaisa: bigint;
  sellerMaxFeePaisa: bigint;
  /** Customer-facing cap on one shipment's gross fee. Null = no cap. */
  maxDeliveryFeePaisa: bigint | null;
  /** Per-shipment COD fee added on top; free delivery never waives it. */
  codFeePaisa: bigint;
  /** Platform free-delivery threshold per seller shipment. Null = off. */
  freeAboveSubtotalPaisa: bigint | null;
  /** First grams included in the base fee (default 1 kg). */
  includedWeightGrams: number;
  /** Assumed weight per unit when a product/variant has none. */
  defaultWeightGrams: number;
  returnSellerFaultPayer: string;
  returnChangeOfMindPayer: string;
  isFallback: boolean;
};

export const DEFAULT_POLICY: DeliveryChargePolicy = {
  sellerOverrideAllowed: true,
  sellerMinFeePaisa: 0n,
  sellerMaxFeePaisa: 30000n,
  maxDeliveryFeePaisa: null,
  codFeePaisa: 0n,
  freeAboveSubtotalPaisa: 100000n,
  includedWeightGrams: 1000,
  defaultWeightGrams: 500,
  returnSellerFaultPayer: "SELLER",
  returnChangeOfMindPayer: "CUSTOMER",
  isFallback: true,
};

export type SellerDeliveryMode = "PLATFORM" | "OWN_FLAT" | "FREE" | "FREE_ABOVE";
export type SellerDeliverySetting = {
  mode: SellerDeliveryMode;
  insideDhakaFeePaisa: bigint | null;
  outsideDhakaFeePaisa: bigint | null;
  freeAbovePaisa: bigint | null;
};
export const PLATFORM_SELLER_SETTING: SellerDeliverySetting = {
  mode: "PLATFORM", insideDhakaFeePaisa: null, outsideDhakaFeePaisa: null, freeAbovePaisa: null,
};

/**
 * Zone from the address district first (Dhaka district = inside Dhaka),
 * then division text. A Dhaka-division address in Gazipur/Narayanganj is
 * OUTSIDE — the old division-only pricing charged it the city rate.
 */
export function resolveDeliveryZone(address: { district?: string | null; division?: string | null }): DeliveryZone {
  const district = normalizeDivision(address.district);
  if (district === "DHAKA") return ZONE_INSIDE_DHAKA;
  if (district) return ZONE_OUTSIDE_DHAKA;
  return normalizeDivision(address.division) === "DHAKA" ? ZONE_INSIDE_DHAKA : ZONE_OUTSIDE_DHAKA;
}

/**
 * Rate for a zone: exact zone row, then legacy division row, then legacy
 * DEFAULT row, then the editable code fallback. Never fails closed with
 * a 503 just because Admin has not saved a row yet.
 */
export function resolveZoneRate(
  rates: DeliveryRateRow[],
  zone: DeliveryZone,
  division?: string | null,
): { rate: DeliveryRateRow; isFallback: boolean } {
  const byKey = (key: string) => rates.find((r) => normalizeDivision(r.division) === key);
  const exact = byKey(zone);
  if (exact) return { rate: exact, isFallback: false };
  const legacyDivision = division ? byKey(normalizeDivision(division)) : undefined;
  if (legacyDivision) return { rate: legacyDivision, isFallback: false };
  const legacyDefault = byKey("DEFAULT");
  if (legacyDefault) return { rate: legacyDefault, isFallback: false };
  return { rate: DEFAULT_ZONE_RATES[zone], isFallback: true };
}

/** Extra weight fee: per started 500 g above the included weight. */
export function weightFeePaisa(billableGrams: number, includedGrams: number, feePerStepPaisa: bigint): bigint {
  if (feePerStepPaisa <= 0n || billableGrams <= includedGrams) return 0n;
  return feePerStepPaisa * BigInt(Math.ceil((billableGrams - includedGrams) / 500));
}

export type SellerSettingError = { field: string; message: string };

/** Inline, field-level validation for a seller setting inside admin bounds. */
export function validateSellerSetting(
  setting: SellerDeliverySetting,
  policy: DeliveryChargePolicy,
): SellerSettingError[] {
  const errors: SellerSettingError[] = [];
  if (setting.mode !== "PLATFORM" && !policy.sellerOverrideAllowed) {
    errors.push({ field: "mode", message: "ANAN admin has turned off seller delivery overrides. Use the platform rate." });
    return errors;
  }
  if (setting.mode === "OWN_FLAT") {
    const check = (field: string, value: bigint | null, label: string) => {
      if (value === null) errors.push({ field, message: `Enter your ${label} delivery charge.` });
      else if (value < policy.sellerMinFeePaisa) errors.push({ field, message: `Minimum allowed is ৳${Number(policy.sellerMinFeePaisa) / 100}.` });
      else if (value > policy.sellerMaxFeePaisa) errors.push({ field, message: `Maximum allowed is ৳${Number(policy.sellerMaxFeePaisa) / 100}.` });
    };
    check("insideDhakaFeePaisa", setting.insideDhakaFeePaisa, "inside-Dhaka");
    check("outsideDhakaFeePaisa", setting.outsideDhakaFeePaisa, "outside-Dhaka");
  }
  if (setting.mode === "FREE_ABOVE" && (setting.freeAbovePaisa === null || setting.freeAbovePaisa <= 0n)) {
    errors.push({ field: "freeAbovePaisa", message: "Enter the order amount above which delivery is free." });
  }
  return errors;
}

/** Setting that actually prices: an out-of-bounds/disallowed override falls back to platform. */
export function effectiveSellerSetting(
  setting: SellerDeliverySetting | null | undefined,
  policy: DeliveryChargePolicy,
): SellerDeliverySetting {
  if (!setting || setting.mode === "PLATFORM") return PLATFORM_SELLER_SETTING;
  return validateSellerSetting(setting, policy).length ? PLATFORM_SELLER_SETTING : setting;
}

/** Who bears the waived part + customer remainder, for the order snapshot. */
export function deliveryBearer(input: {
  customerFeePaisa: bigint;
  sellerSharePaisa: bigint;
  platformSharePaisa: bigint;
}): string {
  const parts: string[] = [];
  if (input.customerFeePaisa > 0n) parts.push("CUSTOMER");
  if (input.sellerSharePaisa > 0n) parts.push("SELLER");
  if (input.platformSharePaisa > 0n) parts.push("PLATFORM");
  return parts.length ? parts.join("+") : "CUSTOMER";
}

/** Return-delivery payer from the admin policy. Fault/damaged vs change of mind. */
export function returnDeliveryPayer(reason: string | null | undefined, policy: DeliveryChargePolicy): string {
  const text = (reason ?? "").toLowerCase();
  const sellerFault = /damag|defect|wrong|broken|fault|ভাঙা|ত্রুটি|ভুল/.test(text);
  return sellerFault ? policy.returnSellerFaultPayer : policy.returnChangeOfMindPayer;
}

/** Taka left to reach a free-delivery threshold (null = no threshold / already free). */
export function freeDeliveryRemainingPaisa(subtotalPaisa: bigint, thresholdPaisa: bigint | null): bigint | null {
  if (thresholdPaisa === null || subtotalPaisa >= thresholdPaisa) return null;
  return thresholdPaisa - subtotalPaisa;
}
