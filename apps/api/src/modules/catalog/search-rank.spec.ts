import { rankSearchRows, relevanceScore, searchTokens, type SearchRow } from "./search-rank";

const row = (overrides: Partial<SearchRow> & { nameEn: string; id: string }): SearchRow => ({
  nameBn: null,
  descriptionEn: null,
  descriptionBn: null,
  category: null,
  createdAt: new Date("2026-12-01T00:00:00Z"),
  ...overrides,
});

describe("catalogue search ranking", () => {
  test("tokenises, lowercases and drops one-character noise", () => {
    expect(searchTokens("  Cotton   PANJABI a ")).toEqual(["panjabi", "cotton"]);
    expect(searchTokens("")).toEqual([]);
    expect(searchTokens(null)).toEqual([]);
  });

  test("an exact name match outranks a description mention", () => {
    const exact = row({ id: "a", nameEn: "Jamdani Saree" });
    const mention = row({ id: "b", nameEn: "Cotton Shirt", descriptionEn: "Pairs well with a jamdani saree." });
    const tokens = searchTokens("jamdani saree");
    expect(relevanceScore(exact, tokens, "jamdani saree")).toBeGreaterThan(
      relevanceScore(mention, tokens, "jamdani saree"),
    );
    expect(rankSearchRows([mention, exact], "jamdani saree").map((item) => item.id)).toEqual(["a", "b"]);
  });

  test("a name prefix beats a name mention deeper in the title", () => {
    const prefix = row({ id: "prefix", nameEn: "Saree in Indigo" });
    const inside = row({ id: "inside", nameEn: "Indigo Cotton Saree" });
    expect(rankSearchRows([inside, prefix], "saree").map((item) => item.id)).toEqual(["prefix", "inside"]);
  });

  test("category and description matches still surface, below name matches", () => {
    const byCategory = row({ id: "category", nameEn: "Everyday Top", category: { nameEn: "Panjabi", nameBn: null } });
    const byDescription = row({ id: "description", nameEn: "Kurti", descriptionEn: "A panjabi-inspired cut." });
    const byName = row({ id: "name", nameEn: "Handloom Panjabi" });
    expect(rankSearchRows([byDescription, byCategory, byName], "panjabi").map((item) => item.id)).toEqual([
      "name",
      "category",
      "description",
    ]);
  });

  test("matches Bangla names and keeps paging deterministic", () => {
    const first = row({ id: "b", nameEn: "Shirt", nameBn: "পাঞ্জাবি", createdAt: new Date("2026-11-01T00:00:00Z") });
    const second = row({ id: "a", nameEn: "Panjabi", createdAt: new Date("2026-12-05T00:00:00Z") });
    const unrelated = row({ id: "c", nameEn: "Headphones" });
    expect(rankSearchRows([first, unrelated], "পাঞ্জাবি").map((item) => item.id)).toEqual(["b", "c"]);
    expect(rankSearchRows([first, second], "panjabi").map((item) => item.id)).toEqual(["a", "b"]);
  });
});
