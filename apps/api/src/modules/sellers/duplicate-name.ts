/**
 * Near-duplicate product-name scoring for the seller duplicate warning.
 *
 * The old check only matched the exact name (case-insensitive), so
 * "Cotton Panjabi - Eid Edition" never warned against "Cotton Panjabi".
 * This scores token overlap instead: exact normalized names score 1, a name
 * that contains the other scores high, and shared-word listings score by
 * Jaccard similarity. It only drives a non-blocking warning, so a generous
 * threshold is right; the seller still decides.
 */

const STOP_WORDS = new Set(["the", "a", "an", "for", "and", "with", "new", "best", "premium"]);

export function normalizeProductName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function tokens(name: string): Set<string> {
  return new Set(
    normalizeProductName(name)
      .split(" ")
      .filter((token) => token.length > 1 && !STOP_WORDS.has(token)),
  );
}

/** 0 = unrelated, 1 = same name after normalization. */
export function duplicateNameScore(candidate: string, existing: string): number {
  const a = normalizeProductName(candidate);
  const b = normalizeProductName(existing);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const aTokens = tokens(candidate);
  const bTokens = tokens(existing);
  if (!aTokens.size || !bTokens.size) return 0;
  const shared = [...aTokens].filter((token) => bTokens.has(token)).length;
  if (!shared) return 0;
  const jaccard = shared / new Set([...aTokens, ...bTokens]).size;
  const containment = shared / Math.min(aTokens.size, bTokens.size);
  // A short name fully inside a longer one ("Cotton Panjabi" inside
  // "Cotton Panjabi Eid Edition 2026") is the classic duplicate shape.
  return Math.max(jaccard, containment >= 1 ? 0.85 : containment * 0.8);
}

export const DUPLICATE_WARNING_THRESHOLD = 0.5;
