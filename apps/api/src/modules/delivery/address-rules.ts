import { normalizeBdPhone, isValidBdMobile } from "../../common/bd-phone";
import type { CourierProvider } from "./courier-providers";

/**
 * Pure address and courier-location rules used by booking.
 *
 * Two hard rules:
 * 1. No fake recipient values. A missing name, phone or address refuses the
 *    booking with a typed reason; nothing is filled with "Customer", "Dhaka",
 *    "Bangladesh" or "Unknown".
 * 2. A provider only receives IDs of its own kind. A saved mapping for the
 *    recipient's geo wins; otherwise the seller's own IDs for that same
 *    provider may be used. Another provider's ID never crosses over.
 */

export type SnapshotGeo = {
  divisionId: number | null;
  districtId: number | null;
  upazilaId: number | null;
  postcodeId: number | null;
};

export type Recipient = {
  name: string;
  phone: string;
  altPhone: string | null;
  address: string;
  addressLine: string;
  area: string | null;
  upazila: string | null;
  district: string | null;
  division: string | null;
  postalCode: string | null;
  note: string | null;
  geo: SnapshotGeo;
};

export type RecipientResult =
  | { ok: true; recipient: Recipient }
  | { ok: false; code: "RECIPIENT_NAME_MISSING" | "RECIPIENT_PHONE_INVALID" | "RECIPIENT_ADDRESS_MISSING"; message: string };

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function geoNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function buildRecipient(snapshot: unknown): RecipientResult {
  const s = (snapshot ?? {}) as Record<string, unknown>;
  const name = text(s.recipientName) || text(s.name);
  if (!name) return { ok: false, code: "RECIPIENT_NAME_MISSING", message: "The order has no recipient name, so the courier cannot book it." };
  const phone = normalizeBdPhone(text(s.phone));
  if (!isValidBdMobile(phone)) {
    return { ok: false, code: "RECIPIENT_PHONE_INVALID", message: "The order has no valid recipient mobile number, so the courier cannot book it. Correct the address phone first." };
  }
  const addressLine = text(s.addressLine);
  const area = text(s.area) || null;
  const upazila = text(s.upazila) || null;
  const district = text(s.district) || null;
  const division = text(s.division) || null;
  const postalCode = text(s.postalCode) || null;
  if (!addressLine || !district) {
    return { ok: false, code: "RECIPIENT_ADDRESS_MISSING", message: "The order address is incomplete (address line and district are required), so the courier cannot book it." };
  }
  const address = [addressLine, area, upazila, district, division, postalCode].filter((part): part is string => Boolean(part)).join(", ");
  const altRaw = normalizeBdPhone(text(s.altPhone) || text(s.alternatePhone));
  return {
    ok: true,
    recipient: {
      name,
      phone,
      altPhone: isValidBdMobile(altRaw) && altRaw !== phone ? altRaw : null,
      address,
      addressLine,
      area,
      upazila,
      district,
      division,
      postalCode,
      note: text(s.specialInstruction) || text(s.deliveryNote) || text(s.note) || null,
      geo: {
        divisionId: geoNumber(s.divisionId),
        districtId: geoNumber(s.districtId),
        upazilaId: geoNumber(s.upazilaId),
        postcodeId: geoNumber(s.postcodeId),
      },
    },
  };
}

/** Provider length limits that are checked, never silently cut. */
export function checkProviderTextLimits(provider: CourierProvider, recipient: Recipient): { ok: true } | { ok: false; message: string } {
  const limits: Partial<Record<CourierProvider, { name: number; address: number }>> = {
    STEADFAST: { name: 100, address: 250 },
    REDX: { name: 120, address: 500 },
    CARRYBEE: { name: 100, address: 250 },
    PAPERFLY: { name: 100, address: 500 },
    ECOURIER: { name: 100, address: 500 },
  };
  const limit = limits[provider];
  if (!limit) return { ok: true };
  const label = provider === "REDX" ? "REDX" : provider.charAt(0) + provider.slice(1).toLowerCase();
  if (recipient.name.length > limit.name) {
    return { ok: false, message: `The recipient name is ${recipient.name.length} characters; ${label} accepts at most ${limit.name}. Shorten it before booking.` };
  }
  if (recipient.address.length > limit.address) {
    return { ok: false, message: `The delivery address is ${recipient.address.length} characters; ${label} accepts at most ${limit.address}. Move the extra detail to the order note or shorten the address before booking.` };
  }
  return { ok: true };
}

export type SellerOwnIdentifiers = {
  pathaoCityId?: number;
  pathaoZoneId?: number;
  pathaoAreaId?: number;
  pathaoStoreId?: string;
  redxStoreId?: string;
  redxPickupAreaId?: number;
  redxDeliveryAreaId?: number;
  carrybeeStoreId?: string;
  carrybeeCityId?: number;
  carrybeeZoneId?: number;
  carrybeeAreaId?: number;
};

export type LocationMappingRow = {
  provider: string;
  level: string;
  ananGeoId: number;
  providerCityId: number | null;
  providerZoneId: number | null;
  providerAreaId: number | null;
  providerStoreId: string;
  providerAreaName: string | null;
  status: string;
};

export type ProviderLocation = {
  source: "MAPPING" | "SELLER" | "NONE";
  cityId?: number;
  zoneId?: number;
  areaId?: number;
  storeId?: string;
  areaName?: string;
};

/**
 * Pick the mapping for the recipient's most specific geo: upazila (THANA),
 * then postcode, then district. Only VERIFIED rows are used. Without a
 * mapping the seller's own IDs for the same provider are returned; nothing
 * is borrowed from another provider.
 */
export function resolveCourierLocation(
  provider: CourierProvider,
  geo: { districtId: number | null; upazilaId: number | null; postcodeId: number | null },
  mappings: LocationMappingRow[],
  own: SellerOwnIdentifiers,
): ProviderLocation {
  const usable = mappings.filter((row) => row.provider === provider && row.status === "VERIFIED");
  const find = (level: string, id: number | null) => (id == null ? undefined : usable.find((row) => row.level === level && row.ananGeoId === id));
  const mapping = find("THANA", geo.upazilaId) ?? find("POSTCODE", geo.postcodeId) ?? find("DISTRICT", geo.districtId);
  if (mapping) {
    return {
      source: "MAPPING",
      cityId: mapping.providerCityId ?? undefined,
      zoneId: mapping.providerZoneId ?? undefined,
      areaId: mapping.providerAreaId ?? undefined,
      storeId: mapping.providerStoreId || undefined,
      areaName: mapping.providerAreaName ?? undefined,
    };
  }
  switch (provider) {
    case "PATHAO":
      return { source: "SELLER", cityId: own.pathaoCityId, zoneId: own.pathaoZoneId, areaId: own.pathaoAreaId, storeId: own.pathaoStoreId };
    case "REDX":
      return { source: "SELLER", areaId: own.redxDeliveryAreaId, storeId: own.redxStoreId };
    case "CARRYBEE":
      return { source: "SELLER", cityId: own.carrybeeCityId, zoneId: own.carrybeeZoneId, areaId: own.carrybeeAreaId, storeId: own.carrybeeStoreId };
    default:
      return { source: "NONE" };
  }
}

/** Missing location IDs are refused before any provider call, with a clear next step. */
export function missingLocationMessage(provider: CourierProvider, location: ProviderLocation): string | null {
  const hint = "Ask Admin to add a verified location mapping for this destination in Admin → Delivery → Location mapping.";
  if (provider === "PATHAO" && (!location.cityId || !location.zoneId)) {
    return `No Pathao city/zone mapping exists for this destination. ${hint}`;
  }
  if (provider === "REDX" && !location.areaId) {
    return `No REDX delivery area mapping exists for this destination. ${hint}`;
  }
  if (provider === "CARRYBEE" && (!location.cityId || !location.zoneId || !location.areaId)) {
    return `No CarryBee city/zone/area mapping exists for this destination. ${hint}`;
  }
  return null;
}

/**
 * Default pickup choice: the `SellerCourierPreferences.defaultPickupAddressId`
 * wins when it points at an active pickup of the same seller; otherwise the
 * seller's default flag, then the oldest active pickup. Returns null when the
 * seller has no active pickup.
 */
export function pickPickupAddress<T extends { id: string; isDefault: boolean; isActive?: boolean; createdAt?: Date | string | null }>(
  preferredId: string | null | undefined,
  rows: T[],
): T | null {
  const active = rows.filter((row) => row.isActive !== false);
  if (!active.length) return null;
  if (preferredId) {
    const preferred = active.find((row) => row.id === preferredId);
    if (preferred) return preferred;
  }
  const flagged = active.filter((row) => row.isDefault);
  const pool = flagged.length ? flagged : active;
  return [...pool].sort((a, b) => {
    const at = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bt = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return at - bt;
  })[0] ?? null;
}

/** A stable, immutable pickup snapshot for the shipment history. */
export function pickupSnapshotOf(row: {
  id: string;
  label: string;
  contactName: string | null;
  phone: string | null;
  addressLine: string;
  area: string | null;
  upazila: string | null;
  district: string | null;
  division: string | null;
  postalCode: string | null;
}) {
  return {
    version: 1,
    id: row.id,
    label: row.label,
    contactName: row.contactName,
    phone: row.phone,
    addressLine: row.addressLine,
    area: row.area,
    upazila: row.upazila,
    district: row.district,
    division: row.division,
    postalCode: row.postalCode,
    capturedAt: new Date().toISOString(),
  };
}
