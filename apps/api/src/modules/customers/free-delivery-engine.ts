/**
 * Free-delivery and shipping-subsidy rules.
 *
 * Pure functions, integer paisa only. Three mechanisms can waive part of one
 * seller shipment's delivery fee:
 *  - MIN_ORDER: eligible subtotal reaches a threshold.
 *  - PRODUCT: specific products / variants / categories / sellers qualify.
 *  - COUPON: existing coupon shipping discount percent.
 *
 * The shipment fee is discounted once, by the highest eligible benefit.
 * Product offers normally cover only the eligible lines' share of the fee;
 * a rule can opt into covering the whole shipment. Every subsidy records who
 * pays: the platform, the seller, or a shared split, and whether it came from
 * a coupon campaign.
 */

export type SubsidySource = "MIN_ORDER" | "PRODUCT" | "COUPON";
export type SubsidyFunding = "PLATFORM" | "SELLER";

export type ShipmentLineForDelivery = {
  productId: string;
  variantId: string | null;
  categoryId: string;
  sellerId: string;
  quantity: number;
  /** Net line total after product/order discounts, paisa. */
  netPaisa: bigint;
  weightGrams: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
};

export type ProductDeliveryRuleInput = {
  id: string;
  /** Deal side: may a coupon also give a shipping benefit on this shipment? */
  allowCouponsOnTop?: boolean;
  scope: "WHOLE_SHIPMENT" | "ELIGIBLE_SHARE";
  funding: "PLATFORM" | "SELLER" | "SHARED";
  sellerSharePercent: number | null;
  minQuantity: number;
  minOrderPaisa: bigint | null;
  maxSubsidyPaisa: bigint | null;
  divisions: string[];
  productIds: string[];
  variantIds: string[];
  categoryIds: string[];
  sellerIds: string[];
  eligibility: { kind: string; targetId: string; mode: string }[];
};

export type MinOrderRuleInput = {
  id: string;
  allowCouponsOnTop?: boolean;
  thresholdPaisa: bigint;
  divisions: string[];
  sellerIds: string[];
  categoryIds: string[];
  maxSubsidyPaisa: bigint | null;
  eligibility: { kind: string; targetId: string; mode: string }[];
  funding: SubsidyFunding;
};

export type DeliverySubsidy = {
  source: SubsidySource;
  ruleId: string | null;
  campaignId: string | null;
  weightSharePaisa: bigint;
  amountPaisa: bigint;
  funding: SubsidyFunding;
  sellerId: string;
  sellerSharePaisa: bigint;
  platformSharePaisa: bigint;
};

/** One coupon or automatic campaign that can waive part of the fee. */
export type CouponDeliveryInput = {
  campaignId: string;
  shippingDiscountPercent: number;
  /** Cap in paisa. Null means the percent applies to the whole fee. */
  maxShippingDiscountPaisa: bigint | null;
  funding: SubsidyFunding;
  /** Coupon side: may this coupon's shipping benefit compete with a deal? */
  combineWithShippingDiscounts?: boolean;
};

export type DeliveryPricingResult = {
  baseFeePaisa: bigint;
  weightFeePaisa: bigint;
  grossFeePaisa: bigint;
  finalFeePaisa: bigint;
  totalSubsidyPaisa: bigint;
  subsidy: DeliverySubsidy | null;
  freeShippingApplied: boolean;
  billableWeightGrams: number;
  volumetricWeightGrams: number;
};

export const VOLUMETRIC_DIVISOR = 5000;
export const WEIGHT_STEP_GRAMS = 500;

function sameDivision(a: string, b: string) {
  return a.trim().toUpperCase() === b.trim().toUpperCase();
}

function inDivisions(division: string | null | undefined, allowed: string[]) {
  if (!allowed.length) return true;
  if (!division) return false;
  return allowed.some((item) => sameDivision(item, division));
}

function eligibilityMatches(
  rows: { kind: string; targetId: string; mode: string }[],
  get: (kind: string) => string[],
) {
  if (!rows.length) return false;
  for (const row of rows) {
    const values = get(row.kind);
    const hit = values.includes(row.targetId);
    if (row.mode === "EXCLUDE" && hit) return false;
    if (row.mode === "INCLUDE" && !hit && values.length === 0) return false;
  }
  return true;
}

/** Eligible part of a shipment for a product rule: line total and quantity. */
export function eligibleProductShare(
  lines: ShipmentLineForDelivery[],
  rule: ProductDeliveryRuleInput,
  division: string | null | undefined,
) {
  if (!inDivisions(division, rule.divisions)) return { eligiblePaisa: 0n, eligibleQuantity: 0, eligibleLineCount: 0 };
  let eligiblePaisa = 0n;
  let eligibleQuantity = 0;
  let eligibleLineCount = 0;
  for (const line of lines) {
    const valuesByKind: Record<string, string[]> = {
      PRODUCT: rule.productIds,
      VARIANT: rule.variantIds,
      CATEGORY: rule.categoryIds,
      SELLER: rule.sellerIds,
    };
    const hasScope =
      rule.productIds.length > 0 ||
      rule.variantIds.length > 0 ||
      rule.categoryIds.length > 0 ||
      rule.sellerIds.length > 0 ||
      rule.eligibility.length > 0;
    // A rule qualifies a line only through rows whose kind matches that
    // dimension; INCLUDE rows in other kinds must not leak qualification.
    const lineValueFor = (kind: string) =>
      kind === "PRODUCT" ? line.productId : kind === "VARIANT" ? (line.variantId ?? "") : kind === "CATEGORY" ? line.categoryId : kind === "SELLER" ? line.sellerId : "";
    const hasIncludeRows = rule.eligibility.some((row) => row.mode === "INCLUDE");
    const excluded = rule.eligibility.some((row) => row.mode === "EXCLUDE" && row.kind !== "" && (valuesByKind[row.kind] ?? []).includes(lineValueFor(row.kind)) && row.targetId === lineValueFor(row.kind));
    const qualifies =
      !hasScope ||
      (hasIncludeRows
        ? rule.eligibility.some((row) => row.mode === "INCLUDE" && row.targetId === lineValueFor(row.kind))
        : rule.productIds.includes(line.productId) || rule.variantIds.includes(line.variantId ?? "") ||
          rule.categoryIds.includes(line.categoryId) || rule.sellerIds.includes(line.sellerId));
    const qualified = qualifies && !excluded;
    if (!qualified) continue;
    // A seller-scoped rule may only waive that seller's own lines. Shipment
    // lines already belong to one seller, so this is a guard, not a filter.
    eligiblePaisa += line.netPaisa;
    eligibleQuantity += line.quantity;
    eligibleLineCount += 1;
  }
  return { eligiblePaisa, eligibleQuantity, eligibleLineCount };
}

export function eligibleMinimumOrderShare(
  lines: ShipmentLineForDelivery[],
  rule: MinOrderRuleInput,
  division: string | null | undefined,
) {
  if (!inDivisions(division, rule.divisions)) return 0n;
  let total = 0n;
  for (const line of lines) {
    const scoped =
      (!rule.sellerIds.length || rule.sellerIds.includes(line.sellerId)) &&
      (!rule.categoryIds.length || rule.categoryIds.includes(line.categoryId));
    if (scoped) total += line.netPaisa;
  }
  return total;
}

function splitFunding(amount: bigint, funding: "PLATFORM" | "SELLER" | "SHARED", sellerSharePercent: number | null) {
  if (funding === "SELLER") return { sellerSharePaisa: amount, platformSharePaisa: 0n, funding: "SELLER" as SubsidyFunding };
  if (funding === "SHARED") {
    const percent = sellerSharePercent ?? 50;
    const sellerShare = (amount * BigInt(Math.min(100, Math.max(0, percent)))) / 100n;
    return { sellerSharePaisa: sellerShare, platformSharePaisa: amount - sellerShare, funding: "SHARED" as const };
  }
  return { sellerSharePaisa: 0n, platformSharePaisa: amount, funding: "PLATFORM" as SubsidyFunding };
}

function cap(amount: bigint, max: bigint | null) {
  if (amount < 0n) return 0n;
  return max !== null && amount > max ? max : amount;
}

/** Billable weight: max(actual, volumetric), rounded up to the step. */
export function billableWeightGrams(lines: ShipmentLineForDelivery[]) {
  let actual = 0;
  let volumetric = 0;
  for (const line of lines) {
    if (line.weightGrams) actual += line.weightGrams * line.quantity;
    if (line.lengthMm && line.widthMm && line.heightMm) {
      const cm3 = (line.lengthMm / 10) * (line.widthMm / 10) * (line.heightMm / 10);
      volumetric += Math.ceil((cm3 / VOLUMETRIC_DIVISOR) * 1000) * line.quantity;
    }
  }
  const billable = Math.max(actual, volumetric);
  return {
    billableWeightGrams: billable ? Math.ceil(billable / WEIGHT_STEP_GRAMS) * WEIGHT_STEP_GRAMS : 0,
    volumetricWeightGrams: volumetric,
  };
}

/**
 * Price one seller shipment.
 *
 * `feePaisa` is the division base fee. Candidates:
 *  - min-order rule: whole fee waived when eligible net subtotal reaches it.
 *  - product rules: eligible lines' share of the fee, or whole fee.
 *  - coupon: percent off the fee (existing coupon behaviour).
 * Highest benefit wins; the record shows the source and funding split.
 */
export function priceShipmentDelivery(input: {
  lines: ShipmentLineForDelivery[];
  division: string | null | undefined;
  feePaisa: bigint;
  minOrderRules: MinOrderRuleInput[];
  productRules: ProductDeliveryRuleInput[];
  couponShippingPercent: number;
  couponCampaignId: string | null;
  couponFunding: SubsidyFunding;
  /** Optional cap on the coupon shipping discount, in paisa. */
  couponMaxShippingDiscountPaisa?: bigint | null;
  /** Automatic campaigns that also waive part of the fee, best wins. */
  couponCampaigns?: CouponDeliveryInput[];
  /** Coupon side of a combination for the typed coupon's shipping benefit. */
  couponCombineWithShippingDiscounts?: boolean;
  weightFeePerStepPaisa: bigint;
  /** Grams included in the base fee before weight charging starts. */
  includedWeightGrams?: number;
  /** Admin cap on the customer-facing gross fee. Null/undefined = no cap. */
  maxGrossFeePaisa?: bigint | null;
}) {
  const fee = input.feePaisa;
  const { billableWeightGrams: billable, volumetricWeightGrams: volumetric } = billableWeightGrams(input.lines);
  const included = Math.max(0, input.includedWeightGrams ?? 0);
  const weightFee = input.weightFeePerStepPaisa > 0n && billable > included
    ? input.weightFeePerStepPaisa * BigInt(Math.ceil((billable - included) / WEIGHT_STEP_GRAMS))
    : 0n;
  const uncappedGross = fee + weightFee;
  const grossFee = input.maxGrossFeePaisa != null && uncappedGross > input.maxGrossFeePaisa
    ? input.maxGrossFeePaisa : uncappedGross;
  if (grossFee <= 0n) {
    return {
      baseFeePaisa: fee,
      weightFeePaisa: weightFee,
      grossFeePaisa: grossFee,
      finalFeePaisa: 0n,
      totalSubsidyPaisa: 0n,
      subsidy: null,
      freeShippingApplied: false,
      billableWeightGrams: billable,
      volumetricWeightGrams: volumetric,
    } satisfies DeliveryPricingResult;
  }

  const candidates: DeliverySubsidy[] = [];
  const shipmentNet = input.lines.reduce((sum, line) => sum + line.netPaisa, 0n);

  for (const rule of input.minOrderRules) {
    const eligible = eligibleMinimumOrderShare(input.lines, rule, input.division);
    if (eligible < rule.thresholdPaisa) continue;
    const amount = cap(grossFee, rule.maxSubsidyPaisa);
    const split = splitFunding(amount, rule.funding, rule.funding === "SELLER" ? 100 : 0);
    candidates.push({
      source: "MIN_ORDER",
      ruleId: rule.id,
      campaignId: null,
      weightSharePaisa: grossFee,
      amountPaisa: amount,
      funding: split.funding === "SHARED" ? "PLATFORM" : split.funding,
      sellerId: input.lines[0]?.sellerId ?? "",
      sellerSharePaisa: split.sellerSharePaisa,
      platformSharePaisa: split.platformSharePaisa,
    });
  }

  for (const rule of input.productRules) {
    const share = eligibleProductShare(input.lines, rule, input.division);
    if (share.eligibleLineCount === 0) continue;
    if (share.eligibleQuantity < rule.minQuantity) continue;
    if (rule.minOrderPaisa !== null && share.eligiblePaisa < rule.minOrderPaisa) continue;
    const weightShare =
      rule.scope === "WHOLE_SHIPMENT" || shipmentNet <= 0n
        ? grossFee
        : (grossFee * share.eligiblePaisa) / shipmentNet;
    const amount = cap(weightShare, rule.maxSubsidyPaisa);
    if (amount <= 0n) continue;
    const split = splitFunding(amount, rule.funding, rule.sellerSharePercent);
    candidates.push({
      source: "PRODUCT",
      ruleId: rule.id,
      campaignId: null,
      weightSharePaisa: weightShare,
      amountPaisa: amount,
      funding: split.funding === "SHARED" ? (split.sellerSharePaisa > 0n ? "SELLER" : "PLATFORM") : split.funding,
      sellerId: input.lines[0]?.sellerId ?? "",
      sellerSharePaisa: split.sellerSharePaisa,
      platformSharePaisa: split.platformSharePaisa,
    });
  }

  const couponShippingWanted = input.couponShippingPercent > 0 || (input.couponCampaigns ?? []).some((c) => c.shippingDiscountPercent > 0);
  // Combination (both sides must agree): a deal that refuses coupons on top
  // is removed when a coupon gives a shipping benefit. A coupon that refuses
  // shipping combinations is removed when any deal gives a benefit.
  const dealBenefitExists = candidates.length > 0;
  const filtered = candidates.filter((candidate) => {
    if (!couponShippingWanted) return true;
    const rule = candidate.source === "MIN_ORDER"
      ? input.minOrderRules.find((r) => r.id === candidate.ruleId)
      : candidate.source === "PRODUCT"
        ? input.productRules.find((r) => r.id === candidate.ruleId)
        : null;
    if (rule && rule.allowCouponsOnTop === false) return false;
    return true;
  });
  candidates.length = 0;
  candidates.push(...filtered);

  const couponCombineOk = (() => {
    if (!couponShippingWanted) return true;
    if (dealBenefitExists) {
      const couponRefuses = (input.couponCombineWithShippingDiscounts === false)
        || (input.couponCampaigns ?? []).some((c) => c.combineWithShippingDiscounts === false && c.shippingDiscountPercent > 0);
      if (couponRefuses) return false;
    }
    return true;
  })();

  const pushCoupon = (campaignId: string, percentRaw: number, capPaisa: bigint | null, funding: SubsidyFunding) => {
    if (!couponCombineOk) return;
    const percent = Math.min(100, Math.max(0, Math.trunc(percentRaw)));
    if (percent <= 0) return;
    const raw = (grossFee * BigInt(percent)) / 100n;
    const amount = cap(raw, capPaisa);
    if (amount <= 0n) return;
    const split = splitFunding(amount, funding, funding === "SELLER" ? 100 : 0);
    candidates.push({
      source: "COUPON",
      ruleId: null,
      campaignId,
      weightSharePaisa: grossFee,
      amountPaisa: amount,
      funding: split.funding === "SHARED" ? "PLATFORM" : split.funding,
      sellerId: input.lines[0]?.sellerId ?? "",
      sellerSharePaisa: split.sellerSharePaisa,
      platformSharePaisa: split.platformSharePaisa,
    });
  };
  if (input.couponShippingPercent > 0 && input.couponCampaignId) {
    pushCoupon(input.couponCampaignId, input.couponShippingPercent, input.couponMaxShippingDiscountPaisa ?? null, input.couponFunding);
  }
  for (const campaign of input.couponCampaigns ?? []) {
    pushCoupon(campaign.campaignId, campaign.shippingDiscountPercent, campaign.maxShippingDiscountPaisa, campaign.funding);
  }

  candidates.sort((a, b) => (b.amountPaisa > a.amountPaisa ? 1 : b.amountPaisa < a.amountPaisa ? -1 : 0));
  const winner = candidates[0] ?? null;
  const totalSubsidy = winner ? winner.amountPaisa : 0n;
  return {
    baseFeePaisa: fee,
    weightFeePaisa: weightFee,
    grossFeePaisa: grossFee,
    finalFeePaisa: grossFee > totalSubsidy ? grossFee - totalSubsidy : 0n,
    totalSubsidyPaisa: totalSubsidy,
    subsidy: winner,
    freeShippingApplied: winner !== null && grossFee > 0n && totalSubsidy >= grossFee,
    billableWeightGrams: billable,
    volumetricWeightGrams: volumetric,
  } satisfies DeliveryPricingResult;
}
