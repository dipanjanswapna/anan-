/**
 * Pure Steadfast (Packzy) rules: credentials, field limits, documented order
 * payload, auth headers and health words. No database, no network, no logging.
 *
 * Reference: the Steadfast API guide supplied by the owner. Only documented
 * fields are built. The guide does not document a sandbox host, a rate-limit
 * header or a remittance API, so none is invented here.
 */

export const STEADFAST_BASE_URL = "https://portal.packzy.com/api/v1";
export const STEADFAST_CREDENTIAL_FIELDS = ["STEADFAST_API_KEY", "STEADFAST_API_SECRET"] as const;

/** Documented limits. Over-long values are refused before the call, not cut. */
export const STEADFAST_LIMITS = {
  invoice: 100,
  recipient_name: 100,
  recipient_phone: 40,
  recipient_address: 490,
  note: 480,
} as const;

/** Characters the guide says Steadfast strips to a space. */
export const STEADFAST_STRIPPED_CHARS = ["{", "}", ";", "<", ">", "$"] as const;

export function steadfastBaseUrl(): string {
  const fromEnv = String(process.env.STEADFAST_BASE_URL ?? "").trim();
  return (fromEnv || STEADFAST_BASE_URL).replace(/\/$/, "");
}

export function missingSteadfastFields(input: Record<string, unknown>): string[] {
  return STEADFAST_CREDENTIAL_FIELDS.filter((name) => !String(input[name] ?? "").trim());
}

export function savedSteadfastFields(encryptedFields: string): string[] {
  return String(encryptedFields ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => (STEADFAST_CREDENTIAL_FIELDS as readonly string[]).includes(name));
}

export type SteadfastTokenHealth = "MISSING" | "UNTESTED" | "OK" | "FAILED";

/** Same rule as the other couriers: never OK without a real provider test. */
export function steadfastHealth(input: { hasCredentials: boolean; lastTestedAt?: Date | null; lastTestError?: string | null }): SteadfastTokenHealth {
  if (!input.hasCredentials) return "MISSING";
  if (!input.lastTestedAt) return "UNTESTED";
  return input.lastTestError ? "FAILED" : "OK";
}

/** Headers for every Steadfast call. Never returned to a browser or logged. */
export function steadfastAuthHeaders(credentials: Record<string, string>): Record<string, string> {
  const apiKey = String(credentials.STEADFAST_API_KEY ?? "").trim();
  const secretKey = String(credentials.STEADFAST_API_SECRET ?? "").trim();
  if (!apiKey || !secretKey) throw new Error("Steadfast needs both the API key and the secret key.");
  return { "Api-Key": apiKey, "Secret-Key": secretKey, accept: "application/json" };
}

export type SteadfastOrderInput = {
  invoice: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  codAmountPaisa: bigint;
  note?: string | null;
};

/** Checks before any network call. Returns human-readable problems. */
export function validateSteadfastOrder(input: SteadfastOrderInput): string[] {
  const errors: string[] = [];
  const check = (label: string, value: string, limit: number) => {
    const text = String(value ?? "").trim();
    if (!text) errors.push(`${label} is empty.`);
    else if (text.length > limit) errors.push(`${label} is longer than ${limit} characters.`);
  };
  check("Invoice", input.invoice, STEADFAST_LIMITS.invoice);
  check("Recipient name", input.recipientName, STEADFAST_LIMITS.recipient_name);
  check("Recipient phone", input.recipientPhone, STEADFAST_LIMITS.recipient_phone);
  check("Recipient address", input.recipientAddress, STEADFAST_LIMITS.recipient_address);
  if (input.note != null && String(input.note).length > STEADFAST_LIMITS.note) {
    errors.push(`Note is longer than ${STEADFAST_LIMITS.note} characters.`);
  }
  if (input.codAmountPaisa < 0n) errors.push("COD amount cannot be negative.");
  return errors;
}

/** True when a value contains a character Steadfast would replace. */
export function steadfastHasStrippedChars(value: string): boolean {
  return STEADFAST_STRIPPED_CHARS.some((char) => String(value ?? "").includes(char));
}

/**
 * Build the documented single-order body. Only fields the guide shows are
 * sent: invoice, recipient_name, recipient_phone, recipient_address,
 * cod_amount and optional note. COD is in taka as a whole number of paisa / 100.
 * A blank or over-long value throws before the request.
 */
export function buildSteadfastOrderPayload(input: SteadfastOrderInput): Record<string, unknown> {
  const errors = validateSteadfastOrder(input);
  if (errors.length) throw new Error(`Steadfast booking needs: ${errors.join(" ")}`);
  const cod = Number(input.codAmountPaisa) / 100;
  return {
    invoice: input.invoice.trim(),
    recipient_name: input.recipientName.trim(),
    recipient_phone: input.recipientPhone.trim(),
    recipient_address: input.recipientAddress.trim(),
    cod_amount: cod,
    ...(input.note && input.note.trim() ? { note: input.note.trim() } : {}),
  };
}

/**
 * Map a Steadfast delivery status word to ANAN's shipment status. Approval
 * pending words are the rider's claim only and stay IN_TRANSIT, never delivered.
 */
export function steadfastStatusMapping(status: unknown): "PICKED_UP" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "DELIVERED" | "DELIVERY_FAILED" | "RETURNED" | "LABEL_CREATED" | "UNKNOWN" {
  const text = String(status ?? "").trim().toLowerCase();
  if (!text) return "UNKNOWN";
  if (text.endsWith("_approval_pending")) return "IN_TRANSIT";
  switch (text) {
    case "pending":
    case "in_review":
    case "hold":
      return "LABEL_CREATED";
    case "delivered":
    case "partial_delivered":
      return "DELIVERED";
    case "cancelled":
      return "DELIVERY_FAILED";
    case "exceptional":
    case "unknown":
      return "UNKNOWN";
    default:
      if (text.includes("return_received")) return "RETURNED";
      if (text.includes("return")) return "RETURNED";
      return "UNKNOWN";
  }
}

export type SteadfastBookingReply = {
  consignmentId: string;
  trackingCode: string;
  status: string | null;
};

/**
 * Read the documented create_order reply. The guide shows the parcel under
 * `consignment`; a flat reply is also accepted. A reply with no consignment id
 * or tracking code is refused instead of stored as a fake booking.
 */
export function parseSteadfastBooking(data: unknown): SteadfastBookingReply {
  const root = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const nested = (root.consignment && typeof root.consignment === "object" ? root.consignment : null) as Record<string, unknown> | null;
  const row = nested ?? root;
  const consignmentId = String(row.consignment_id ?? "").trim();
  const trackingCode = String(row.tracking_code ?? "").trim();
  if (!consignmentId && !trackingCode) {
    throw new Error("Steadfast accepted the request but returned no consignment id or tracking code.");
  }
  return {
    consignmentId: consignmentId || trackingCode,
    trackingCode: trackingCode || consignmentId,
    status: typeof row.status === "string" && row.status.trim() ? row.status.trim() : null,
  };
}
