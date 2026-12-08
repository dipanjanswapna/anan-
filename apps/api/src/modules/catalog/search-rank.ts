/**
 * Catalogue search relevance.
 *
 * Search used to be a single `contains` OR with the database's newest-first
 * ordering, so `search=saree` could surface a shirt that mentions "saree" in a
 * long description before the saree itself. Results are now matched on every
 * token and ranked in application code (name match beats description match),
 * while the database still applies category, price, stock and attribute
 * filters. The candidate window is bounded; very large result sets fall back to
 * stable newest-first paging instead of pretending to have ranked everything.
 */

export const SEARCH_CANDIDATE_LIMIT = 300;

export type SearchRow = {
  nameEn: string;
  nameBn: string | null;
  descriptionEn: string | null;
  descriptionBn: string | null;
  category?: { nameEn: string; nameBn: string | null } | null;
  createdAt: Date;
  id: string;
};

/** Normalised tokens, de-duplicated, longest first so phrases score higher. */
export function searchTokens(search?: string | null): string[] {
  const value = search?.trim().toLowerCase();
  if (!value) return [];
  return [...new Set(value.split(/\s+/).filter((token) => token.length > 1))].sort(
    (left, right) => right.length - left.length,
  );
}

function includes(haystack: string | null | undefined, needle: string): boolean {
  return Boolean(haystack && haystack.toLowerCase().includes(needle));
}

export function relevanceScore(row: SearchRow, tokens: string[], phrase: string): number {
  const names = [row.nameEn, row.nameBn].filter((value): value is string => Boolean(value));
  const nameEn = row.nameEn.toLowerCase();
  const nameBn = row.nameBn?.toLowerCase() ?? "";
  const category = [row.category?.nameEn ?? "", row.category?.nameBn ?? ""].join(" ").toLowerCase();
  const descriptions = [row.descriptionEn ?? "", row.descriptionBn ?? ""].join(" ").toLowerCase();

  let score = 0;
  if (nameEn === phrase || nameBn === phrase) score += 1000;
  else if (names.some((name) => name.toLowerCase().startsWith(phrase))) score += 600;
  else if (names.some((name) => name.toLowerCase().includes(phrase))) score += 350;

  let nameHits = 0;
  for (const token of tokens) {
    if (includes(row.nameEn, token) || includes(row.nameBn, token)) {
      score += 90;
      nameHits += 1;
    } else if (category.includes(token)) {
      score += 35;
    } else if (descriptions.includes(token)) {
      score += 8;
    }
  }
  if (tokens.length > 1 && nameHits === tokens.length) score += 120;
  return score;
}

/** Highest relevance first, then newest, then id — deterministic across pages. */
export function rankSearchRows<T extends SearchRow>(rows: T[], search: string): T[] {
  const tokens = searchTokens(search);
  const phrase = search.trim().toLowerCase();
  return [...rows].sort((left, right) => {
    const delta = relevanceScore(right, tokens, phrase) - relevanceScore(left, tokens, phrase);
    if (delta !== 0) return delta;
    const byDate = right.createdAt.getTime() - left.createdAt.getTime();
    if (byDate !== 0) return byDate;
    return left.id.localeCompare(right.id);
  });
}
