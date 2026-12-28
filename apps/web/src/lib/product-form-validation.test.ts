import { describe, expect, it } from "vitest";
import {
  descriptionProblem,
  effectiveDescription,
  mapServerErrorToField,
  validateProductForm,
  type ProductFormInput,
} from "./product-form-validation";

const valid: ProductFormInput = {
  nameEn: "Handwoven cotton panjabi",
  categoryId: "cat-1",
  attributeState: "idle",
  missingRequiredAttribute: null,
  pricePaisa: 220000,
  compareRaw: "",
  comparePaisa: null,
  costRaw: "",
  costPaisa: null,
  variantsValid: true,
  sizeChartInvalid: false,
  seoTitle: "",
  seoDescription: "",
  shortDescriptionEn: "Soft handwoven cotton panjabi with a regular fit, made for Eid and everyday wear.",
  descriptionEn: "",
  mediaCount: 2,
};

describe("descriptionProblem", () => {
  it("flags a 14-character description with the fix", () => {
    const problem = descriptionProblem({ seoDescription: "", shortDescriptionEn: "Nice panjabi!!", descriptionEn: "" });
    expect(problem?.field).toBe("shortDescriptionEn");
    expect(problem?.message).toContain("only 14 characters");
    expect(problem?.message).toContain("at least 70");
  });

  it("clears once the description reaches 70 characters", () => {
    expect(
      descriptionProblem({ seoDescription: "", shortDescriptionEn: "x".repeat(70), descriptionEn: "" }),
    ).toBeNull();
  });

  it("points at the field the server would read first", () => {
    const problem = descriptionProblem({ seoDescription: "short", shortDescriptionEn: "x".repeat(80), descriptionEn: "" });
    expect(problem?.field).toBe("seoDescription");
    expect(problem?.step).toBe("seo");
    expect(effectiveDescription({ seoDescription: "", shortDescriptionEn: "", descriptionEn: "full text" }).source).toBe(
      "descriptionEn",
    );
  });

  it("flags empty and over-long descriptions", () => {
    expect(descriptionProblem({ seoDescription: "", shortDescriptionEn: "", descriptionEn: "" })?.message).toContain(
      "at least 70",
    );
    expect(
      descriptionProblem({ seoDescription: "x".repeat(321), shortDescriptionEn: "", descriptionEn: "" })?.message,
    ).toContain("shorten it to 320");
  });
});

describe("validateProductForm", () => {
  it("accepts a valid listing for review", () => {
    expect(validateProductForm(valid, "review")).toEqual([]);
  });

  it("never blocks a draft save on review-only rules", () => {
    const draft = { ...valid, shortDescriptionEn: "Nice panjabi!!", mediaCount: 0 };
    expect(validateProductForm(draft, "save")).toEqual([]);
    const review = validateProductForm(draft, "review");
    expect(review.map((error) => error.field)).toEqual(["shortDescriptionEn", "images"]);
  });

  it("marks each invalid save field separately", () => {
    const errors = validateProductForm(
      { ...valid, nameEn: "ab", categoryId: "", pricePaisa: null, compareRaw: "100", comparePaisa: 10000, variantsValid: false },
      "save",
    );
    expect(errors.map((error) => error.field)).toEqual(["nameEn", "category", "variants", "price"]);
  });

  it("flags compare-at at or below the selling price", () => {
    const errors = validateProductForm({ ...valid, compareRaw: "2000", comparePaisa: 200000 }, "save");
    expect(errors).toHaveLength(1);
    expect(errors[0].field).toBe("compareAt");
  });
});

describe("mapServerErrorToField", () => {
  it("maps the server description refusal to the description field", () => {
    const mapped = mapServerErrorToField(
      "Description is only 14 characters. Write at least 70 so search results show a useful summary.",
    );
    expect(mapped?.field).toBe("shortDescriptionEn");
    expect(mapped?.message).toContain("save changes and submit again");
  });

  it("maps title and picture refusals, and leaves unknown errors unmapped", () => {
    expect(mapServerErrorToField("SEO title is 90 characters; the limit is 70. Shorten it.")?.field).toBe("seoTitle");
    expect(mapServerErrorToField("Add at least one image before submitting.")?.field).toBe("images");
    expect(mapServerErrorToField("Something went wrong.")).toBeNull();
    expect(mapServerErrorToField("")).toBeNull();
  });
});
