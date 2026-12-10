/**
 * Deterministic, dependency-free cart pricing.
 *
 * Every discount in ANAN — physical catalogue, digital top-ups, AI
 * subscriptions, loyalty and promo codes — is priced here. The engine never
 * reads the database or trusts a browser amount: callers resolve campaigns and
 * pass normalised candidates, and the returned total can never go below zero.
 *
 * Order of application (fixed, not configurable):
 *   1. PRODUCT  — product / category / plan / seller scoped price discounts
 *   2. CAMPAIGN — bundle and order-level campaigns (including flash sales)
 *   3. PROMO    — a promo code the customer typed
 *   4. LOYALTY  — tier benefits, only when stacking is allowed
 *
 * A non-stackable discount can only be applied on its own, and locks the lines
 * it covers so later phases cannot discount them again.
 */

export type DiscountChannel = "PHYSICAL" | "DIGITAL";
export type DiscountPhase = "PRODUCT" | "CAMPAIGN" | "PROMO" | "LOYALTY";
export type DiscountValueKind = "PERCENT" | "FIXED" | "FIXED_PRICE" | "BUY_X_GET_Y";
/** ACTUAL = catalogue price before earlier discounts; DISCOUNTED = price after them. */
export type DiscountBasis = "ACTUAL" | "DISCOUNTED";

export const DISCOUNT_PHASES: DiscountPhase[] = ["PRODUCT", "CAMPAIGN", "PROMO", "LOYALTY"];

export type PricingLine = {
  key: string;
  channel: DiscountChannel;
  productId: string;
  categoryId?: string | null;
  /** Ancestor category IDs (root first) so a campaign on a parent applies to its subtree. */
  categoryPathIds?: string[];
  sellerId?: string | null;
  typeCode?: string | null;
  planId?: string | null;
  name: string;
  unitPricePaisa: bigint;
  quantity: number;
};

export type PricingCandidate = {
  campaignId: string;
  name: string;
  phase: DiscountPhase;
  kind: DiscountValueKind;
  /** Percent (1–100) for PERCENT, paisa for FIXED and FIXED_PRICE. */
  value: number;
  /** BUY_X_GET_Y only: buy this many, get `getQuantity` at `getDiscountPercent` off. */
  buyQuantity?: number | null;
  getQuantity?: number | null;
  getDiscountPercent?: number | null;
  /** Which price the discount is computed on. Defaults to DISCOUNTED. */
  applyBasis?: DiscountBasis;
  maxDiscountPaisa: bigint | null;
  minOrderPaisa: bigint;
  stackable: boolean;
  priority: number;
  promoCodeId: string | null;
  code: string | null;
  /** `null` means the whole cart; otherwise only these line keys are eligible. */
  lineKeys: string[] | null;
  /** Remaining campaign budget, or `null` for unlimited. */
  budgetPaisa: bigint | null;
  /**
   * Combinations (coupon side). `combineWithProductDiscounts` / `Order` say
   * whether this candidate may apply with PRODUCT / CAMPAIGN / LOYALTY
   * discounts; the other discount must agree too (its `stackable`). For
   * shipping, `combineWithShippingDiscounts` gates coupon-vs-deal in the
   * delivery engine. Defaults (true) keep the old stackable behaviour.
   */
  combineWithProductDiscounts?: boolean;
  combineWithOrderDiscounts?: boolean;
  combineWithShippingDiscounts?: boolean;
};

export type DiscountApplication = {
  campaignId: string;
  promoCodeId: string | null;
  code: string | null;
  label: string;
  phase: DiscountPhase;
  kind: DiscountValueKind;
  value: number;
  basePaisa: bigint;
  amountPaisa: bigint;
  stackable: boolean;
  sequence: number;
  lineKeys: string[];
};

export type SkippedCandidate = {
  campaignId: string;
  code: string | null;
  reason: "MIN_ORDER" | "NOT_STACKABLE" | "NO_ELIGIBLE_LINES" | "BUDGET_EXHAUSTED" | "ZERO_AMOUNT";
};

export type LinePrice = {
  key: string;
  grossPaisa: bigint;
  discountPaisa: bigint;
  netPaisa: bigint;
};

export type PriceResult = {
  subtotalPaisa: bigint;
  discountPaisa: bigint;
  totalPaisa: bigint;
  lines: LinePrice[];
  applications: DiscountApplication[];
  skipped: SkippedCandidate[];
};

/** Allocate `amount` across weighted buckets, deterministic to the paisa. */
export function allocate(amount: bigint, weights: Array<{ key: string; weight: bigint }>): Map<string, bigint> {
  const result = new Map<string, bigint>();
  const totalWeight = weights.reduce((sum, row) => sum + row.weight, BigInt(0));
  if (amount <= BigInt(0) || totalWeight <= BigInt(0)) return result;
  let assigned = BigInt(0);
  const remainder: Array<{ key: string; part: bigint }> = [];
  for (const row of weights) {
    const exact = (amount * row.weight) / totalWeight;
    const floored = exact;
    result.set(row.key, floored);
    assigned += floored;
    remainder.push({ key: row.key, part: (amount * row.weight) % totalWeight });
  }
  // Largest-remainder pass: the leftover paisas go to the biggest fractional
  // parts (ties broken by the caller's stable key order).
  let leftover = amount - assigned;
  const ordered = [...remainder].sort((a, b) => (a.part === b.part ? (a.key < b.key ? -1 : 1) : a.part > b.part ? -1 : 1));
  for (const row of ordered) {
    if (leftover <= BigInt(0)) break;
    result.set(row.key, (result.get(row.key) ?? BigInt(0)) + BigInt(1));
    leftover -= BigInt(1);
  }
  return result;
}

export function priceCart(input: { lines: PricingLine[]; candidates: PricingCandidate[] }): PriceResult {
  const lines: LinePrice[] = input.lines.map((line) => {
    const grossPaisa = line.unitPricePaisa * BigInt(line.quantity);
    return { key: line.key, grossPaisa, discountPaisa: BigInt(0), netPaisa: grossPaisa };
  });
  const byKey = new Map(lines.map((line) => [line.key, line]));
  const subtotalPaisa = lines.reduce((sum, line) => sum + line.grossPaisa, BigInt(0));
  const locked = new Set<string>();
  const applications: DiscountApplication[] = [];
  const skipped: SkippedCandidate[] = [];

  const candidates = [...input.candidates].sort((a, b) => {
    const phaseDelta = DISCOUNT_PHASES.indexOf(a.phase) - DISCOUNT_PHASES.indexOf(b.phase);
    if (phaseDelta !== 0) return phaseDelta;
    if (a.priority !== b.priority) return b.priority - a.priority;
    return a.campaignId < b.campaignId ? -1 : 1;
  });

  for (const candidate of candidates) {
    // Check stacking before eligibility: once a non-stackable discount is on
    // the order, every other discount is rejected for that reason, not for
    // "nothing eligible left to discount".
    // Combinations: both sides must agree. A promo (coupon) candidate needs
    // its own combine flag for the other discount's phase AND that other
    // application must be stackable. A non-promo candidate needs a promo's
    // combine flag (already applied coupons carry stackable=false when they
    // refuse combinations). `stackable` stays the general switch.
    const comboOk = applications.every((application) => {
      if (!application.stackable) return false;
      if (candidate.phase === "PROMO") {
        if (application.phase === "PRODUCT" && candidate.combineWithProductDiscounts === false) return false;
        if ((application.phase === "CAMPAIGN" || application.phase === "LOYALTY") && candidate.combineWithOrderDiscounts === false) return false;
      }
      if (application.phase === "PROMO") {
        // `stackable` on the applied coupon already encodes its refusal.
        return true;
      }
      return true;
    });
    if (!comboOk || applications.some((application) => !application.stackable) || (!candidate.stackable && applications.length > 0)) {
      skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "NOT_STACKABLE" });
      continue;
    }

    const eligibleKeys = (candidate.lineKeys ?? lines.map((line) => line.key)).filter((key) => {
      const line = byKey.get(key);
      return Boolean(line && line.grossPaisa > BigInt(0) && !locked.has(key));
    });
    const eligible = eligibleKeys.map((key) => byKey.get(key)!).filter((line) => line.netPaisa > BigInt(0));

    // The minimum is judged on the items this discount applies to, not on
    // the whole cart, so an unrelated product cannot unlock a coupon.
    const eligibleGrossPaisa = eligible.reduce((sum, line) => sum + line.grossPaisa, BigInt(0));
    if (eligibleGrossPaisa < candidate.minOrderPaisa) {
      skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "MIN_ORDER" });
      continue;
    }
    if (eligibleGrossPaisa <= BigInt(0)) {
      skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "NO_ELIGIBLE_LINES" });
      continue;
    }
    if (!eligible.length) {
      skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "NO_ELIGIBLE_LINES" });
      continue;
    }
    if (candidate.budgetPaisa !== null && candidate.budgetPaisa <= BigInt(0)) {
      skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "BUDGET_EXHAUSTED" });
      continue;
    }

    const netBasePaisa = eligible.reduce((sum, line) => sum + line.netPaisa, BigInt(0));
    if (netBasePaisa <= BigInt(0)) {
      skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "NO_ELIGIBLE_LINES" });
      continue;
    }
    // ACTUAL prices the coupon on the catalogue amount, ignoring discounts
    // already applied in earlier phases; DISCOUNTED (the default) prices it
    // on what remains. Either way the result is clamped to what is left.
    const basisIsActual = candidate.applyBasis === "ACTUAL";
    const basePaisa = basisIsActual ? eligibleGrossPaisa : netBasePaisa;

    let amountPaisa: bigint;
    if (candidate.kind === "PERCENT") {
      amountPaisa = (basePaisa * BigInt(Math.min(Math.max(candidate.value, 0), 100))) / BigInt(100);
    } else if (candidate.kind === "FIXED_PRICE") {
      // `value` is the final price in paisa for the eligible items.
      amountPaisa = basePaisa - BigInt(Math.max(candidate.value, 0));
    } else if (candidate.kind === "BUY_X_GET_Y") {
      const buy = Math.max(candidate.buyQuantity ?? 0, 1);
      const get = Math.max(candidate.getQuantity ?? 0, 0);
      const percentOff = Math.min(Math.max(candidate.getDiscountPercent ?? 100, 0), 100);
      const inputLineByKey = new Map(input.lines.map((line) => [line.key, line]));
      const totalUnits = eligible.reduce((sum, line) => sum + BigInt(inputLineByKey.get(line.key)?.quantity ?? 1), BigInt(0));
      const freeUnits = get > 0 ? (totalUnits / BigInt(buy + get)) * BigInt(get) : BigInt(0);
      // The cheapest units are the free ones, priced on the chosen basis.
      const units = eligible
        .map((line) => {
          const quantity = BigInt(Math.max(inputLineByKey.get(line.key)?.quantity ?? 1, 0));
          const unitPaisa = basisIsActual
            ? inputLineByKey.get(line.key)?.unitPricePaisa ?? BigInt(0)
            : quantity > BigInt(0)
              ? line.netPaisa / quantity
              : BigInt(0);
          return { quantity, unitPaisa };
        })
        .sort((a, b) => (a.unitPaisa < b.unitPaisa ? -1 : a.unitPaisa > b.unitPaisa ? 1 : 0));
      let remainingFree = freeUnits;
      let freeValuePaisa = BigInt(0);
      for (const unit of units) {
        if (remainingFree <= BigInt(0)) break;
        const taken = unit.quantity < remainingFree ? unit.quantity : remainingFree;
        freeValuePaisa += taken * unit.unitPaisa;
        remainingFree -= taken;
      }
      amountPaisa = (freeValuePaisa * BigInt(percentOff)) / BigInt(100);
    } else {
      amountPaisa = BigInt(Math.max(candidate.value, 0));
    }

    if (candidate.maxDiscountPaisa !== null && amountPaisa > candidate.maxDiscountPaisa) {
      amountPaisa = candidate.maxDiscountPaisa;
    }
    if (candidate.budgetPaisa !== null && amountPaisa > candidate.budgetPaisa) {
      amountPaisa = candidate.budgetPaisa;
    }
    const orderRemaining = lines.reduce((sum, line) => sum + line.netPaisa, BigInt(0));
    if (amountPaisa > netBasePaisa) amountPaisa = netBasePaisa;
    if (amountPaisa > orderRemaining) amountPaisa = orderRemaining;

    if (amountPaisa <= BigInt(0)) {
      skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "ZERO_AMOUNT" });
      continue;
    }

    const split = allocate(
      amountPaisa,
      eligible.map((line) => ({ key: line.key, weight: line.netPaisa })),
    );
    for (const [key, value] of split) {
      const line = byKey.get(key);
      if (!line) continue;
      line.discountPaisa += value;
      line.netPaisa = line.grossPaisa - line.discountPaisa;
    }

    applications.push({
      campaignId: candidate.campaignId,
      promoCodeId: candidate.promoCodeId,
      code: candidate.code,
      label: candidate.name,
      phase: candidate.phase,
      kind: candidate.kind,
      value: candidate.value,
      basePaisa,
      amountPaisa,
      stackable: candidate.stackable,
      sequence: applications.length + 1,
      lineKeys: eligible.map((line) => line.key),
    });

    // A non-stackable discount claims the whole cart: nothing may stack on it.
    if (!candidate.stackable) {
      for (const line of lines) locked.add(line.key);
    }
  }

  const discountPaisa = lines.reduce((sum, line) => sum + line.discountPaisa, BigInt(0));
  const totalPaisa = subtotalPaisa - discountPaisa;
  return { subtotalPaisa, discountPaisa, totalPaisa, lines, applications, skipped };
}

export function serializePrice(result: PriceResult) {
  return {
    subtotalPaisa: result.subtotalPaisa.toString(),
    discountPaisa: result.discountPaisa.toString(),
    totalPaisa: result.totalPaisa.toString(),
    lines: result.lines.map((line) => ({
      key: line.key,
      grossPaisa: line.grossPaisa.toString(),
      discountPaisa: line.discountPaisa.toString(),
      netPaisa: line.netPaisa.toString(),
    })),
    discounts: result.applications.map((application) => ({
      campaignId: application.campaignId,
      promoCodeId: application.promoCodeId,
      code: application.code,
      label: application.label,
      phase: application.phase,
      kind: application.kind,
      value: application.value,
      basePaisa: application.basePaisa.toString(),
      amountPaisa: application.amountPaisa.toString(),
      stackable: application.stackable,
      sequence: application.sequence,
    })),
    rejected: result.skipped.map((entry) => ({ campaignId: entry.campaignId, code: entry.code, reason: entry.reason })),
  };
}
