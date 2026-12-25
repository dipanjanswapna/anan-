import { timingSafeEqual } from "node:crypto";

/**
 * Pure helpers for courier webhook credential extraction and constant-time
 * comparison. No database, no network, no logging.
 *
 * RedX sends its callback credential in the callback URL query string
 * (`?token=<secret>`, RedX webhook document). The `API-ACCESS-TOKEN` header is
 * still accepted as an additional form for existing setups. The token is never
 * stored, returned or logged by these helpers.
 */

export function webhookQueryToken(query: Record<string, unknown> | undefined | null): string | null {
  if (!query) return null;
  const raw = query.token;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Candidate secrets from one RedX webhook request, query token first. */
export function redxCredentialValues(
  headers: Record<string, string | undefined>,
  query?: Record<string, unknown> | null,
): string[] {
  const values: string[] = [];
  const token = webhookQueryToken(query);
  if (token) values.push(token);
  const bag: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(headers ?? {})) bag[name.toLowerCase()] = value;
  const header = bag["api-access-token"] ?? bag["authorization"];
  if (header) {
    const cleaned = header.replace(/^Bearer\s+/i, "").trim();
    if (cleaned) values.push(cleaned);
  }
  return values;
}

/** True when any supplied value equals the stored secret (constant-time). */
export function matchesAnySecret(candidates: string[], secret: string): boolean {
  if (!secret) return false;
  const expected = Buffer.from(secret);
  return candidates.some((candidate) => {
    const supplied = Buffer.from(candidate);
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  });
}
