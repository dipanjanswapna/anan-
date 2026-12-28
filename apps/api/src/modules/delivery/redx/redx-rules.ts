/**
 * Pure RedX central-account rules: credential fields, environment, token
 * health and provider store row parsing. No database, no network.
 *
 * RedX issues one static API access token per merchant account. There is no
 * refresh call in the RedX document, so no token rotation is invented here:
 * "token health" only says whether a token is saved and whether the last real
 * provider test passed.
 */

/** The two fields ANAN stores for a central RedX account. */
export const REDX_CREDENTIAL_FIELDS = ["REDX_API_KEY", "REDX_ENVIRONMENT"] as const;

export type RedxEnvironment = "production" | "sandbox";

/** Accept the words the seller form already accepts; anything else is refused. */
export function normalizeRedxEnvironment(value: unknown): RedxEnvironment | null {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return "production";
  if (text === "sandbox" || text === "development") return "sandbox";
  if (text === "production" || text === "live" || text === "prod") return "production";
  return null;
}

export function missingRedxFields(input: Record<string, unknown>): string[] {
  const missing: string[] = [];
  if (!String(input.REDX_API_KEY ?? "").trim()) missing.push("REDX_API_KEY");
  return missing;
}

export type RedxTokenHealth = "MISSING" | "UNTESTED" | "OK" | "FAILED";

/**
 * Derived from what ANAN actually knows: no token -> MISSING, never tested ->
 * UNTESTED, last test ok -> OK, last test failed -> FAILED. A saved token is
 * never reported as OK without a real provider test.
 */
export function redxTokenHealth(input: { hasToken: boolean; lastTestedAt?: Date | null; lastTestError?: string | null }): RedxTokenHealth {
  if (!input.hasToken) return "MISSING";
  if (!input.lastTestedAt) return "UNTESTED";
  return input.lastTestError ? "FAILED" : "OK";
}

export type RedxStoreRow = {
  storeId: string;
  name: string;
  address: string;
  areaName: string | null;
  areaId: number | null;
  phone: string | null;
};

/** Map the provider `GET /pickup/stores` rows to stored fields. Bad rows are skipped. */
export function parseRedxStoreRows(rows: unknown): RedxStoreRow[] {
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const out: RedxStoreRow[] = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = Number(row.id ?? 0);
    const name = String(row.name ?? "").trim();
    if (!Number.isFinite(id) || id <= 0 || !name) continue;
    const storeId = String(Math.trunc(id));
    if (seen.has(storeId)) continue;
    seen.add(storeId);
    // The RouteXpress client maps the provider rows to camelCase; accept the
    // raw snake_case form too so a direct provider reply also parses.
    const areaId = Number(row.areaId ?? row.area_id);
    const areaNameRaw = row.areaName ?? row.area_name;
    out.push({
      storeId,
      name: name.slice(0, 120),
      address: String(row.address ?? "").trim().slice(0, 300),
      areaName: typeof areaNameRaw === "string" && areaNameRaw.trim() ? areaNameRaw.trim().slice(0, 120) : null,
      areaId: Number.isFinite(areaId) && areaId > 0 ? Math.trunc(areaId) : null,
      phone: typeof row.phone === "string" && row.phone.trim() ? row.phone.trim().slice(0, 30) : null,
    });
  }
  return out;
}

/** Credential field names saved on the row, for the Admin view. Never values. */
export function savedRedxFields(encryptedFields: string): string[] {
  return String(encryptedFields ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => (REDX_CREDENTIAL_FIELDS as readonly string[]).includes(name));
}

/** RedX delivery types from the OpenAPI document. */
export const REDX_DELIVERY_TYPES = ["regular", "reverse", "exchange", "partial"] as const;
export type RedxDeliveryType = (typeof REDX_DELIVERY_TYPES)[number];

/** Webhook/tracking statuses documented by RedX, mapped in courier-client. */
export const REDX_STATUSES = [
  "ready-for-delivery", "delivery-in-progress", "delivered", "agent-hold",
  "agent-returning", "returned", "agent-area-change", "paid",
] as const;

export type RedxStoreFieldError = { field: string; messageEn: string; messageBn: string };

/** Inline field validation for the pickup-store create form. */
export function validateRedxStoreInput(input: { name?: string; phone?: string; address?: string; areaId?: number }): RedxStoreFieldError[] {
  const errors: RedxStoreFieldError[] = [];
  if ((input.name ?? "").trim().length < 2) {
    errors.push({ field: "name", messageEn: "Give the pickup store a name (at least 2 characters).", messageBn: "পিকআপ স্টোরের নাম দিন (কমপক্ষে ২ অক্ষর)।" });
  }
  const phone = (input.phone ?? "").replace(/[^\d+]/g, "");
  const normalized = phone.startsWith("+880") ? `0${phone.slice(4)}` : phone.startsWith("880") ? `0${phone.slice(3)}` : phone;
  if (!/^01[3-9]\d{8}$/.test(normalized)) {
    errors.push({ field: "phone", messageEn: "Enter a valid Bangladeshi mobile number, e.g. 01XXXXXXXXX.", messageBn: "সঠিক বাংলাদেশি মোবাইল নম্বর দিন, যেমন 01XXXXXXXXX।" });
  }
  if ((input.address ?? "").trim().length < 8) {
    errors.push({ field: "address", messageEn: "Write the full pickup address (house/road/area) so the rider can find it.", messageBn: "রাইডার যাতে খুঁজে পায়, পুরো পিকআপ ঠিকানা লিখুন (বাসা/রোড/এলাকা)।" });
  }
  if (!input.areaId || !Number.isFinite(input.areaId) || input.areaId <= 0) {
    errors.push({ field: "areaId", messageEn: "Search and pick the RedX area for this store.", messageBn: "খুঁজে এই স্টোরের RedX এলাকা বেছে নিন।" });
  }
  return errors;
}

export type RedxTrackEvent = { status: string | null; messageEn: string | null; messageBn: string | null; at: string | null };

/** Parse GET /parcel/track/:id rows (message_en/message_bn kept as-is). */
export function parseRedxTrack(data: unknown): RedxTrackEvent[] {
  const rows = Array.isArray(data)
    ? data
    : Array.isArray((data as { tracking?: unknown[] })?.tracking)
      ? (data as { tracking: unknown[] }).tracking
      : Array.isArray((data as { events?: unknown[] })?.events)
        ? (data as { events: unknown[] }).events
        : [];
  return rows.filter((r) => r && typeof r === "object").map((item) => {
    const row = item as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null);
    return {
      status: text(row.status),
      messageEn: text(row.message_en ?? row.messageEn ?? row.message),
      messageBn: text(row.message_bn ?? row.messageBn),
      at: text(row.time ?? row.created_at ?? row.updated_at ?? row.timestamp),
    };
  });
}
