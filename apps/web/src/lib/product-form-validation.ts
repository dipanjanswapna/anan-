/**
 * Inline validation for the seller Product Studio form.
 *
 * Mirrors the rules that actually block saving a draft (builder checks) and
 * submitting for Admin review (server `seoBlockers` + picture requirement),
 * so the seller sees a red mark and a small fix-it note under the exact
 * field instead of one big banner at the top. The server stays the
 * authority; `mapServerErrorToField` turns its refusal messages back into
 * the same field-level notes.
 */

export type ProductFieldId =
  | "nameEn"
  | "category"
  | "attributes"
  | "variants"
  | "images"
  | "price"
  | "compareAt"
  | "cost"
  | "sizeChart"
  | "shortDescriptionEn"
  | "descriptionEn"
  | "seoTitle"
  | "seoDescription";

export type ProductFieldError = {
  field: ProductFieldId;
  /** Product Studio section that contains the field. */
  step: "basic" | "category" | "variants" | "media" | "pricing" | "shipping" | "seo";
  /** Problem + how to fix it, shown in small text under the field. */
  message: string;
};

/** Same limits as the API's seo-validation.ts. */
export const DESCRIPTION_MIN = 70;
export const DESCRIPTION_MAX = 320;
export const SEO_TITLE_MAX = 70;

export type DescriptionFields = {
  seoDescription: string;
  shortDescriptionEn: string;
  descriptionEn: string;
};

/**
 * The description search results use, in the server's fallback order.
 * `source` is the field the seller should edit to change it.
 */
export function effectiveDescription(fields: DescriptionFields): {
  text: string;
  source: "seoDescription" | "shortDescriptionEn" | "descriptionEn" | null;
} {
  if (fields.seoDescription.trim()) return { text: fields.seoDescription.trim(), source: "seoDescription" };
  if (fields.shortDescriptionEn.trim()) return { text: fields.shortDescriptionEn.trim(), source: "shortDescriptionEn" };
  if (fields.descriptionEn.trim()) return { text: fields.descriptionEn.trim(), source: "descriptionEn" };
  return { text: "", source: null };
}

export function descriptionProblem(fields: DescriptionFields): ProductFieldError | null {
  const { text, source } = effectiveDescription(fields);
  const field: ProductFieldId = source ?? "shortDescriptionEn";
  const step = field === "seoDescription" ? "seo" : "basic";
  if (!text) {
    return {
      field,
      step,
      message: `Add a description of at least ${DESCRIPTION_MIN} characters (about 12–15 words: what it is, material or size, who it is for). Search results and the product page use it.`,
    };
  }
  if (text.length < DESCRIPTION_MIN) {
    return {
      field,
      step,
      message: `Description is only ${text.length} characters — write at least ${DESCRIPTION_MIN} (about 12–15 words: what it is, material or size, who it is for) so search results show a useful summary.`,
    };
  }
  if (text.length > DESCRIPTION_MAX) {
    return {
      field,
      step,
      message: `Description is ${text.length} characters — shorten it to ${DESCRIPTION_MAX} or less so search results do not cut it off.`,
    };
  }
  return null;
}

export type ProductFormInput = DescriptionFields & {
  nameEn: string;
  categoryId: string;
  attributeState: "idle" | "loading" | "error";
  /** Label of the first missing required category field, if any. */
  missingRequiredAttribute: string | null;
  pricePaisa: number | null;
  compareRaw: string;
  comparePaisa: number | null;
  costRaw: string;
  costPaisa: number | null;
  variantsValid: boolean;
  sizeChartInvalid: boolean;
  seoTitle: string;
  mediaCount: number;
};

/**
 * Field errors for one mode. "save" is what blocks saving a draft;
 * "review" adds the Admin-review rules (description length, SEO title,
 * at least one picture). Draft saving is never blocked by review rules.
 */
export function validateProductForm(input: ProductFormInput, mode: "save" | "review"): ProductFieldError[] {
  const errors: ProductFieldError[] = [];

  if (input.nameEn.trim().length < 3) {
    errors.push({
      field: "nameEn",
      step: "basic",
      message: "Enter a product name of at least 3 characters, for example “Handwoven cotton panjabi”.",
    });
  }
  if (!input.categoryId) {
    errors.push({
      field: "category",
      step: "category",
      message: "Choose a Mother Category, then a Category, then a Subcategory — all three, in order.",
    });
  } else if (input.attributeState === "loading") {
    errors.push({
      field: "category",
      step: "category",
      message: "Category fields are still loading. Wait a moment, then save again.",
    });
  } else if (input.attributeState === "error") {
    errors.push({
      field: "category",
      step: "category",
      message: "Category fields could not be loaded. Refresh the page before saving.",
    });
  } else if (input.missingRequiredAttribute) {
    errors.push({
      field: "attributes",
      step: "category",
      message: `${input.missingRequiredAttribute} is required for this category — fill it in above.`,
    });
  }
  if (!input.variantsValid) {
    errors.push({
      field: "variants",
      step: "variants",
      message:
        "Each variant needs a colour, a size, whole-number stock and a unique colour × size combination. Variant prices must be at least ৳1 when set.",
    });
  }
  if (input.pricePaisa === null || input.pricePaisa < 100) {
    errors.push({
      field: "price",
      step: "pricing",
      message: "Enter a selling price of at least ৳1, numbers only (for example 2200).",
    });
  }
  if (input.compareRaw.trim() && input.comparePaisa === null) {
    errors.push({
      field: "compareAt",
      step: "pricing",
      message: "The regular (compare-at) price is not a valid amount — type numbers only, or leave it blank.",
    });
  } else if (
    input.comparePaisa !== null &&
    input.pricePaisa !== null &&
    input.comparePaisa <= input.pricePaisa
  ) {
    errors.push({
      field: "compareAt",
      step: "pricing",
      message: "The regular (compare-at) price must be higher than the selling price, or leave it blank.",
    });
  }
  if (input.costRaw.trim() && input.costPaisa === null) {
    errors.push({
      field: "cost",
      step: "pricing",
      message: "The cost price is not a valid amount — type numbers only, or leave it blank.",
    });
  }
  if (input.sizeChartInvalid) {
    errors.push({
      field: "sizeChart",
      step: "shipping",
      message: "A size chart needs at least one measurement column and one size row — add them, or turn the size chart off.",
    });
  }

  if (mode === "review") {
    const description = descriptionProblem(input);
    if (description) errors.push(description);
    const title = (input.seoTitle.trim() || input.nameEn.trim());
    if (title.length > SEO_TITLE_MAX) {
      errors.push({
        field: "seoTitle",
        step: "seo",
        message: `SEO title is ${title.length} characters — shorten it to ${SEO_TITLE_MAX} or less so search results do not cut it off.`,
      });
    }
    if (input.mediaCount < 1) {
      errors.push({
        field: "images",
        step: "media",
        message: "Add at least one picture in Media Studio before submitting for review. A draft can be saved without one.",
      });
    }
  }

  return errors;
}

/**
 * Turn a server refusal message into the field it belongs to, so it can be
 * shown under that field instead of as a top banner. Returns null when the
 * message does not name a known field (caller shows it as a small line).
 */
export function mapServerErrorToField(message: string): ProductFieldError | null {
  const text = message.trim();
  if (!text) return null;

  const shortDescription = text.match(/Description is only (\d+) characters/i);
  if (shortDescription) {
    return {
      field: "shortDescriptionEn",
      step: "basic",
      message: `Description is only ${shortDescription[1]} characters — write at least ${DESCRIPTION_MIN} (about 12–15 words: what it is, material or size, who it is for), then save changes and submit again.`,
    };
  }
  if (/Add a short description/i.test(text)) {
    return {
      field: "shortDescriptionEn",
      step: "basic",
      message: `Add a description of at least ${DESCRIPTION_MIN} characters (about 12–15 words: what it is, material or size, who it is for), then save changes and submit again.`,
    };
  }
  const longDescription = text.match(/Description is (\d+) characters/i);
  if (longDescription) {
    return {
      field: "seoDescription",
      step: "seo",
      message: `Description is ${longDescription[1]} characters — shorten it to ${DESCRIPTION_MAX} or less, then save changes and submit again.`,
    };
  }
  const longTitle = text.match(/SEO title is (\d+) characters/i);
  if (longTitle) {
    return {
      field: "seoTitle",
      step: "seo",
      message: `SEO title is ${longTitle[1]} characters — shorten it to ${SEO_TITLE_MAX} or less, then save changes and submit again.`,
    };
  }
  if (/image|picture/i.test(text)) {
    return {
      field: "images",
      step: "media",
      message: "Add at least one picture in Media Studio before submitting for review.",
    };
  }
  if (/price/i.test(text)) {
    return { field: "price", step: "pricing", message: text };
  }
  if (/category/i.test(text)) {
    return { field: "category", step: "category", message: text };
  }
  if (/name/i.test(text)) {
    return { field: "nameEn", step: "basic", message: text };
  }
  return null;
}
