import { describe, expect, it } from "vitest";
import {
  productSlug,
  studioChecks,
  studioReadiness,
  variantRowInputsValid,
  type StudioReadinessInput,
} from "./product-studio";

const readyDraft: StudioReadinessInput = {
  nameEn: "Handwoven Cotton Panjabi",
  categoryId: "sub-1",
  attributeState: "idle",
  requiredAttributesMissing: 0,
  mediaCount: 1,
  variantRowCount: 2,
  variantsValid: true,
  productType: "VARIABLE",
  pricePaisa: 220000,
  compareRaw: "2500",
  comparePaisa: 250000,
  costRaw: "1500",
  costPaisa: 150000,
  stockRaw: "0",
  variantStockTotal: 23,
  lowStockAlertRaw: "5",
  weightGramsRaw: "450",
  videoUrl: "",
  seoTitle: "Handwoven Cotton Panjabi",
  seoDescription: "Soft cotton panjabi for daily wear.",
};

describe("productSlug", () => {
  it("builds a lowercase hyphenated slug", () => {
    expect(productSlug("  Handwoven Cotton Panjabi! ")).toBe("handwoven-cotton-panjabi");
  });

  it("falls back to product when there are no Latin letters or digits", () => {
    expect(productSlug("পাঞ্জাবি")).toBe("product");
    expect(productSlug("")).toBe("product");
  });
});

describe("variantRowInputsValid", () => {
  it("accepts a valid colour and size grid", () => {
    expect(
      variantRowInputsValid([
        { colorName: "Black", size: "M", stock: "10", price: "2200" },
        { colorName: "White", size: "M", stock: "0", price: "" },
      ]),
    ).toBe(true);
  });

  it("refuses blank fields, duplicates, negative stock and bad prices", () => {
    expect(variantRowInputsValid([{ colorName: "Black", size: "", stock: "10", price: "" }])).toBe(false);
    expect(
      variantRowInputsValid([
        { colorName: "Black", size: "M", stock: "10", price: "" },
        { colorName: " black ", size: "m", stock: "4", price: "" },
      ]),
    ).toBe(false);
    expect(variantRowInputsValid([{ colorName: "Black", size: "M", stock: "-1", price: "" }])).toBe(false);
    expect(variantRowInputsValid([{ colorName: "Black", size: "M", stock: "2", price: "0" }])).toBe(false);
  });
});

describe("studioReadiness", () => {
  it("reports every section ready for a complete listing", () => {
    const readiness = studioReadiness(readyDraft);
    expect(readiness.percent).toBe(100);
    expect(readiness.completed).toBe(8);
    expect(readiness.steps.every((step) => step.complete)).toBe(true);
  });

  it("flags missing media, SEO and shipping weight without blocking a draft", () => {
    const readiness = studioReadiness({
      ...readyDraft,
      mediaCount: 0,
      weightGramsRaw: "",
      seoTitle: "",
      seoDescription: "",
    });
    expect(readiness.percent).toBe(63);
    expect(readiness.steps.find((step) => step.id === "media")?.complete).toBe(false);
    expect(readiness.steps.find((step) => step.id === "shipping")?.complete).toBe(false);
    expect(readiness.steps.find((step) => step.id === "seo")?.complete).toBe(false);
  });

  it("requires category fields to finish loading and all required fields to be filled", () => {
    const loading = studioReadiness({ ...readyDraft, attributeState: "loading" });
    expect(loading.steps.find((step) => step.id === "category")?.complete).toBe(false);
    const missing = studioReadiness({ ...readyDraft, requiredAttributesMissing: 2 });
    expect(missing.steps.find((step) => step.id === "category")?.detail).toContain("2 required category fields");
  });

  it("allows a single stock product without variants and rejects an empty variable product", () => {
    const simple = studioReadiness({
      ...readyDraft,
      productType: "PHYSICAL",
      variantRowCount: 0,
      stockRaw: "7",
    });
    expect(simple.steps.find((step) => step.id === "variants")?.complete).toBe(true);
    const variable = studioReadiness({
      ...readyDraft,
      productType: "VARIABLE",
      variantRowCount: 0,
      stockRaw: "7",
    });
    expect(variable.steps.find((step) => step.id === "variants")?.complete).toBe(false);
  });
});

describe("studioChecks", () => {
  it("returns no warnings for a complete listing", () => {
    expect(studioChecks(readyDraft)).toEqual([]);
  });

  it("reports cost, stock, video and missing picture problems", () => {
    const checks = studioChecks({
      ...readyDraft,
      mediaCount: 0,
      costPaisa: 230000,
      stockRaw: "0",
      variantRowCount: 0,
      variantStockTotal: 0,
      productType: "PHYSICAL",
      videoUrl: "not-a-url",
      seoTitle: "",
    });
    expect(checks).toContain("Add at least one picture before publishing.");
    expect(checks).toContain("Cost price is equal to or higher than the selling price.");
    expect(checks).toContain("Stock is zero. Shoppers cannot order until you add stock.");
    expect(checks).toContain("Product video URL must start with http:// or https://.");
    expect(checks).toContain("Add an SEO title (up to 70 characters).");
  });
});
