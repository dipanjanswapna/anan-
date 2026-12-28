import { DUPLICATE_WARNING_THRESHOLD, duplicateNameScore, normalizeProductName } from "./duplicate-name";

describe("duplicate product name scoring", () => {
  it("normalizes case, punctuation and spacing", () => {
    expect(normalizeProductName("  Cotton  PANJABI!! ")).toBe("cotton panjabi");
    expect(duplicateNameScore("Cotton Panjabi", "cotton panjabi")).toBe(1);
  });

  it("warns when one name contains the other with extra words", () => {
    expect(duplicateNameScore("Cotton Panjabi Eid Edition", "Cotton Panjabi"))
      .toBeGreaterThanOrEqual(DUPLICATE_WARNING_THRESHOLD);
    expect(duplicateNameScore("Wireless Headphones", "Wireless Noise Cancelling Headphones"))
      .toBeGreaterThanOrEqual(DUPLICATE_WARNING_THRESHOLD);
  });

  it("warns on reordered shared words", () => {
    expect(duplicateNameScore("Panjabi Cotton Mens", "Mens Cotton Panjabi"))
      .toBeGreaterThanOrEqual(DUPLICATE_WARNING_THRESHOLD);
  });

  it("does not warn on unrelated listings", () => {
    expect(duplicateNameScore("Cotton Panjabi", "Leather Wallet")).toBeLessThan(DUPLICATE_WARNING_THRESHOLD);
    expect(duplicateNameScore("Cotton Panjabi", "Cotton Saree Jamdani Handloom")).toBeLessThan(DUPLICATE_WARNING_THRESHOLD);
    expect(duplicateNameScore("", "Cotton Panjabi")).toBe(0);
  });
});
