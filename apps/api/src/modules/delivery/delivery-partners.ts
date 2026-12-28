/**
 * Delivery partner registry rules (pure).
 *
 * A partner is either a built-in courier provider (Steadfast/Pathao/RedX/
 * CarryBee/Paperfly/eCourier — booked through the existing courier client
 * with the seller's own account first, else the ANAN central account) or a
 * custom/manual partner (own rider fleet, local courier) that a seller or
 * Admin assigns by hand and marks picked/delivered/COD-collected.
 *
 * Auto-booking order: seller's own connected account / preferred partner
 * first, then enabled platform partners by Admin priority that cover the
 * destination zone; on failure the next partner is tried, then the parcel
 * waits in the retry queue with backoff. Manual partners are never
 * auto-booked through an API they do not have — they are assigned.
 */

export const PARTNER_ZONES = ["INSIDE_DHAKA", "OUTSIDE_DHAKA", "ALL_BANGLADESH"] as const;
export type PartnerZone = (typeof PARTNER_ZONES)[number];

export type PartnerInput = {
  name?: string;
  phone?: string;
  kind?: string;
  provider?: string | null;
  coverageZones?: string[];
  coverageDistricts?: string[];
  baseRateInsidePaisa?: string | number | null;
  baseRateOutsidePaisa?: string | number | null;
  priority?: number;
  enabled?: boolean;
  environment?: string;
  credentialEnvPrefix?: string | null;
  notes?: string | null;
};

export type PartnerFieldError = { field: string; messageEn: string; messageBn: string };

const BD_MOBILE = /^01[3-9]\d{8}$/;

export function normalizePartnerPhone(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+880")) return `0${digits.slice(4)}`;
  if (digits.startsWith("880")) return `0${digits.slice(3)}`;
  return digits;
}

function paisaOrNull(value: string | number | null | undefined, field: string, errors: PartnerFieldError[]): bigint | null {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim();
  if (!/^\d{1,9}$/.test(text)) {
    errors.push({ field, messageEn: "Enter the rate in paisa as a whole number (৳60 = 6000).", messageBn: "রেট পয়সায় পূর্ণ সংখ্যায় লিখুন (৳৬০ = 6000)।" });
    return null;
  }
  return BigInt(text);
}

/** Validate + normalize a partner create/update payload. Field errors are
 * returned per-field so the UI can red-mark the exact input with a small
 * fix-it note instead of a big banner. */
export function validatePartnerInput(input: PartnerInput, opts: { requireNamePhone: boolean }) {
  const errors: PartnerFieldError[] = [];
  const name = (input.name ?? "").trim().slice(0, 120);
  if (opts.requireNamePhone && name.length < 2) {
    errors.push({ field: "name", messageEn: "Give the partner a name (at least 2 characters).", messageBn: "পার্টনারের নাম দিন (কমপক্ষে ২ অক্ষর)।" });
  }
  const phone = input.phone ? normalizePartnerPhone(input.phone) : "";
  if (opts.requireNamePhone && !BD_MOBILE.test(phone)) {
    errors.push({ field: "phone", messageEn: "Enter a valid Bangladeshi mobile number, e.g. 01XXXXXXXXX.", messageBn: "সঠিক বাংলাদেশি মোবাইল নম্বর দিন, যেমন 01XXXXXXXXX।" });
  } else if (phone && !BD_MOBILE.test(phone)) {
    errors.push({ field: "phone", messageEn: "Enter a valid Bangladeshi mobile number, e.g. 01XXXXXXXXX.", messageBn: "সঠিক বাংলাদেশি মোবাইল নম্বর দিন, যেমন 01XXXXXXXXX।" });
  }
  const kind = input.kind === "CUSTOM_MANUAL" ? "CUSTOM_MANUAL" : input.kind === "BUILTIN" ? "BUILTIN" : null;
  if (input.kind !== undefined && !kind) {
    errors.push({ field: "kind", messageEn: "Choose built-in courier or custom/manual partner.", messageBn: "বিল্ট-ইন কুরিয়ার অথবা কাস্টম/ম্যানুয়াল পার্টনার বেছে নিন।" });
  }
  const zones = (input.coverageZones ?? []).filter((z): z is PartnerZone => (PARTNER_ZONES as readonly string[]).includes(z));
  if (input.coverageZones !== undefined && zones.length === 0) {
    errors.push({ field: "coverageZones", messageEn: "Pick at least one coverage zone.", messageBn: "কমপক্ষে একটি কভারেজ জোন বেছে নিন।" });
  }
  const districts = (input.coverageDistricts ?? []).map((d) => d.trim().slice(0, 60)).filter(Boolean).slice(0, 64);
  const priority = input.priority === undefined ? 100 : Math.trunc(input.priority);
  if (!Number.isFinite(priority) || priority < 1 || priority > 999) {
    errors.push({ field: "priority", messageEn: "Priority must be between 1 (tried first) and 999.", messageBn: "প্রায়োরিটি ১ (আগে চেষ্টা) থেকে ৯৯৯-এর মধ্যে হতে হবে।" });
  }
  const environment = input.environment === "sandbox" ? "sandbox" : input.environment === "production" || input.environment === undefined ? "production" : null;
  if (!environment) {
    errors.push({ field: "environment", messageEn: "Mode must be sandbox or production.", messageBn: "মোড sandbox অথবা production হতে হবে।" });
  }
  // Credential reference is an env-var NAME only — never a secret value.
  const credentialEnvPrefix = (input.credentialEnvPrefix ?? "").trim().toUpperCase().slice(0, 40) || null;
  if (credentialEnvPrefix && !/^[A-Z][A-Z0-9_]*$/.test(credentialEnvPrefix)) {
    errors.push({ field: "credentialEnvPrefix", messageEn: "Write only the environment variable name prefix, e.g. STEADFAST — never the secret itself.", messageBn: "শুধু এনভায়রনমেন্ট ভেরিয়েবলের নামের প্রিফিক্স লিখুন, যেমন STEADFAST — গোপন মান কখনো নয়।" });
  }
  const baseRateInsidePaisa = paisaOrNull(input.baseRateInsidePaisa, "baseRateInsidePaisa", errors);
  const baseRateOutsidePaisa = paisaOrNull(input.baseRateOutsidePaisa, "baseRateOutsidePaisa", errors);
  return {
    errors,
    value: {
      name, phone, kind, coverageZones: zones, coverageDistricts: districts,
      priority, environment: environment ?? "production",
      credentialEnvPrefix, baseRateInsidePaisa, baseRateOutsidePaisa,
      enabled: input.enabled, notes: (input.notes ?? "").trim().slice(0, 500) || null,
    },
  };
}

export type RankablePartner = {
  id: string;
  ownerType: string; // PLATFORM | SELLER
  sellerId: string | null;
  kind: string; // BUILTIN | CUSTOM_MANUAL
  provider: string | null;
  enabled: boolean;
  priority: number;
  coverageZones: string[];
  coverageDistricts: string[];
};

export function partnerCovers(partner: RankablePartner, zone: string | null, district: string | null): boolean {
  if (district && partner.coverageDistricts.length > 0) {
    return partner.coverageDistricts.some((d) => d.toLowerCase() === district.trim().toLowerCase());
  }
  if (partner.coverageZones.includes("ALL_BANGLADESH")) return true;
  if (!zone) return true;
  return partner.coverageZones.includes(zone);
}

/**
 * Order auto-booking candidates. Seller-owned partners first (their own
 * account/preference), then platform partners by priority; disabled and
 * out-of-zone partners are excluded; manual partners only when
 * `includeManual` (assignment, not API booking).
 */
export function rankPartners<T extends RankablePartner>(
  partners: T[],
  opts: { sellerId: string; zone: string | null; district: string | null; includeManual?: boolean; preferredProvider?: string | null },
): T[] {
  return partners
    .filter((p) => p.enabled)
    .filter((p) => p.ownerType === "PLATFORM" || p.sellerId === opts.sellerId)
    .filter((p) => opts.includeManual || p.kind === "BUILTIN")
    .filter((p) => partnerCovers(p, opts.zone, opts.district))
    .sort((a, b) => {
      const ownA = a.ownerType === "SELLER" ? 0 : 1;
      const ownB = b.ownerType === "SELLER" ? 0 : 1;
      if (ownA !== ownB) return ownA - ownB;
      const prefA = opts.preferredProvider && a.provider === opts.preferredProvider ? 0 : 1;
      const prefB = opts.preferredProvider && b.provider === opts.preferredProvider ? 0 : 1;
      if (prefA !== prefB) return prefA - prefB;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.id.localeCompare(b.id);
    });
}

/** Retry-queue backoff: 5m, 15m, 45m, 2h, 6h, then give up to manual. */
export function autoBookBackoffMs(attempt: number): number | null {
  const steps = [5, 15, 45, 120, 360];
  if (attempt < 1 || attempt > steps.length) return null;
  return steps[attempt - 1] * 60_000;
}

export const MAX_AUTO_BOOK_ATTEMPTS = 6;
