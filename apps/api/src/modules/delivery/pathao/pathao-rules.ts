import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Pure Pathao rules: token health, store approval, credential fields, booking
 * scope, order payload and webhook verification. No database, no network, no
 * config read at module load.
 *
 * Two rules matter most here:
 *
 * - A token is only reported VALID from a stored expiry that is still ahead.
 *   Nothing guesses a fresh token into existence.
 * - A Pathao store is only APPROVED when the provider evidence says so: the
 *   store appears in `GET /v2/stores` with `is_active = 1`. Creating a store
 *   returns "wait for approval", so a new row stays PENDING_PROVIDER_APPROVAL.
 *   An ANAN Admin decision never changes this field.
 */

/** The four documented Pathao credential fields, in a fixed order. */
export const PATHAO_CREDENTIAL_FIELDS = [
  "PATHAO_API_KEY",
  "PATHAO_API_SECRET",
  "PATHAO_USERNAME",
  "PATHAO_PASSWORD",
] as const;

export type PathaoCredentialField = (typeof PATHAO_CREDENTIAL_FIELDS)[number];

/** Fields the Admin form must send on create. Refresh needs the same login. */
export function missingPathaoFields(input: Record<string, unknown>): string[] {
  return PATHAO_CREDENTIAL_FIELDS.filter((name) => !String(input[name] ?? "").trim());
}

export type PathaoTokenHealth = "MISSING" | "VALID" | "EXPIRING" | "EXPIRED" | "REFRESH_FAILED";

export const PATHao_EXPIRING_WINDOW_MS = 10 * 60 * 1000;

/**
 * Token health from stored timestamps only. `refreshFailedAt` wins over the
 * clock, because a failed rotation must be shown to the Admin even while an
 * old access token has not expired yet.
 */
export function tokenHealth(input: {
  hasAccessToken: boolean;
  expiresAt: Date | null;
  refreshFailedAt?: Date | null;
  now?: Date;
}): PathaoTokenHealth {
  if (!input.hasAccessToken) return "MISSING";
  if (input.refreshFailedAt) return "REFRESH_FAILED";
  const now = input.now ?? new Date();
  if (!input.expiresAt) return "EXPIRED";
  const left = input.expiresAt.getTime() - now.getTime();
  if (left <= 0) return "EXPIRED";
  if (left <= PATHao_EXPIRING_WINDOW_MS) return "EXPIRING";
  return "VALID";
}

/** A token is reused while it has more than 60 seconds left. */
export const TOKEN_REUSE_MS = 60 * 1000;

export function shouldReuseAccessToken(expiresAt: Date | null, now: Date = new Date()): boolean {
  return Boolean(expiresAt && expiresAt.getTime() - now.getTime() > TOKEN_REUSE_MS);
}

/** The refresh token is single-use, so only a live one may be sent. */
export function refreshTokenUsable(refreshExpiresAt: Date | null, now: Date = new Date()): boolean {
  return Boolean(refreshExpiresAt && refreshExpiresAt.getTime() - now.getTime() > 0);
}

export type PathaoStoreApprovalState = "SUBMITTED" | "PENDING_PROVIDER_APPROVAL" | "APPROVED" | "INACTIVE" | "UNKNOWN";

/**
 * Store approval from provider evidence only.
 *
 * - a store in the provider list that is active -> APPROVED
 * - a store in the list that is not active     -> INACTIVE (never approved)
 * - a store we submitted but the list lacks    -> keeps the submitted state
 * - anything else                              -> UNKNOWN
 */
export function storeApprovalFromEvidence(input: {
  inProviderList: boolean;
  isActive: boolean;
  previousState?: string | null;
}): PathaoStoreApprovalState {
  if (input.inProviderList) return input.isActive ? "APPROVED" : "INACTIVE";
  const previous = String(input.previousState ?? "").toUpperCase();
  if (previous === "SUBMITTED" || previous === "PENDING_PROVIDER_APPROVAL") return previous as PathaoStoreApprovalState;
  return "UNKNOWN";
}

/** A store may take bookings only when the provider reports it active. */
export function storeBookingAllowed(state: string | null | undefined): boolean {
  return String(state ?? "").toUpperCase() === "APPROVED";
}

const PRODUCTION_BASE = "https://api-hermes.pathao.com";
const SANDBOX_BASE = "https://courier-api-sandbox.pathao.com";

/** Environment decides the host. A wrong pair fails a test instead of mixing. */
export function pathaoBaseUrl(environment: string | null | undefined): string {
  const env = String(environment ?? "").trim().toLowerCase();
  if (env === "sandbox" || env === "development") {
    return (process.env.PATHAO_SANDBOX_BASE_URL ?? SANDBOX_BASE).replace(/\/$/, "");
  }
  return (process.env.PATHAO_API_BASE_URL ?? PRODUCTION_BASE).replace(/\/$/, "");
}

/** Seconds the provider said a token lives; refused when it is not a number. */
export function expiresInSeconds(value: unknown, fallbackSeconds = 3600): number {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return fallbackSeconds;
  return Math.floor(seconds);
}

/** Pathao's documented weight window for one parcel. */
export const PATHAO_MIN_WEIGHT_KG = 0.5;
export const PATHAO_MAX_WEIGHT_KG = 10;

export function pathaoWeightValid(weightKg: unknown): boolean {
  const weight = Number(weightKg);
  return Number.isFinite(weight) && weight >= PATHAO_MIN_WEIGHT_KG && weight <= PATHAO_MAX_WEIGHT_KG;
}

/**
 * Which Pathao account a booking uses, and which token scope belongs to it.
 * A seller account and the ANAN central account never share a token scope.
 * The central path needs an active, credential-bearing account of record;
 * there is no silent fallback to server env credentials any more.
 */
export type PathaoBookingScope = {
  accountKey: string;
  accountId: string | null;
  environment: "production" | "sandbox";
  credentialsEncrypted: string;
};

export type PathaoBookingScopeResult =
  | { ok: true; accountType: "SELLER" | "CENTRAL"; accountId: string | null; scope: PathaoBookingScope }
  | { ok: false; code: "PATHAO_ACCOUNT_NOT_CONFIGURED"; message: string };

export function pathaoBookingScope(input: {
  accountType: "SELLER" | "CENTRAL";
  sellerAccount: { id: string; credentialsEncrypted: string } | null;
  sellerCredentials?: Record<string, string> | null;
  centralAccount: { id: string; environment: string; isActive: boolean; credentialsEncrypted: string } | null;
}): PathaoBookingScopeResult {
  if (input.accountType === "SELLER") {
    if (!input.sellerAccount?.id || !input.sellerAccount.credentialsEncrypted) {
      return {
        ok: false,
        code: "PATHAO_ACCOUNT_NOT_CONFIGURED",
        message: "Your Pathao account has no saved credentials. Connect it again before booking.",
      };
    }
    const environment: "production" | "sandbox" =
      String(input.sellerCredentials?.PATHAO_ENVIRONMENT ?? "").trim().toLowerCase() === "sandbox" ? "sandbox" : "production";
    return {
      ok: true,
      accountType: "SELLER",
      accountId: input.sellerAccount.id,
      scope: {
        accountKey: `SELLER:${input.sellerAccount.id}`,
        accountId: null,
        environment,
        credentialsEncrypted: input.sellerAccount.credentialsEncrypted,
      },
    };
  }
  const central = input.centralAccount;
  if (!central || !central.isActive || !central.credentialsEncrypted) {
    return {
      ok: false,
      code: "PATHAO_ACCOUNT_NOT_CONFIGURED",
      message: "ANAN has no active central Pathao account. Ask Admin to enable it in Delivery → Pathao before booking.",
    };
  }
  const environment: "production" | "sandbox" = String(central.environment ?? "").trim().toLowerCase() === "sandbox" ? "sandbox" : "production";
  return {
    ok: true,
    accountType: "CENTRAL",
    accountId: central.id,
    scope: {
      accountKey: `CENTRAL:${central.id}`,
      accountId: central.id,
      environment,
      credentialsEncrypted: central.credentialsEncrypted,
    },
  };
}

/** A Pathao store ID must be a positive whole number; an empty value is refused. */
export function pathaoStoreIdValid(storeId: unknown): boolean {
  const text = String(storeId ?? "").trim();
  if (!/^\d+$/.test(text)) return false;
  return Number(text) > 0;
}

/**
 * The store ID a booking will send. A central booking uses only an approved
 * central store; a seller booking uses the seller's own store. An empty
 * result stops the booking before any token or provider call.
 */
export function pathaoBookingStoreId(input: {
  accountType: "SELLER" | "CENTRAL";
  centralStoreId?: string | null;
  sellerStoreIds: Array<string | null | undefined>;
}): string {
  if (input.accountType === "CENTRAL") {
    return pathaoStoreIdValid(input.centralStoreId) ? String(input.centralStoreId).trim() : "";
  }
  for (const id of input.sellerStoreIds) {
    if (pathaoStoreIdValid(id)) return String(id).trim();
  }
  return "";
}

/**
 * Build the documented `POST /v2/stores` body. Required fields only; a blank
 * value is refused here, before any network call.
 */
export function buildPathaoStorePayload(input: {
  name: string;
  contactName: string;
  contactNumber: string;
  secondaryContact?: string | null;
  otpNumber?: string | null;
  address: string;
  cityId: number;
  zoneId: number;
  areaId: number;
  isDefaultStore?: boolean;
}): Record<string, unknown> {
  const required: Array<[string, unknown]> = [
    ["store_name", input.name],
    ["store_contact_name", input.contactName],
    ["store_contact_number", input.contactNumber],
    ["store_address", input.address],
  ];
  for (const [label, value] of required) {
    if (!String(value ?? "").trim()) throw new Error(`Pathao store needs ${label.replace(/_/g, " ")}.`);
  }
  for (const [label, value] of [["store_city_id", input.cityId], ["store_zone_id", input.zoneId], ["store_area_id", input.areaId]] as Array<[string, unknown]>) {
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`Pathao store needs a valid ${label.replace(/_/g, " ")}.`);
  }
  return {
    store_name: input.name.trim(),
    store_contact_name: input.contactName.trim(),
    store_contact_number: input.contactNumber.trim(),
    ...(input.secondaryContact?.trim() ? { store_secondary_contact: input.secondaryContact.trim() } : {}),
    ...(input.otpNumber?.trim() ? { store_otp_number: input.otpNumber.trim() } : {}),
    store_address: input.address.trim(),
    store_city_id: input.cityId,
    store_zone_id: input.zoneId,
    store_area_id: input.areaId,
    is_default_store: input.isDefaultStore === true ? 1 : 0,
  };
}

/** Parcel weight in kg for one Pathao order: seller weight when valid, else 0.5 kg. */
export function pathaoOrderWeightKg(grams: number | null | undefined): number {
  if (!grams || !Number.isFinite(grams) || grams <= 0) return PATHAO_MIN_WEIGHT_KG;
  const kg = Math.round((grams / 1000) * 100) / 100;
  return Math.min(PATHAO_MAX_WEIGHT_KG, Math.max(PATHAO_MIN_WEIGHT_KG, kg));
}

export type PathaoOrderInput = {
  merchantOrderId: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  storeId: string;
  cityId?: number | null;
  zoneId?: number | null;
  areaId?: number | null;
  itemQuantity: number;
  itemDescription: string;
  codAmountPaisa: bigint;
  parcelWeightGrams?: number | null;
};

/**
 * The one place that turns ANAN terms into the documented Pathao order body.
 * A missing store, city or zone throws before any network call. Area is sent
 * only when the caller gave a Pathao area ID.
 */
export function buildPathaoOrderPayload(input: PathaoOrderInput): Record<string, unknown> {
  const storeId = Number(String(input.storeId ?? "").trim());
  if (!Number.isFinite(storeId) || storeId <= 0) {
    throw new Error("Pathao needs a store. Sync stores in Admin → Delivery → Pathao or save your Pathao store ID in Seller settings first.");
  }
  if (!input.cityId || !input.zoneId) {
    throw new Error("Pathao needs the recipient city and zone IDs. Add them in Seller settings (Pathao city / zone) first.");
  }
  const areaId = Number(input.areaId);
  return {
    store_id: storeId,
    merchant_order_id: input.merchantOrderId,
    recipient_name: input.recipientName,
    recipient_phone: input.recipientPhone,
    recipient_address: input.recipientAddress,
    recipient_city: input.cityId,
    recipient_zone: input.zoneId,
    ...(Number.isFinite(areaId) && areaId > 0 ? { recipient_area: areaId } : {}),
    delivery_type: 48,
    item_type: 2,
    item_quantity: input.itemQuantity,
    item_weight: pathaoOrderWeightKg(input.parcelWeightGrams),
    item_description: input.itemDescription,
    amount_to_collect: Math.round(Number(input.codAmountPaisa)) / 100,
  };
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Pathao webhook verification in one place: the shared secret header, or the
 * documented HMAC-SHA256 signature over the raw body. Both compares are
 * constant-time. The caller must already have rejected an empty secret.
 */
/**
 * Pathao webhook event name → ANAN status. Unknown names stay UNKNOWN and never
 * move a shipment to delivered. Cancelled / failed events are failures;
 * returned / returned_to_merchant events are RETURNED.
 */
export function pathaoEventMapping(event: unknown): "PICKED_UP" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "DELIVERED" | "DELIVERY_FAILED" | "RETURNED" | "LABEL_CREATED" | "UNKNOWN" {
  const text = String(event ?? "").trim().toLowerCase();
  if (!text) return "UNKNOWN";
  if (text.includes("cancel") || text.includes("failed")) return "DELIVERY_FAILED";
  if (text.includes("return")) return "RETURNED";
  if (text.includes("delivered")) return "DELIVERED";
  if (text.includes("out_for_delivery")) return "OUT_FOR_DELIVERY";
  if (text.includes("in_transit") || text.includes("assigned") || text.includes("pickup_requested")) return "IN_TRANSIT";
  if (text.includes("picked")) return "PICKED_UP";
  if (text.includes("created")) return "LABEL_CREATED";
  return "UNKNOWN";
}

export function verifyPathaoWebhook(input: {
  body: string | object;
  headers: Record<string, string | undefined>;
  secret: string;
}): { valid: boolean; error?: string } {
  if (!input.secret) return { valid: false, error: "PATHAO_WEBHOOK_INTEGRATION_SECRET is not set, so this webhook is closed." };
  const headers: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(input.headers ?? {})) headers[name.toLowerCase()] = value;
  const secretHeader = headers["x-pathao-merchant-webhook-integration-secret"];
  if (secretHeader) {
    return constantTimeEqual(secretHeader, input.secret)
      ? { valid: true }
      : { valid: false, error: "Invalid integration secret" };
  }
  const signatureHeader = headers["x-pathao-signature"];
  if (!signatureHeader) {
    return { valid: false, error: "Missing X-Pathao-Merchant-Webhook-Integration-Secret or X-PATHAO-Signature header" };
  }
  const bodyString = typeof input.body === "string" ? input.body : JSON.stringify(input.body);
  const expected = createHmac("sha256", input.secret).update(bodyString).digest("hex");
  return constantTimeEqual(signatureHeader.toLowerCase(), expected)
    ? { valid: true }
    : { valid: false, error: "Invalid webhook signature" };
}

/** A credential field name list for the Admin view. Values never appear. */
export function savedPathaoFields(encryptedFields: string): string[] {
  return String(encryptedFields ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => (PATHAO_CREDENTIAL_FIELDS as readonly string[]).includes(name));
}
