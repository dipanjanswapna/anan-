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
export type DiscountValueKind = "PERCENT" | "FIXED";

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
  /** Percent (1–100) for PERCENT, paisa for FIXED. */
  value: number;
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
    if (applications.some((application) => !application.stackable) || (!candidate.stackable && applications.length > 0)) {
      skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "NOT_STACKABLE" });
      continue;
    }

    const eligibleKeys = (candidate.lineKeys ?? lines.map((line) => line.key)).filter((key) => {
      const line = byKey.get(key);
      return Boolean(line && line.grossPaisa > BigInt(0) && !locked.has(key));
    });
    const eligible = eligibleKeys.map((key) => byKey.get(key)!).filter((line) => line.netPaisa > BigInt(0));

    if (subtotalPaisa < candidate.minOrderPaisa || eligible.reduce((sum, line) => sum + line.grossPaisa, BigInt(0)) <= BigInt(0)) {
      if (subtotalPaisa < candidate.minOrderPaisa) {
        skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "MIN_ORDER" });
      } else {
        skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "NO_ELIGIBLE_LINES" });
      }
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

    const basePaisa = eligible.reduce((sum, line) => sum + line.netPaisa, BigInt(0));
    if (basePaisa <= BigInt(0)) {
      skipped.push({ campaignId: candidate.campaignId, code: candidate.code, reason: "NO_ELIGIBLE_LINES" });
      continue;
    }

    let amountPaisa =
      candidate.kind === "PERCENT"
        ? (basePaisa * BigInt(Math.min(Math.max(candidate.value, 0), 100))) / BigInt(100)
        : BigInt(Math.max(candidate.value, 0));

    if (candidate.maxDiscountPaisa !== null && amountPaisa > candidate.maxDiscountPaisa) {
      amountPaisa = candidate.maxDiscountPaisa;
    }
    if (candidate.budgetPaisa !== null && amountPaisa > candidate.budgetPaisa) {
      amountPaisa = candidate.budgetPaisa;
    }
    if (amountPaisa > basePaisa) amountPaisa = basePaisa;

    const orderRemaining = lines.reduce((sum, line) => sum + line.netPaisa, BigInt(0));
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
