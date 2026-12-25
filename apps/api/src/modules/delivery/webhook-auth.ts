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

/**
 * Strip personal data before a courier webhook body is stored for replay and
 * audit. Only provider references, status words, amounts and timestamps stay.
 * Recipient / customer names, phones, emails, addresses and notes are dropped.
 * Unknown keys are dropped too, so a new provider field cannot leak PII in.
 */
export function sanitizeWebhookPayload(body: unknown): Record<string, unknown> {
  const allowed = new Set([
    "id", "event", "notification_type", "type", "status", "delivery_status", "order_status",
    "return_status", "consignment_id", "consignment", "invoice", "merchant_order_id",
    "merchant_order_reference", "order_number", "barcode", "tracking_code", "cod_amount",
    "delivery_charge", "amount", "payment_id", "payment_reference", "reason", "journey",
    "message", "tracking_message", "updated_at", "timestamp", "date", "time", "created_at",
    "account_type", "merchant_id", "store_id", "hub_id", "city_id", "zone_id", "area_id",
  ]);
  const clean = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
      if (key === "data" && raw && typeof raw === "object" && !Array.isArray(raw)) {
        const nested = clean(raw);
        if (Object.keys(nested).length) out.data = nested;
        continue;
      }
      if (!allowed.has(key)) continue;
      if (typeof raw === "string") out[key] = raw.slice(0, 300);
      else if (typeof raw === "number" || typeof raw === "boolean" || raw === null) out[key] = raw;
    }
    return out;
  };
  return clean(body);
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
