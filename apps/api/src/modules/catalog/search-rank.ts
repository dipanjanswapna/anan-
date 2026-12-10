/**
 * Catalogue search relevance.
 *
 * Search used to be a single `contains` OR with the database's newest-first
 * ordering, so `search=saree` could surface a shirt that mentions "saree" in a
 * long description before the saree itself. Results are now matched on every
 * token and ranked in application code (name match beats brand, brand beats
 * description), while the database still applies category, price, stock and
 * attribute filters. The candidate window is bounded; very large result sets
 * fall back to stable newest-first paging instead of pretending to have ranked
 * everything.
 *
 * Typo tolerance is deliberately small and local: one edit for short words,
 * two for long ones. It is used for ranking and for the bounded fallback when
 * an exact search finds nothing — never to rewrite a shopper's query in the
 * database filter.
 */

export const SEARCH_CANDIDATE_LIMIT = 300;
export const FUZZY_CANDIDATE_LIMIT = 200;

export type SearchRow = {
  nameEn: string;
  nameBn: string | null;
  descriptionEn: string | null;
  descriptionBn: string | null;
  brand?: string | null;
  searchKeywords?: string | null;
  tags?: string[];
  productCode?: string;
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

/** Standard edit distance, bounded by an early exit on a huge gap. */
export function levenshtein(left: string, right: string): number {
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[right.length];
}

/** How many wrong letters we forgive for a word of this length. */
export function typoTolerance(token: string): number {
  if (token.length <= 4) return 1;
  if (token.length <= 7) return 1;
  return 2;
}

/** True when some word in the text is at most `typoTolerance` edits away. */
export function fuzzyWordMatch(text: string | null | undefined, token: string): boolean {
  if (!text) return false;
  const limit = typoTolerance(token);
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .some((word) => Math.abs(word.length - token.length) <= limit && levenshtein(word, token) <= limit);
}

export function relevanceScore(row: SearchRow, tokens: string[], phrase: string): number {
  const names = [row.nameEn, row.nameBn].filter((value): value is string => Boolean(value));
  const nameEn = row.nameEn.toLowerCase();
  const nameBn = row.nameBn?.toLowerCase() ?? "";
  const joinedName = [nameEn, nameBn].join(" ");
  const brand = (row.brand ?? "").toLowerCase();
  const keywords = (row.searchKeywords ?? "").toLowerCase();
  const tags = (row.tags ?? []).join(" ").toLowerCase();
  const codes = (row.productCode ?? "").toLowerCase();
  const category = [row.category?.nameEn ?? "", row.category?.nameBn ?? ""].join(" ").toLowerCase();
  const descriptions = [row.descriptionEn ?? "", row.descriptionBn ?? ""].join(" ").toLowerCase();

  let score = 0;
  if (nameEn === phrase || nameBn === phrase) score += 1000;
  else if (names.some((name) => name.toLowerCase().startsWith(phrase))) score += 600;
  else if (names.some((name) => name.toLowerCase().includes(phrase))) score += 350;
  // A SKU or product code typed in full is an exact identity match.
  if (codes && codes === phrase) score += 1200;

  let nameHits = 0;
  for (const token of tokens) {
    if (includes(row.nameEn, token) || includes(row.nameBn, token)) {
      score += 90;
      nameHits += 1;
    } else if (includes(brand, token)) {
      score += 70;
    } else if (includes(keywords, token) || includes(tags, token)) {
      score += 55;
    } else if (includes(codes, token)) {
      score += 55;
    } else if (category.includes(token)) {
      score += 35;
    } else if (descriptions.includes(token)) {
      score += 8;
    } else if (fuzzyWordMatch(joinedName, token)) {
      // Typo-tolerant name hit ranks below a real name hit, above description.
      score += 45;
      nameHits += 1;
    } else if (fuzzyWordMatch(brand, token)) {
      score += 30;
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

/**
 * Bounded typo fallback: only rows that genuinely match (directly or with a
 * small typo) are returned, so a misspelled search cannot turn into "show
 * everything".
 */
export function fuzzySearchRows<T extends SearchRow>(rows: T[], search: string): T[] {
  const tokens = searchTokens(search);
  if (!tokens.length) return [];
  const phrase = search.trim().toLowerCase();
  const matched = rows.filter((row) => relevanceScore(row, tokens, phrase) > 0);
  return rankSearchRows(matched, search);
}
