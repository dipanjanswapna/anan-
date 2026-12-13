/**
 * Listing SEO checks that run before a product can go to Admin review.
 *
 * The storefront metadata falls back to the name/description when these are
 * empty, so a listing is never un-indexable — but a too-long title or a
 * missing description hurts search results. These are hard limits, not
 * advice: submit refuses and says exactly what to fix. Lengths follow the
 * DTO caps (title 70, description 320) and common search-result limits.
 */

export type SeoFields = {
  nameEn: string;
  seoTitle: string | null;
  seoDescription: string | null;
  shortDescriptionEn: string | null;
  descriptionEn: string | null;
};

export const SEO_LIMITS = {
  titleMax: 70,
  descriptionMin: 70,
  descriptionMax: 320,
} as const;

/** Problems that block submission; empty means the listing is ready. */
export function seoBlockers(fields: SeoFields): string[] {
  const problems: string[] = [];
  const title = (fields.seoTitle ?? fields.nameEn).trim();
  const description = (fields.seoDescription ?? fields.shortDescriptionEn ?? fields.descriptionEn ?? "").trim();

  if (title.length > SEO_LIMITS.titleMax) {
    problems.push(`SEO title is ${title.length} characters; the limit is ${SEO_LIMITS.titleMax}. Shorten it.`);
  }
  if (!description) {
    problems.push("Add a short description. Search results and the product page use it.");
  } else if (description.length < SEO_LIMITS.descriptionMin) {
    problems.push(`Description is only ${description.length} characters. Write at least ${SEO_LIMITS.descriptionMin} so search results show a useful summary.`);
  } else if (description.length > SEO_LIMITS.descriptionMax) {
    problems.push(`Description is ${description.length} characters; the limit is ${SEO_LIMITS.descriptionMax}.`);
  }
  return problems;
}
