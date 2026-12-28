/**
 * Public delivery estimate: the same engine the checkout uses, on a single
 * destination + subtotal (+ optional weight and product).
 *
 * The product page postcode check and public `/delivery/quote` both call this
 * function, so the public numbers cannot drift from the checkout pricing:
 * zone fee, weight steps, the legacy free-above threshold, minimum-order rules
 * and product rules all go through `priceShipmentDelivery`. Coupon shipping
 * benefits still need a real cart and are resolved at `/checkout/quote`.
 */
import type { DeliveryRateRow } from "../customers/delivery-pricing";
import {
  priceShipmentDelivery,
  type MinOrderRuleInput,
  type ProductDeliveryRuleInput,
  type ShipmentLineForDelivery,
  type SubsidyFunding,
} from "../customers/free-delivery-engine";

export type PublicDeliveryRateRow = DeliveryRateRow & {
  weightFeePerStepPaisa?: bigint | null;
};

export type PublicDeliveryRuleRow = {
  id: string;
  kind: string;
  scope: string;
  funding: string;
  sellerSharePercent: number | null;
  allowCouponsOnTop: boolean;
  thresholdPaisa: bigint | null;
  minQuantity: number;
  minOrderPaisa: bigint | null;
  maxSubsidyPaisa: bigint | null;
  divisions: string[];
  sellerId: string | null;
  targets: { kind: string; targetId: string; mode: string }[];
};

export type PublicDeliveryEstimate = {
  feePaisa: bigint;
  baseFeePaisa: bigint;
  weightFeePaisa: bigint;
  /** Fee before any free-delivery offer: zone fee + weight charge. */
  feeBeforeDiscountPaisa: bigint;
  freeShippingApplied: boolean;
  subsidy: { source: string; ruleId: string | null; amountPaisa: bigint; funding: string } | null;
  billableWeightGrams: number;
  minDays: number;
  maxDays: number;
};

/** Shared converter for an Admin/seller rule row → minimum-order engine input. */
export function toMinOrderRuleInput(rule: PublicDeliveryRuleRow): MinOrderRuleInput {
  return {
    id: rule.id,
    thresholdPaisa: rule.thresholdPaisa ?? 0n,
    divisions: rule.divisions,
    sellerIds: rule.targets.filter((t) => t.kind === "SELLER" && t.mode === "INCLUDE").map((t) => t.targetId),
    categoryIds: rule.targets.filter((t) => t.kind === "CATEGORY" && t.mode === "INCLUDE").map((t) => t.targetId),
    maxSubsidyPaisa: rule.maxSubsidyPaisa,
    eligibility: rule.targets.map((t) => ({ kind: t.kind, targetId: t.targetId, mode: t.mode })),
    allowCouponsOnTop: rule.allowCouponsOnTop,
    funding: (rule.funding === "SELLER" ? "SELLER" : "PLATFORM") as SubsidyFunding,
  };
}

/** Shared converter for an Admin/seller rule row → product engine input. */
export function toProductRuleInput(rule: PublicDeliveryRuleRow): ProductDeliveryRuleInput {
  return {
    id: rule.id,
    scope: rule.scope === "WHOLE_SHIPMENT" ? "WHOLE_SHIPMENT" : "ELIGIBLE_SHARE",
    funding: (rule.funding === "PLATFORM" || rule.funding === "SELLER" ? rule.funding : "PLATFORM") as
      | "PLATFORM"
      | "SELLER"
      | "SHARED",
    sellerSharePercent: rule.sellerSharePercent,
    minQuantity: rule.minQuantity,
    minOrderPaisa: rule.minOrderPaisa,
    maxSubsidyPaisa: rule.maxSubsidyPaisa,
    divisions: rule.divisions,
    productIds: rule.targets.filter((t) => t.kind === "PRODUCT" && t.mode === "INCLUDE").map((t) => t.targetId),
    variantIds: rule.targets.filter((t) => t.kind === "VARIANT" && t.mode === "INCLUDE").map((t) => t.targetId),
    categoryIds: rule.targets.filter((t) => t.kind === "CATEGORY" && t.mode === "INCLUDE").map((t) => t.targetId),
    sellerIds: rule.targets.filter((t) => t.kind === "SELLER" && t.mode === "INCLUDE").map((t) => t.targetId),
    eligibility: rule.targets.map((t) => ({ kind: t.kind, targetId: t.targetId, mode: t.mode })),
    allowCouponsOnTop: rule.allowCouponsOnTop,
  };
}

export function quotePublicDelivery(input: {
  rate: PublicDeliveryRateRow;
  subtotalPaisa: bigint;
  weightGrams?: number | null;
  product?: {
    productId?: string | null;
    variantId?: string | null;
    categoryId?: string | null;
    sellerId?: string | null;
  };
  minOrderRules: PublicDeliveryRuleRow[];
  productRules: PublicDeliveryRuleRow[];
  includedWeightGrams?: number;
  policyFreeAbovePaisa?: bigint | null;
  maxGrossFeePaisa?: bigint | null;
}): PublicDeliveryEstimate {
  const { rate } = input;
  const subtotal = input.subtotalPaisa < 0n ? 0n : input.subtotalPaisa;
  const weight = input.weightGrams && input.weightGrams > 0 ? Math.min(Math.trunc(input.weightGrams), 1_000_000) : null;
  const sellerId = input.product?.sellerId ?? null;
  const sellerMatches = (rule: PublicDeliveryRuleRow) => rule.sellerId === null || (sellerId !== null && rule.sellerId === sellerId);

  const legacyRule: MinOrderRuleInput | null =
    rate.freeAboveSubtotalPaisa !== null
      ? {
          id: `legacy:${rate.division}`,
          thresholdPaisa: rate.freeAboveSubtotalPaisa,
          divisions: [],
          sellerIds: [],
          categoryIds: [],
          maxSubsidyPaisa: null,
          eligibility: [],
          funding: "PLATFORM",
        }
      : null;
  const policyRule: MinOrderRuleInput | null = input.policyFreeAbovePaisa != null
    ? { id: "policy:free-above", thresholdPaisa: input.policyFreeAbovePaisa, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "PLATFORM" }
    : null;
  const minOrderRules = [
    ...(legacyRule ? [legacyRule] : []),
    ...(policyRule ? [policyRule] : []),
    ...input.minOrderRules.filter((rule) => rule.kind === "MIN_ORDER" && sellerMatches(rule)).map(toMinOrderRuleInput),
  ];
  const productRules = input.productRules
    .filter((rule) => rule.kind === "PRODUCT" && sellerMatches(rule))
    .map(toProductRuleInput);

  const line: ShipmentLineForDelivery = {
    productId: input.product?.productId ?? "",
    variantId: input.product?.variantId ?? null,
    categoryId: input.product?.categoryId ?? "",
    sellerId: sellerId ?? "",
    quantity: 1,
    netPaisa: subtotal,
    weightGrams: weight,
    lengthMm: null,
    widthMm: null,
    heightMm: null,
  };
  const stepFee = rate.weightFeePerStepPaisa ?? 0n;
  const priced = priceShipmentDelivery({
    lines: [line],
    division: rate.division,
    feePaisa: rate.feePaisa,
    minOrderRules,
    productRules,
    couponShippingPercent: 0,
    couponCampaignId: null,
    couponFunding: "PLATFORM",
    weightFeePerStepPaisa: stepFee,
    includedWeightGrams: input.includedWeightGrams ?? 1000,
    maxGrossFeePaisa: input.maxGrossFeePaisa ?? null,
  });
  const weightFeePaisa = priced.weightFeePaisa;
  return {
    feePaisa: priced.finalFeePaisa,
    baseFeePaisa: rate.feePaisa,
    weightFeePaisa,
    feeBeforeDiscountPaisa: priced.finalFeePaisa + priced.totalSubsidyPaisa,
    freeShippingApplied: priced.freeShippingApplied,
    subsidy: priced.subsidy
      ? {
          source: priced.subsidy.source,
          ruleId: priced.subsidy.ruleId,
          amountPaisa: priced.subsidy.amountPaisa,
          funding: priced.subsidy.funding,
        }
      : null,
    billableWeightGrams: priced.billableWeightGrams,
    minDays: rate.minDays,
    maxDays: rate.maxDays,
  };
}

/** Parse a bounded whole-gram weight from a query string; invalid input is 0. */
export function parseWeightGrams(raw: string | null | undefined): number {
  const value = (raw ?? "").trim();
  if (!/^\d{1,7}$/.test(value)) return 0;
  return Math.min(1_000_000, Number(value));
}
