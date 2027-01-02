/** Shared panel helpers — pure logic unit-tested in panel.test.ts. */

export function taka(paisa: string | number | bigint | null | undefined): string {
  if (paisa === null || paisa === undefined) return "৳0";
  const value = typeof paisa === "bigint" ? paisa : BigInt(Math.trunc(Number(paisa)) || 0);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = new Intl.NumberFormat("en-BD").format(abs / 100n);
  const fraction = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}৳${whole}.${fraction}`;
}

export function prettyStatus(value: string): string {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export type SortDir = "asc" | "desc";
export function sortRows<T>(rows: T[], key: ((row: T) => string | number) | null, dir: SortDir): T[] {
  if (!key) return rows;
  const factor = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const av = key(a); const bv = key(b);
    if (typeof av === "number" && typeof bv === "number") return (av - bv) * factor;
    return String(av).localeCompare(String(bv)) * factor;
  });
}

export function paginate<T>(rows: T[], page: number, perPage: number): { pageRows: T[]; totalPages: number; page: number } {
  const totalPages = Math.max(1, Math.ceil(rows.length / perPage));
  const safe = Math.min(Math.max(1, page), totalPages);
  return { pageRows: rows.slice((safe - 1) * perPage, safe * perPage), totalPages, page: safe };
}

export type SavedView = { name: string; query: string; filters: Record<string, string> };
export function parseSavedViews(raw: string | null): SavedView[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is SavedView =>
      Boolean(v) && typeof (v as SavedView).name === "string").slice(0, 12);
  } catch { return []; }
}

export const DATE_PRESETS = [
  { days: 7, label: "7 days" }, { days: 14, label: "14 days" },
  { days: 30, label: "30 days" }, { days: 90, label: "90 days" },
] as const;

export function trendLabel(pct: number | null | undefined): { text: string; tone: "up" | "down" | "flat" } {
  if (pct === null || pct === undefined) return { text: "new", tone: "flat" };
  if (pct > 0) return { text: `▲ ${pct}%`, tone: "up" };
  if (pct < 0) return { text: `▼ ${Math.abs(pct)}%`, tone: "down" };
  return { text: "— 0%", tone: "flat" };
}

export async function panelFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init,
    headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers } });
  const payload = await response.json().catch(() => ({})) as { message?: string };
  if (!response.ok) throw new Error(payload.message || `Request failed (${response.status}).`);
  return payload as T;
}

export function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((row) => row.map((cell) =>
    /[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.click();
  URL.revokeObjectURL(url);
}
