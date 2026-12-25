import {
  ADMIN_REVIEW_DECISIONS,
  normalizePickupDays,
  normalizePickupTime,
  normalizePickupType,
  pickupUsableForBooking,
  reviewNeedsReason,
  verificationAfterSellerEdit,
} from "./pickup-policy";

describe("pickup address policy", () => {
  it("accepts only known pickup types", () => {
    expect(normalizePickupType("main_warehouse")).toBe("MAIN_WAREHOUSE");
    expect(normalizePickupType("spaceship")).toBe("SHOP");
    expect(normalizePickupType(undefined)).toBe("SHOP");
  });

  it("blocks booking only for rejected, flagged or suspended pickups", () => {
    expect(pickupUsableForBooking("UNVERIFIED")).toBe(true);
    expect(pickupUsableForBooking("PENDING")).toBe(true);
    expect(pickupUsableForBooking("VERIFIED")).toBe(true);
    expect(pickupUsableForBooking("REJECTED")).toBe(false);
    expect(pickupUsableForBooking("FLAGGED")).toBe(false);
    expect(pickupUsableForBooking("SUSPENDED")).toBe(false);
  });

  it("a seller edit never verifies or unblocks a pickup", () => {
    expect(verificationAfterSellerEdit("UNVERIFIED", false)).toBe("PENDING");
    expect(verificationAfterSellerEdit("VERIFIED", false)).toBe("VERIFIED");
    expect(verificationAfterSellerEdit("VERIFIED", true)).toBe("PENDING");
    expect(verificationAfterSellerEdit("REJECTED", true)).toBe("REJECTED");
    expect(verificationAfterSellerEdit("FLAGGED", false)).toBe("FLAGGED");
    expect(verificationAfterSellerEdit("SUSPENDED", true)).toBe("SUSPENDED");
  });

  it("admin decisions map to states and need a reason except VERIFY", () => {
    expect(ADMIN_REVIEW_DECISIONS).toEqual({ VERIFY: "VERIFIED", REJECT: "REJECTED", FLAG: "FLAGGED", SUSPEND: "SUSPENDED" });
    expect(reviewNeedsReason("VERIFY")).toBe(false);
    expect(reviewNeedsReason("REJECT")).toBe(true);
    expect(reviewNeedsReason("FLAG")).toBe(true);
    expect(reviewNeedsReason("SUSPEND")).toBe(true);
  });

  it("normalizes pickup days and HH:MM times; bad times are refused", () => {
    expect(normalizePickupDays(["sun", "MON", "sun", "xyz"])).toEqual(["SUN", "MON"]);
    expect(normalizePickupDays("SUN")).toEqual([]);
    expect(normalizePickupTime("09:30")).toBe("09:30");
    expect(normalizePickupTime("23:59")).toBe("23:59");
    expect(normalizePickupTime("9:30")).toBeNull();
    expect(normalizePickupTime("25:00")).toBeNull();
    expect(normalizePickupTime("")).toBeNull();
  });
});
