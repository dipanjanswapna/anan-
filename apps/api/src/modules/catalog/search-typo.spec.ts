import { fuzzySearchRows, fuzzyWordMatch, levenshtein, rankSearchRows, type SearchRow } from "./search-rank";

const row = (overrides: Partial<SearchRow> & { nameEn: string }): SearchRow => ({
  nameBn: null,
  descriptionEn: null,
  descriptionBn: null,
  createdAt: new Date("2026-12-01T00:00:00Z"),
  id: overrides.nameEn,
  ...overrides,
});

describe("catalogue search", () => {
  it("measures edit distance correctly", () => {
    expect(levenshtein("panjabi", "panjabi")).toBe(0);
    expect(levenshtein("panjabi", "panjabii")).toBe(1);
    expect(levenshtein("shirt", "skirt")).toBe(1);
    expect(levenshtein("bread", "beard")).toBe(2);
  });

  it("forgives a small typo in a single word, not a different word", () => {
    expect(fuzzyWordMatch("Cotton Panjabi", "panjabii")).toBe(true);
    expect(fuzzyWordMatch("Cotton Panjabi", "saree")).toBe(false);
  });

  it("ranks a brand hit above a description hit", () => {
    const rows = [
      row({ nameEn: "Plain kurta", descriptionEn: "Goes well with Aarong sandals" }),
      row({ nameEn: "Aarong silk saree", brand: "Aarong" }),
    ];
    const ranked = rankSearchRows(rows, "aarong");
    expect(ranked[0].nameEn).toBe("Aarong silk saree");
  });

  it("matches a SKU typed in full", () => {
    const rows = [row({ nameEn: "Leather wallet", productCode: "12345678" })];
    expect(rankSearchRows(rows, "12345678")[0]?.nameEn).toBe("Leather wallet");
  });

  it("falls back to near matches only, never to everything", () => {
    const rows = [
      row({ nameEn: "Cotton panjabi" }),
      row({ nameEn: "Steel water bottle" }),
    ];
    const near = fuzzySearchRows(rows, "panjabii");
    expect(near).toHaveLength(1);
    expect(near[0].nameEn).toBe("Cotton panjabi");
    expect(fuzzySearchRows(rows, "zzzzzz")).toHaveLength(0);
  });
});
