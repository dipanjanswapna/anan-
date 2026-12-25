import { matchesAnySecret } from "../webhook-auth";
import { normalizeBdPhone } from "../courier-providers";

/**
 * Pure Paperfly rules: credential fields, order payload (including the two
 * documented optional fields), webhook verification and event mapping.
 * No database, no network, no logging.
 *
 * Reference: the Paperfly API text supplied with the brief. It shows no
 * sandbox host and no HMAC signature algorithm, so none is invented here:
 * - base URL stays https://api.paperfly.com.bd (inside the library);
 * - `PFL-Courier-Signature` is compared with the stored secret as a raw value
 *   in constant time. Ask Paperfly whether that header is the raw secret or a
 *   hash before adding signature verification.
 */

export const PAPERFLY_CREDENTIAL_FIELDS = ["PAPERFLY_USERNAME", "PAPERFLY_PASSWORD", "PAPERFLY_API_KEY"] as const;

export function missingPaperflyFields(input: Record<string, unknown>): string[] {
  return PAPERFLY_CREDENTIAL_FIELDS.filter((name) => !String(input[name] ?? "").trim());
}

export type PaperflyTokenHealth = "MISSING" | "UNTESTED" | "OK" | "FAILED";

/** Same rule as RedX: never OK without a real provider test. */
export function paperflyTokenHealth(input: { hasCredentials: boolean; lastTestedAt?: Date | null; lastTestError?: string | null }): PaperflyTokenHealth {
  if (!input.hasCredentials) return "MISSING";
  if (!input.lastTestedAt) return "UNTESTED";
  return input.lastTestError ? "FAILED" : "OK";
}

/** Only documented credential field names, for the Admin view. Never values. */
export function savedPaperflyFields(encryptedFields: string): string[] {
  return String(encryptedFields ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => (PAPERFLY_CREDENTIAL_FIELDS as readonly string[]).includes(name));
}

/** Optional alternate phone, normalised; null when empty or not a BD mobile. */
export function paperflyAltPhone(value: unknown): string | null {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const phone = normalizeBdPhone(value);
  return /^01[3-9]\d{8}$/.test(phone) ? phone : null;
}

/** Optional instruction text, trimmed; null when empty. */
export function paperflyInstruction(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, 255) : null;
}

export type PaperflyOrderInput = {
  merchantOrderReference: string;
  storeName: string;
  productBrief: string;
  packagePrice: string;
  max_weight: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  custAltPhone?: string | null;
  specialInstruction?: string | null;
  orderType?: string;
  exchangeDescription?: string;
  exchangePrice?: string;
  exchangeWeight?: string;
};

/**
 * Build the `new_order_v2.php` body. Only documented fields are written.
 * `custAltPhone` and `specialInstruction` are sent only when a usable value
 * exists: Paperfly treats both as optional.
 */
export function buildPaperflyOrderPayload(input: {
  merchantOrderReference: string;
  storeName: string;
  productBrief: string;
  packagePrice: string;
  weightKg: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  altPhone?: unknown;
  specialInstruction?: unknown;
  exchange?: { description: string; priceTaka: string; weightKg: string } | null;
}): PaperflyOrderPayload {
  const payload: PaperflyOrderPayload = {
    merchantOrderReference: input.merchantOrderReference,
    storeName: input.storeName || "ANAN seller",
    productBrief: input.productBrief,
    packagePrice: input.packagePrice,
    max_weight: input.weightKg,
    customerName: input.customerName,
    customerAddress: input.customerAddress,
    customerPhone: input.customerPhone,
  };
  const altPhone = paperflyAltPhone(input.altPhone);
  if (altPhone) payload.custAltPhone = altPhone;
  const instruction = paperflyInstruction(input.specialInstruction);
  if (instruction) payload.specialInstruction = instruction;
  if (input.exchange) {
    payload.orderType = "Exchange";
    payload.exchangeDescription = input.exchange.description.slice(0, 200);
    payload.exchangePrice = input.exchange.priceTaka;
    payload.exchangeWeight = input.exchange.weightKg;
  }
  return payload;
}

/** The RouteXpress type has no optional fields, so this local shape is used. */
export type PaperflyOrderPayload = {
  merchantOrderReference: string;
  storeName: string;
  productBrief: string;
  packagePrice: string;
  max_weight: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  custAltPhone?: string;
  specialInstruction?: string;
  orderType?: string;
  exchangeDescription?: string;
  exchangePrice?: string;
  exchangeWeight?: string;
};

/**
 * Paperfly's documented event names mapped on purpose. Both `parcel.partial`
 * (partial delivery) and `parcel.exchange` (exchange completed at the door)
 * are delivery outcomes: they settle the shipment as DELIVERED, the same way
 * the tracking journey's `Partial` flag already does. Neither ever proves COD
 * was paid.
 */
export function paperflyEventMapping(event: unknown): "PICKED_UP" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "DELIVERED" | "DELIVERY_FAILED" | "RETURNED" | "LABEL_CREATED" | "UNKNOWN" {
  const text = String(event ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  switch (text) {
    case "parcel.created":
      return "LABEL_CREATED";
    case "parcel.picked":
    case "parcel.picked_up":
      return "PICKED_UP";
    case "parcel.in_transit":
      return "IN_TRANSIT";
    case "parcel.out_for_delivery":
      return "OUT_FOR_DELIVERY";
    case "parcel.delivered":
    case "parcel.partial":
    case "parcel.exchange":
      return "DELIVERED";
    case "parcel.returned":
    case "parcel.return_to_merchant":
      return "RETURNED";
    case "parcel.cancelled":
    case "parcel.canceled":
    case "parcel.delivery_failed":
      return "DELIVERY_FAILED";
    default:
      return "UNKNOWN";
  }
}

/** Candidate secret values from one Paperfly webhook request (documented header first). */
export function paperflyCredentialValues(headers: Record<string, string | undefined>): string[] {
  const bag: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(headers ?? {})) bag[name.toLowerCase()] = value;
  const values: string[] = [];
  const documented = bag["pfl-courier-signature"]?.trim();
  if (documented) values.push(documented);
  // Legacy /hedge forms stay accepted so existing setups keep working.
  const legacy = bag["x-paperfly-webhook-secret"]?.trim();
  if (legacy) values.push(legacy);
  const bearer = bag.authorization?.replace(/^Bearer\s+/i, "").trim();
  if (bearer) values.push(bearer);
  return values;
}

/**
 * Server-side checks before a Paperfly order request. A blank phone, address,
 * weight, negative COD or over-long reference is refused here, before any
 * network call. Paperfly's documented field limits for the order body are not
 * all listed, so only clear emptiness and the documented phone shape are
 * enforced; weight is in kg and must be a positive number.
 */
export function validatePaperflyOrder(input: {
  merchantOrderReference: string;
  customerPhone: string;
  customerAddress: string;
  customerName: string;
  weightKg: string;
  codPaisa: bigint;
}): string[] {
  const errors: string[] = [];
  const ref = String(input.merchantOrderReference ?? "").trim();
  if (!ref) errors.push("Order reference is empty.");
  if (ref.length > 100) errors.push("Order reference is longer than 100 characters.");
  if (!String(input.customerName ?? "").trim()) errors.push("Recipient name is empty.");
  const phone = normalizeBdPhone(String(input.customerPhone ?? ""));
  if (!/^01[3-9]\d{8}$/.test(phone)) errors.push("Recipient phone is not a valid Bangladeshi mobile number.");
  if (String(input.customerAddress ?? "").trim().length < 5) errors.push("Recipient address is too short.");
  const weight = Number(input.weightKg);
  if (!Number.isFinite(weight) || weight <= 0) errors.push("Parcel weight must be more than 0 kg.");
  if (input.codPaisa < 0n) errors.push("COD amount cannot be negative.");
  return errors;
}

/**
 * Exchange is a door-step replacement on an active parcel. A delivered,
 * returned or cancelled parcel is not eligible for an exchange booking.
 */
export function paperflyExchangeEligible(shipmentStatus: string | null | undefined): boolean {
  const status = String(shipmentStatus ?? "").toUpperCase();
  return ["", "LABEL_CREATED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(status);
}

/** Paperfly can cancel only while the parcel has not reached a final state. */
export function paperflyCancelEligible(shipmentStatus: string | null | undefined): boolean {
  const status = String(shipmentStatus ?? "").toUpperCase();
  return ["LABEL_CREATED", "PICKED_UP"].includes(status);
}

/** An error is ambiguous when the request may have reached Paperfly. */
export function paperflyAmbiguousFailure(message: string): boolean {
  const text = String(message ?? "").toLowerCase();
  return /timeout|timed out|did not answer|network|fetch failed|econn|socket|abort|unknown/.test(text);
}

/** Constant-time compare of the documented header (or legacy form) with the stored secret. */
export function verifyPaperflyWebhook(input: { headers: Record<string, string | undefined>; secret: string }): { valid: boolean; error?: string } {
  if (!input.secret) return { valid: false, error: "PAPERFLY_WEBHOOK_SECRET is not set, so this webhook is closed." };
  const candidates = paperflyCredentialValues(input.headers);
  if (!candidates.length) return { valid: false, error: "Missing Paperfly webhook signature header." };
  return matchesAnySecret(candidates, input.secret) ? { valid: true } : { valid: false, error: "Invalid Paperfly webhook secret." };
}
