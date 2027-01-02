/**
 * Flash-sale rules (honest deals): seller-borne discount, commission on
 * sale price, anti-fake-discount price-history check, atomic stock
 * allocation (caller decrements inside a serializable transaction /
 * conditional update so oversell is impossible), server-time windows.
 */
export function discountBps(originalPaisa: bigint, salePaisa: bigint): number {
  if (originalPaisa <= 0n || salePaisa >= originalPaisa) return 0;
  return Number(((originalPaisa - salePaisa) * 10000n) / originalPaisa);
}
export function fakeDiscountFlag(input: {
  originalPaisa: bigint; salePaisa: bigint;
  priceHistory: { pricePaisa: bigint; at: Date }[]; now: Date; lookbackDays?: number;
}): { flagged: boolean; reasonBn: string } {
  const lookback = (input.lookbackDays ?? 30) * 86400_000;
  const recent = input.priceHistory.filter((h) => input.now.getTime() - h.at.getTime() <= lookback);
  const lowestRecent = recent.reduce<bigint | null>((m, h) => (m === null || h.pricePaisa < m ? h.pricePaisa : m), null);
  if (lowestRecent !== null && input.originalPaisa > lowestRecent && input.salePaisa >= lowestRecent) {
    return { flagged: true, reasonBn: "দাম বাড়িয়ে ছাড় দেখানোর সন্দেহ — admin যাচাই করবেন।" };
  }
  return { flagged: false, reasonBn: "" };
}
export function saleState(startsAt: Date, endsAt: Date, now: Date, allocated: number, sold: number):
  "upcoming" | "live" | "ended" | "sold-out" {
  if (now < startsAt) return "upcoming";
  if (now >= endsAt) return "ended";
  if (sold >= allocated) return "sold-out";
  return "live";
}
export function canBuy(input: { allocated: number; sold: number; perBuyerLimit: number; buyerAlready: number; qty: number }):
  { ok: boolean; messageBn: string } {
  if (input.qty <= 0) return { ok: false, messageBn: "পরিমাণ ঠিক করুন।" };
  if (input.sold + input.qty > input.allocated) return { ok: false, messageBn: "স্টক শেষ — এই অফারে আর নেই।" };
  if (input.buyerAlready + input.qty > input.perBuyerLimit)
    return { ok: false, messageBn: `একজন ক্রেতা সর্বোচ্চ ${input.perBuyerLimit}টি কিনতে পারবেন।` };
  return { ok: true, messageBn: "" };
}
