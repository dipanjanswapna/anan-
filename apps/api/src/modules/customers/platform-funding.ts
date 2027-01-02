/**
 * OWNER MONEY RULE (2027-01-03): Admin/ANAN takes COMMISSION ONLY and has no
 * other money relationship. Every discount — seller coupon, admin/platform
 * coupon allocated to the order's sellers, and loyalty redemption — is borne
 * by the seller(s). Nothing is added back to the seller's commission base;
 * the base is the net merchandise value after those seller-borne discounts.
 * `platformFundedShare` therefore always returns 0n (kept so existing callers
 * and the immutable order snapshot column stay readable for old orders).
 */
export type FundingApplication = {
  campaignId: string;
  amountPaisa: bigint;
  lineKeys: string[];
};

export type FundingLine = {
  key: string;
  lineTotalPaisa: bigint;
  discountPaisa: bigint;
};

/** Deterministic largest-remainder split of one amount across weighted keys. */
function allocate(amountPaisa: bigint, weights: Array<{ key: string; weight: bigint }>): Map<string, bigint> {
  const total = weights.reduce((sum, row) => sum + row.weight, 0n);
  const out = new Map<string, bigint>();
  if (amountPaisa <= 0n || total <= 0n) return out;
  let assigned = 0n;
  const remainders: Array<{ key: string; remainder: bigint }> = [];
  for (const row of weights) {
    const exact = amountPaisa * row.weight;
    const part = exact / total;
    assigned += part;
    out.set(row.key, part);
    remainders.push({ key: row.key, remainder: exact % total });
  }
  remainders.sort((a, b) => (b.remainder === a.remainder ? (a.key < b.key ? -1 : 1) : b.remainder > a.remainder ? 1 : -1));
  let left = amountPaisa - assigned;
  for (const row of remainders) {
    if (left <= 0n) break;
    out.set(row.key, (out.get(row.key) ?? 0n) + 1n);
    left -= 1n;
  }
  return out;
}

/**
 * Platform-funded paisa for this group of lines. Each application is split
 * across the lines it targets, and the total is capped at the group's real
 * discount so the seller base can never exceed the catalogue price.
 */
export function platformFundedShare(
  _applications: FundingApplication[],
  _platformCampaignIds: ReadonlySet<string>,
  _lines: FundingLine[],
): bigint {
  return 0n;
}

/** Largest-remainder allocation; paisa remainder goes to the earliest sellers deterministically. */
export function allocateSellerBorne(amountPaisa: bigint, weights: Array<{ key: string; weight: bigint }>): Map<string, bigint> {
  return allocate(amountPaisa, weights);
}
