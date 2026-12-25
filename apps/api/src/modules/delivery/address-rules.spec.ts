import { normalizeBdPhone, isValidBdMobile } from "../../common/bd-phone";
import {
  buildRecipient,
  checkProviderTextLimits,
  missingLocationMessage,
  pickPickupAddress,
  resolveCourierLocation,
  type LocationMappingRow,
} from "./address-rules";

const snapshot = {
  recipientName: "Rahim Uddin",
  phone: "01700000000",
  addressLine: "House 12, Road 4",
  area: "Banani",
  upazila: "Gulshan",
  district: "Dhaka",
  division: "Dhaka",
  postalCode: "1213",
  divisionId: 3,
  districtId: 47,
  upazilaId: 301,
  postcodeId: 15,
};

describe("shared BD phone normalizer", () => {
  it("handles local, +880, 880 and 00880 forms", () => {
    expect(normalizeBdPhone("01700000000")).toBe("01700000000");
    expect(normalizeBdPhone("+880 1700-000000")).toBe("01700000000");
    expect(normalizeBdPhone("8801700000000")).toBe("01700000000");
    expect(normalizeBdPhone("008801700000000")).toBe("01700000000");
    expect(isValidBdMobile("008801700000000")).toBe(true);
    expect(isValidBdMobile("12345")).toBe(false);
  });
});

describe("recipient normalizer has no fake fallback", () => {
  it("builds the address from real parts and keeps geo IDs and optional fields", () => {
    const result = buildRecipient({ ...snapshot, altPhone: "+8801810000000", deliveryNote: "Call before delivery" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.recipient).toMatchObject({
      name: "Rahim Uddin",
      phone: "01700000000",
      altPhone: "01810000000",
      note: "Call before delivery",
      address: "House 12, Road 4, Banani, Gulshan, Dhaka, Dhaka, 1213",
      geo: { divisionId: 3, districtId: 47, upazilaId: 301, postcodeId: 15 },
    });
  });

  it("refuses missing name, bad phone and incomplete address instead of inventing values", () => {
    const noName = buildRecipient({ ...snapshot, recipientName: "" });
    expect(noName).toMatchObject({ ok: false, code: "RECIPIENT_NAME_MISSING" });
    const badPhone = buildRecipient({ ...snapshot, phone: "12345" });
    expect(badPhone).toMatchObject({ ok: false, code: "RECIPIENT_PHONE_INVALID" });
    const noDistrict = buildRecipient({ ...snapshot, district: "" });
    expect(noDistrict).toMatchObject({ ok: false, code: "RECIPIENT_ADDRESS_MISSING" });
    const noAddress = buildRecipient({});
    expect(noAddress.ok).toBe(false);
    const empty = JSON.stringify(noAddress);
    expect(empty).not.toContain("Bangladesh");
    expect(empty).not.toContain("Unknown");
  });

  it("checks provider text limits instead of silently cutting", () => {
    const long = { ...snapshot, addressLine: "A".repeat(300) };
    const built = buildRecipient(long);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const result = checkProviderTextLimits("STEADFAST", built.recipient);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("250");
    expect(checkProviderTextLimits("REDX", built.recipient).ok).toBe(true);
  });
});

describe("courier location mapping never crosses providers", () => {
  const own = {
    pathaoCityId: 1, pathaoZoneId: 2, pathaoAreaId: 3,
    redxDeliveryAreaId: 99, redxStoreId: "r-store",
    carrybeeCityId: 11, carrybeeZoneId: 12, carrybeeAreaId: 13,
  };
  const mappings: LocationMappingRow[] = [
    { provider: "REDX", level: "THANA", ananGeoId: 301, providerCityId: null, providerZoneId: null, providerAreaId: 501, providerStoreId: "rx-1", providerAreaName: "Gulshan", status: "VERIFIED" },
    { provider: "REDX", level: "DISTRICT", ananGeoId: 47, providerCityId: null, providerZoneId: null, providerAreaId: 500, providerStoreId: "rx-1", providerAreaName: "Dhaka", status: "VERIFIED" },
    { provider: "CARRYBEE", level: "DISTRICT", ananGeoId: 47, providerCityId: null, providerZoneId: null, providerAreaId: 700, providerStoreId: "", providerAreaName: null, status: "DISABLED" },
  ];

  it("uses the most specific VERIFIED mapping for the recipient geo", () => {
    const redx = resolveCourierLocation("REDX", { districtId: 47, upazilaId: 301, postcodeId: 15 }, mappings, own);
    expect(redx).toMatchObject({ source: "MAPPING", areaId: 501, storeId: "rx-1" });
    const districtOnly = resolveCourierLocation("REDX", { districtId: 47, upazilaId: null, postcodeId: null }, mappings, own);
    expect(districtOnly.areaId).toBe(500);
  });

  it("ignores DISABLED mappings and never sends another provider's IDs", () => {
    const carrybee = resolveCourierLocation("CARRYBEE", { districtId: 47, upazilaId: 301, postcodeId: 15 }, mappings, own);
    expect(carrybee).toMatchObject({ source: "SELLER", cityId: 11, zoneId: 12, areaId: 13 });
    // REDX's 99 never reaches Pathao: with no Pathao IDs, Pathao location has no area.
    const pathao = resolveCourierLocation("PATHAO", { districtId: 999, upazilaId: null, postcodeId: null }, mappings, { redxDeliveryAreaId: 99 });
    expect(pathao.areaId).toBeUndefined();
    expect(pathao.cityId).toBeUndefined();
  });

  it("stops a booking when the required provider IDs are missing", () => {
    const pathao = resolveCourierLocation("PATHAO", { districtId: 1, upazilaId: null, postcodeId: null }, [], {});
    expect(missingLocationMessage("PATHAO", pathao)).toContain("Location mapping");
    const redx = resolveCourierLocation("REDX", { districtId: 1, upazilaId: null, postcodeId: null }, [], {});
    expect(missingLocationMessage("REDX", redx)).toContain("REDX");
  });
});

describe("default pickup choice", () => {
  const rows = [
    { id: "old", isDefault: true, isActive: true, createdAt: "2026-01-01T00:00:00Z" },
    { id: "pref", isDefault: false, isActive: true, createdAt: "2026-02-01T00:00:00Z" },
    { id: "archived", isDefault: false, isActive: false, createdAt: "2025-01-01T00:00:00Z" },
  ];

  it("uses the seller's preferred default pickup first", () => {
    expect(pickPickupAddress("pref", rows)?.id).toBe("pref");
  });

  it("falls back to the default flag, then the oldest active pickup", () => {
    expect(pickPickupAddress("archived", rows)?.id).toBe("old");
    expect(pickPickupAddress(null, [{ id: "a", isDefault: false, isActive: true, createdAt: "2026-03-01T00:00:00Z" }, { id: "b", isDefault: false, isActive: true, createdAt: "2026-02-01T00:00:00Z" }])?.id).toBe("b");
  });

  it("returns null when no active pickup exists", () => {
    expect(pickPickupAddress("archived", [{ id: "archived", isDefault: true, isActive: false }])).toBeNull();
  });
});
