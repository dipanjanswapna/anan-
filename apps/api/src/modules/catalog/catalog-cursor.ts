import type { SearchRow } from "./search-rank";

/**
 * Catalogue paging cursors.
 *
 * Offset paging (`skip`) repeated the same product or skipped one when the
 * catalogue changed between two page requests: a new product that lands above
 * the window pushes every later row down one place, so page 2 shows the last
 * row of page 1 again. A keyset cursor remembers the sort key of the last row
 * the shopper saw and asks for rows strictly after it, so an insert or a delete
 * cannot move a page boundary.
 *
 * The cursor is opaque, short and signed by nothing: it only holds the sort key
 * of a public catalogue row, so a forged cursor cannot reach data the filters
 * would not already return. A cursor for a different sort is ignored.
 */

export const DB_CURSOR_SORTS = ["newest", "price_asc", "price_desc", "name_asc"] as const;
export type DbCursorSort = (typeof DB_CURSOR_SORTS)[number];

export const RANK_CURSOR_SORTS = ["relevance", "popular"] as const;
export type RankCursorSort = (typeof RANK_CURSOR_SORTS)[number];

export type CatalogCursor = {
  v: 1;
  mode: "db" | "rank";
  sort: DbCursorSort | RankCursorSort;
  /** Sort key: ISO date for newest, paisa for price, name for name_asc, score for rank. */
  value: string;
  id: string;
  /** Row `createdAt`, ISO. Used by rank cursors only. */
  at?: string;
};

const MAX_CURSOR_LENGTH = 300;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function encodeCatalogCursor(cursor: CatalogCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function isDbSort(value: unknown): value is DbCursorSort {
  return typeof value === "string" && (DB_CURSOR_SORTS as readonly string[]).includes(value);
}

function isRankSort(value: unknown): value is RankCursorSort {
  return typeof value === "string" && (RANK_CURSOR_SORTS as readonly string[]).includes(value);
}

/** Strict decode: anything unexpected is treated as "no cursor", never as a filter. */
export function decodeCatalogCursor(raw: string | undefined | null): CatalogCursor | null {
  if (!raw || raw.length > MAX_CURSOR_LENGTH) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const value = parsed as Record<string, unknown>;
  if (value.v !== 1) return null;
  if (typeof value.value !== "string" || value.value.length > 120) return null;
  if (typeof value.id !== "string" || !ID_PATTERN.test(value.id)) return null;
  if (value.at !== undefined && (typeof value.at !== "string" || Number.isNaN(Date.parse(value.at)))) return null;
  if (value.mode === "db" && isDbSort(value.sort)) {
    if (value.sort === "newest" && Number.isNaN(Date.parse(value.value))) return null;
    if (value.sort !== "newest" && value.value.length === 0) return null;
    return { v: 1, mode: "db", sort: value.sort, value: value.value, id: value.id, at: value.at as string | undefined };
  }
  if (value.mode === "rank" && isRankSort(value.sort)) {
    if (!Number.isFinite(Number(value.value))) return null;
    if (!value.at || Number.isNaN(Date.parse(value.at as string))) return null;
    return { v: 1, mode: "rank", sort: value.sort, value: value.value, id: value.id, at: value.at as string };
  }
  return null;
}

/** Prisma `where` fragment for the rows after the cursor, or `undefined`. */
export function dbCursorWhere(sort: DbCursorSort, cursor: CatalogCursor | null): Record<string, unknown> | undefined {
  if (!cursor || cursor.mode !== "db" || cursor.sort !== sort) return undefined;
  if (sort === "newest") {
    const at = new Date(cursor.value);
    if (Number.isNaN(at.getTime())) return undefined;
    return { OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: cursor.id } }] };
  }
  if (sort === "name_asc") {
    return { OR: [{ nameEn: { gt: cursor.value } }, { nameEn: cursor.value, id: { gt: cursor.id } }] };
  }
  let price: bigint;
  try {
    price = BigInt(cursor.value);
  } catch {
    return undefined;
  }
  return sort === "price_asc"
    ? { OR: [{ pricePaisa: { gt: price } }, { pricePaisa: price, id: { gt: cursor.id } }] }
    : { OR: [{ pricePaisa: { lt: price } }, { pricePaisa: price, id: { lt: cursor.id } }] };
}

/**
 * Keeps the rows strictly after the cursor in rank order (score desc, then
 * newest, then id asc — the same order `rankSearchRows` and `popularProducts`
 * produce). Works even when the cursor row itself was deleted.
 */
export function rankCursorFilter<T extends { id: string; createdAt: Date }>(
  rows: T[],
  cursor: CatalogCursor | null,
  sort: RankCursorSort,
  scoreOf: (row: T) => number,
): T[] {
  if (!cursor || cursor.mode !== "rank" || cursor.sort !== sort) return rows;
  const score = Number(cursor.value);
  const at = Date.parse(cursor.at ?? "");
  if (!Number.isFinite(score) || Number.isNaN(at)) return rows;
  return rows.filter((row) => {
    const rowScore = scoreOf(row);
    if (rowScore !== score) return rowScore < score;
    const rowAt = row.createdAt.getTime();
    if (rowAt !== at) return rowAt < at;
    return row.id > cursor.id;
  });
}

/** Cursor for the last row of a database page. */
export function dbCursorFor(
  sort: DbCursorSort,
  row: { id: string; createdAt: Date; pricePaisa: bigint; nameEn: string },
): CatalogCursor {
  const value =
    sort === "newest"
      ? row.createdAt.toISOString()
      : sort === "name_asc"
        ? row.nameEn
        : row.pricePaisa.toString();
  return { v: 1, mode: "db", sort, value, id: row.id };
}

/** Cursor for the last row of a ranked page. */
export function rankCursorFor<T extends { id: string; createdAt: Date }>(
  sort: RankCursorSort,
  row: T,
  scoreOf: (row: T) => number,
): CatalogCursor {
  return { v: 1, mode: "rank", sort, value: String(scoreOf(row)), id: row.id, at: row.createdAt.toISOString() };
}

/** Row shape that ranked paging needs; satisfies `rankCursorFilter` too. */
export type Rankable = SearchRow & { id: string; createdAt: Date };
