import { takaToPaisa } from "./format";

/**
 * Pure helpers for the Product Studio UI. They only describe what the seller
 * or Admin has typed so far; the API remains the source of truth for saving,
 * validation and approval.
 */
export type StudioStepId =
  | "basic"
  | "category"
  | "media"
  | "variants"
  | "pricing"
  | "inventory"
  | "shipping"
  | "seo";

export type StudioStepCheck = {
  id: StudioStepId;
  complete: boolean;
  detail: string;
};

export type StudioReadinessInput = {
  nameEn: string;
  categoryId: string;
  attributeState: "idle" | "loading" | "error";
  requiredAttributesMissing: number;
  mediaCount: number;
  variantRowCount: number;
  variantsValid: boolean;
  productType: string;
  pricePaisa: number | null;
  compareRaw: string;
  comparePaisa: number | null;
  costRaw: string;
  costPaisa: number | null;
  stockRaw: string;
  variantStockTotal: number;
  lowStockAlertRaw: string;
  weightGramsRaw: string;
  videoUrl: string;
  seoTitle: string;
  seoDescription: string;
};

export type StudioReadiness = {
  percent: number;
  completed: number;
  total: number;
  steps: StudioStepCheck[];
};

export function productSlug(nameEn: string): string {
  return (
    nameEn
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-") || "product"
  );
}

export function variantRowInputsValid(
  rows: Array<{ colorName: string; size: string; stock: string; price: string }>,
): boolean {
  if (!rows.length) return true;
  const seen = new Set<string>();
  for (const row of rows) {
    const colour = row.colorName.trim().toLowerCase();
    const size = row.size.trim().toLowerCase();
    if (!colour || !size) return false;
    const key = `${colour}::${size}`;
    if (seen.has(key)) return false;
    seen.add(key);
    const stockRaw = row.stock.trim();
    if (!/^\d+$/.test(stockRaw)) return false;
    if (row.price.trim()) {
      const price = takaToPaisa(row.price);
      if (price === null || price < 100) return false;
    }
  }
  return true;
}

function wholeNumber(value: string): boolean {
  return /^\d+$/.test(value.trim());
}

export function studioReadiness(input: StudioReadinessInput): StudioReadiness {
  const basicComplete = input.nameEn.trim().length >= 3;
  const categoryComplete =
    Boolean(input.categoryId) &&
    input.attributeState === "idle" &&
    input.requiredAttributesMissing === 0;
  const mediaComplete = input.mediaCount > 0;
  const variantsComplete =
    input.variantRowCount > 0
      ? input.variantsValid
      : input.productType !== "VARIABLE";
  const priceOk = input.pricePaisa !== null && input.pricePaisa >= 100;
  const compareOk =
    !input.compareRaw.trim() ||
    (input.comparePaisa !== null &&
      input.pricePaisa !== null &&
      input.comparePaisa > input.pricePaisa);
  const costOk = !input.costRaw.trim() || input.costPaisa !== null;
  const pricingComplete = priceOk && compareOk && costOk;
  const stockOk =
    input.variantRowCount > 0
      ? input.variantsValid && input.variantStockTotal >= 0
      : wholeNumber(input.stockRaw);
  const inventoryComplete = stockOk && wholeNumber(input.lowStockAlertRaw);
  const shippingComplete = wholeNumber(input.weightGramsRaw) && Number(input.weightGramsRaw) > 0;
  const videoOk =
    !input.videoUrl.trim() || /^https?:\/\//i.test(input.videoUrl.trim());
  const seoComplete =
    input.seoTitle.trim().length > 0 &&
    input.seoDescription.trim().length > 0 &&
    videoOk;

  let categoryDetail = "Choose the subcategory for this product.";
  if (input.categoryId) {
    if (input.attributeState === "loading") categoryDetail = "Loading category fields.";
    else if (input.attributeState === "error") categoryDetail = "Category fields could not be loaded.";
    else if (input.requiredAttributesMissing > 0)
      categoryDetail = `${input.requiredAttributesMissing} required category field${input.requiredAttributesMissing === 1 ? "" : "s"} missing.`;
    else categoryDetail = "Category and required fields are ready.";
  }

  const steps: StudioStepCheck[] = [
    {
      id: "basic",
      complete: basicComplete,
      detail: basicComplete ? "Product name is ready." : "Add a product name of at least 3 characters.",
    },
    {
      id: "category",
      complete: categoryComplete,
      detail: categoryDetail,
    },
    {
      id: "variants",
      complete: variantsComplete,
      detail: !variantsComplete
        ? input.variantRowCount > 0
          ? "Check variant rows: each needs a colour, size, valid stock and a unique combination."
          : "Variable products need at least one colour × size combination."
        : input.variantRowCount > 0
          ? `${input.variantRowCount} variant${input.variantRowCount === 1 ? "" : "s"} ready.`
          : "Single stock product — no variants needed.",
    },
    {
      id: "media",
      complete: mediaComplete,
      detail: mediaComplete ? `${input.mediaCount} picture${input.mediaCount === 1 ? "" : "s"} added.` : "Add at least one picture before publishing.",
    },
    {
      id: "pricing",
      complete: pricingComplete,
      detail: !priceOk
        ? "Enter a selling price of at least ৳1."
        : !compareOk
          ? "Regular price must be a valid amount higher than the selling price."
          : !costOk
            ? "Cost price is not a valid amount."
            : "Selling and regular prices are valid.",
    },
    {
      id: "inventory",
      complete: inventoryComplete,
      detail: inventoryComplete ? "Stock and low-stock alert are ready." : "Enter whole-number stock and low-stock alert values.",
    },
    {
      id: "shipping",
      complete: shippingComplete,
      detail: shippingComplete ? "Weight is ready for delivery estimates." : "Add product weight in grams for delivery estimates.",
    },
    {
      id: "seo",
      complete: seoComplete,
      detail: !videoOk
        ? "Product video URL must start with http:// or https://."
        : seoComplete
          ? "SEO title and meta description are ready."
          : "Add an SEO title and meta description for search.",
    },
  ];

  const completed = steps.filter((step) => step.complete).length;
  return {
    percent: Math.round((completed / steps.length) * 100),
    completed,
    total: steps.length,
    steps,
  };
}

export function studioChecks(input: StudioReadinessInput): string[] {
  const checks: string[] = [];
  if (input.mediaCount < 1) checks.push("Add at least one picture before publishing.");
  if (input.productType === "VARIABLE" && input.variantRowCount === 0) {
    checks.push("A variable product needs at least one colour × size combination.");
  }
  if (input.variantRowCount > 0 && !input.variantsValid) {
    checks.push("Check variant rows: each needs a colour, size, valid stock and a unique combination.");
  }
  if (
    input.pricePaisa !== null &&
    input.costPaisa !== null &&
    input.pricePaisa >= 100 &&
    input.costPaisa >= input.pricePaisa
  ) {
    checks.push("Cost price is equal to or higher than the selling price.");
  }
  if (
    input.compareRaw.trim() &&
    (input.comparePaisa === null || input.pricePaisa === null || input.comparePaisa <= input.pricePaisa)
  ) {
    checks.push("Regular price must be a valid amount higher than the selling price.");
  }
  const stock = input.variantRowCount > 0 ? input.variantStockTotal : Number(input.stockRaw);
  if (!Number.isFinite(stock) || stock <= 0) {
    checks.push("Stock is zero. Shoppers cannot order until you add stock.");
  }
  if (input.videoUrl.trim() && !/^https?:\/\//i.test(input.videoUrl.trim())) {
    checks.push("Product video URL must start with http:// or https://.");
  }
  if (!input.seoTitle.trim()) checks.push("Add an SEO title (up to 70 characters).");
  if (!input.seoDescription.trim()) checks.push("Add a meta description (up to 320 characters).");
  return checks;
}

/** One near-duplicate listing row, as returned by the duplicate lookup and save/submit re-check. */
export type DuplicateProductMatch = {
  id: string;
  nameEn: string;
  productCode: string;
  slug?: string;
  status: string;
};

/**
 * Non-blocking warning the API re-checks on product create/update/submit and
 * returns as the additive `duplicateWarning` field (null when clear).
 * `nameEn` is the saved name that was checked, so the builder can drop the
 * warning as soon as the seller edits the name away from it.
 */
export type DuplicateWarning = {
  message: string;
  nameEn: string;
  duplicates: DuplicateProductMatch[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Parse `duplicateWarning` out of a save/submit payload; anything malformed reads as no warning. */
export function parseDuplicateWarning(payload: unknown): DuplicateWarning | null {
  if (!isRecord(payload) || !isRecord(payload.duplicateWarning)) return null;
  const warning = payload.duplicateWarning;
  if (!Array.isArray(warning.duplicates)) return null;
  const duplicates = warning.duplicates.filter(
    (row): row is DuplicateProductMatch =>
      isRecord(row) &&
      typeof row.id === "string" &&
      typeof row.nameEn === "string" &&
      typeof row.productCode === "string" &&
      typeof row.status === "string",
  );
  if (!duplicates.length) return null;
  return {
    message:
      typeof warning.message === "string" && warning.message.trim()
        ? warning.message
        : "Possible duplicate product in your store. Check the old listing before you continue.",
    nameEn: typeof warning.nameEn === "string" ? warning.nameEn : "",
    duplicates,
  };
}

/** The saved warning only applies while the name field still holds the checked name. */
export function duplicateWarningForName(warning: DuplicateWarning | null, nameEn: string): DuplicateWarning | null {
  if (!warning) return null;
  if (!warning.nameEn) return warning;
  return warning.nameEn.trim().toLowerCase() === nameEn.trim().toLowerCase() ? warning : null;
}

/** Short toast line for a save/submit that succeeded with a duplicate warning. */
export function duplicateWarningText(warning: DuplicateWarning | null): string {
  if (!warning?.duplicates.length) return "";
  const first = warning.duplicates[0];
  const extra = warning.duplicates.length > 1 ? ` and ${warning.duplicates.length - 1} more` : "";
  return `Saved anyway — possible duplicate of “${first.nameEn}” (${first.productCode})${extra}. Check the old listing.`;
}
