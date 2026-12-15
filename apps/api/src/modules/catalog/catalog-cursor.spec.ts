import {
  dbCursorFor,
  dbCursorWhere,
  decodeCatalogCursor,
  encodeCatalogCursor,
  rankCursorFilter,
  rankCursorFor,
  type CatalogCursor,
} from "./catalog-cursor";

/**
 * Search pagination consistency (KI-062).
 *
 * Offset paging repeated or skipped a product when the catalogue changed
 * between two page requests. These tests pin the keyset rule that replaces it:
 * the next page starts strictly after the last row the shopper saw.
 */

const at = (iso: string) => ({ id: "", createdAt: new Date(iso) });

describe("catalogue cursor encoding", () => {
  it("round-trips a database cursor", () => {
    const cursor = dbCursorFor("newest", {
      id: "prod_1",
      createdAt: new Date("2026-12-14T10:00:00.000Z"),
      pricePaisa: 120000n,
      nameEn: "Cotton Panjabi",
    });
    expect(decodeCatalogCursor(encodeCatalogCursor(cursor))).toEqual(cursor);
  });

  it("refuses garbage, a wrong version and an oversized value", () => {
    expect(decodeCatalogCursor("not-base64!!")).toBeNull();
    expect(decodeCatalogCursor(undefined)).toBeNull();
    expect(decodeCatalogCursor("")).toBeNull();
    const wrongVersion = Buffer.from(JSON.stringify({ v: 2, mode: "db", sort: "newest" })).toString("base64url");
    expect(decodeCatalogCursor(wrongVersion)).toBeNull();
    const tooLong = Buffer.from(JSON.stringify({ v: 1, mode: "db", sort: "newest", value: "x".repeat(500), id: "p1" })).toString("base64url");
    expect(decodeCatalogCursor(tooLong)).toBeNull();
  });

  it("refuses an id that is not a plain key", () => {
    const forged = Buffer.from(JSON.stringify({ v: 1, mode: "db", sort: "newest", value: "2026-12-14T00:00:00.000Z", id: "../../etc" })).toString("base64url");
    expect(decodeCatalogCursor(forged)).toBeNull();
  });
});

describe("database keyset rule", () => {
  const cursor = dbCursorFor("newest", {
    id: "prod_1",
    createdAt: new Date("2026-12-14T10:00:00.000Z"),
    pricePaisa: 120000n,
    nameEn: "Cotton Panjabi",
  });

  it("asks for rows older than the cursor date, or the same date with a lower id", () => {
    expect(dbCursorWhere("newest", cursor)).toEqual({
      OR: [
        { createdAt: { lt: new Date("2026-12-14T10:00:00.000Z") } },
        { createdAt: new Date("2026-12-14T10:00:00.000Z"), id: { lt: "prod_1" } },
      ],
    });
  });

  it("uses a greater-than rule for an ascending price page", () => {
    const priceCursor: CatalogCursor = { v: 1, mode: "db", sort: "price_asc", value: "120000", id: "prod_1" };
    expect(dbCursorWhere("price_asc", priceCursor)).toEqual({
      OR: [{ pricePaisa: { gt: 120000n } }, { pricePaisa: 120000n, id: { gt: "prod_1" } }],
    });
  });

  it("ignores a cursor that belongs to another sort", () => {
    expect(dbCursorWhere("price_desc", cursor)).toBeUndefined();
    expect(dbCursorWhere("price_asc", cursor)).toBeUndefined();
  });
});

describe("ranked page cut", () => {
  const scores = new Map<string, number>();
  const row = (id: string, score: number, iso: string) => {
    scores.set(id, score);
    return { id, createdAt: new Date(iso) };
  };
  const scoreOf = (item: { id: string; createdAt: Date }) => scores.get(item.id) ?? 0;
  const sort = "relevance" as const;

  it("keeps only the rows after the cursor, in the same order", () => {
    const rows = [
      row("a", 90, "2026-12-14T10:00:00.000Z"),
      row("b", 80, "2026-12-13T10:00:00.000Z"),
      row("c", 70, "2026-12-12T10:00:00.000Z"),
    ];
    const cursor = rankCursorFor(sort, rows[0], scoreOf);
    expect(rankCursorFilter(rows, cursor, sort, scoreOf).map((item) => item.id)).toEqual(["b", "c"]);
  });

  it("still cuts in the right place when the cursor row was deleted", () => {
    const rows = [
      row("b", 80, "2026-12-13T10:00:00.000Z"),
      row("c", 70, "2026-12-12T10:00:00.000Z"),
    ];
    scores.set("gone", 75);
    const cursor = rankCursorFor(sort, { id: "gone", createdAt: new Date("2026-12-13T09:00:00.000Z") }, scoreOf);
    // "b" was created after the cursor time, so it is still ahead of the cut.
    expect(rankCursorFilter(rows, cursor, sort, scoreOf).map((item) => item.id)).toEqual(["c"]);
  });

  it("keeps same-score rows ordered by date, then id", () => {
    const rows = [
      row("x2", 50, "2026-12-14T10:00:00.000Z"),
      row("x1", 50, "2026-12-14T10:00:00.000Z"),
      row("x0", 50, "2026-12-14T10:00:00.000Z"),
    ].sort((left, right) => left.id.localeCompare(right.id));
    const cursor: CatalogCursor = { v: 1, mode: "rank", sort, value: "50", id: "x1", at: "2026-12-14T10:00:00.000Z" };
    expect(rankCursorFilter(rows, cursor, sort, scoreOf).map((item) => item.id)).toEqual(["x2"]);
  });

  it("does not filter when the cursor belongs to another ranking", () => {
    const rows = [row("a", 90, "2026-12-14T10:00:00.000Z")];
    const cursor = rankCursorFor("popular", rows[0], scoreOf);
    expect(rankCursorFilter(rows, cursor, sort, scoreOf)).toEqual(rows);
  });
});
