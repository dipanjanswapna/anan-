/** Pure helpers for the panel module — unit-tested in panel.spec.ts. */

export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "string" ? Number.parseInt(value, 10) : typeof value === "number" ? Math.trunc(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  // Neutralise spreadsheet formula injection from user-controlled text.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Percent change vs the previous period; null when there is no baseline. */
export function trendPct(current: number, previous: number): number | null {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export type DayBucket = { date: string; orders: number; revenuePaisa: string };

/** Bucket order rows into the last `days` calendar days (Asia/Dhaka dates). */
export function bucketByDay(
  rows: Array<{ createdAt: Date; totalPaisa: bigint }>,
  days: number,
  now = new Date(),
): DayBucket[] {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" });
  const buckets = new Map<string, { orders: number; revenue: bigint }>();
  for (let i = days - 1; i >= 0; i -= 1) {
    buckets.set(fmt.format(new Date(now.getTime() - i * 86_400_000)), { orders: 0, revenue: 0n });
  }
  for (const row of rows) {
    const bucket = buckets.get(fmt.format(row.createdAt));
    if (bucket) {
      bucket.orders += 1;
      bucket.revenue += row.totalPaisa;
    }
  }
  return [...buckets.entries()].map(([date, b]) => ({ date, orders: b.orders, revenuePaisa: b.revenue.toString() }));
}

export type SeoInput = {
  nameEn?: string | null; nameBn?: string | null; shortDescriptionEn?: string | null;
  descriptionEn?: string | null; seoTitle?: string | null; seoDescription?: string | null;
  brand?: string | null; tags?: string[] | null; imageCount?: number; pricePaisa?: bigint | number | null;
};

/** Honest listing-completeness score from fields that actually exist. */
export function seoScore(p: SeoInput): { score: number; missing: string[] } {
  const checks: Array<[boolean, string, number]> = [
    [Boolean(p.nameEn && p.nameEn.trim().length >= 10), "Longer English title", 15],
    [Boolean(p.nameBn?.trim()), "Bangla title", 10],
    [Boolean(p.shortDescriptionEn?.trim()), "Short description", 10],
    [Boolean(p.descriptionEn && p.descriptionEn.trim().length >= 80), "Full description (80+ chars)", 15],
    [Boolean(p.seoTitle?.trim()), "SEO title", 10],
    [Boolean(p.seoDescription?.trim()), "SEO description", 10],
    [Boolean(p.brand?.trim()), "Brand", 5],
    [Boolean(p.tags && p.tags.length >= 3), "At least 3 tags", 10],
    [(p.imageCount ?? 0) >= 3, "At least 3 photos", 10],
    [Boolean(p.pricePaisa && BigInt(p.pricePaisa) > 0n), "Price set", 5],
  ];
  let score = 0;
  const missing: string[] = [];
  for (const [ok, label, weight] of checks) {
    if (ok) score += weight;
    else missing.push(label);
  }
  return { score, missing };
}

export function cleanTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const raw of input.slice(0, 20)) {
    const tag = String(raw ?? "").trim().slice(0, 40);
    if (tag) seen.add(tag);
  }
  return [...seen].slice(0, 10);
}

export function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "product";
}
