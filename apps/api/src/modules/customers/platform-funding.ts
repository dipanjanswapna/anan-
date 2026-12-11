/**
 * Split a cart discount into "seller funded" and "platform funded" parts.
 *
 * The pricing engine returns one aggregated discount per line and one
 * application per applied campaign. A campaign owned by a seller
 * (`sellerProfileId` set) is paid by that seller, so the line value the seller
 * earns already excludes it. A campaign owned by the platform, and any loyalty
 * point redemption, is paid by ANAN: the seller must still earn the full price,
 * so that part is added back to the seller's commission base.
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
  applications: FundingApplication[],
  platformCampaignIds: ReadonlySet<string>,
  lines: FundingLine[],
): bigint {
  if (!lines.length) return 0n;
  const byKey = new Map(lines.map((line) => [line.key, line]));
  let total = 0n;
  for (const application of applications) {
    if (!platformCampaignIds.has(application.campaignId) || application.amountPaisa <= 0n) continue;
    const targets = application.lineKeys
      .map((key) => byKey.get(key))
      .filter((line): line is FundingLine => Boolean(line) && (line as FundingLine).lineTotalPaisa > 0n);
    if (!targets.length) continue;
    const share = allocate(application.amountPaisa, targets.map((line) => ({ key: line.key, weight: line.lineTotalPaisa })));
    for (const line of targets) {
      const part = share.get(line.key) ?? 0n;
      if (part > 0n) total += part;
    }
  }
  const groupDiscount = lines.reduce((sum, line) => sum + line.discountPaisa, 0n);
  return total > groupDiscount ? groupDiscount : total;
}
