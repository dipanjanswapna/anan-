import { buildQuoteSnapshot } from "./quote-snapshot";

describe("quote snapshot", () => {
  it("keeps exact paisa as decimal strings and the provider ids", () => {
    const snapshot = buildQuoteSnapshot({
      provider: "PATHAO",
      weightGrams: 800,
      codAmountPaisa: 125000n,
      customerDeliveryChargePaisa: 6000n,
      pickupDistrict: "Dhaka",
      pickupDivision: "Dhaka",
      recipientDistrict: "Chattogram",
      recipientDivision: "Chattogram",
      location: { cityId: 1, zoneId: 2, areaId: 3, storeId: "777" },
      capturedAt: new Date("2027-01-06T10:00:00.000Z"),
    });
    expect(snapshot).toEqual({
      version: 1,
      provider: "PATHAO",
      capturedAt: "2027-01-06T10:00:00.000Z",
      weightGrams: 800,
      codAmountPaisa: "125000",
      customerDeliveryChargePaisa: "6000",
      pickupDistrict: "Dhaka",
      pickupDivision: "Dhaka",
      recipientDistrict: "Chattogram",
      recipientDivision: "Chattogram",
      providerLocation: { cityId: 1, zoneId: 2, areaId: 3, storeId: "777" },
    });
  });

  it("uses null for missing values, never a guessed fallback", () => {
    const snapshot = buildQuoteSnapshot({
      provider: "PATHAO",
      weightGrams: null,
      codAmountPaisa: 0n,
      customerDeliveryChargePaisa: 0n,
      pickupDistrict: null,
      pickupDivision: null,
      recipientDistrict: null,
      recipientDivision: null,
      location: {},
      capturedAt: new Date("2027-01-06T00:00:00.000Z"),
    });
    expect(snapshot.weightGrams).toBeNull();
    expect(snapshot.pickupDistrict).toBeNull();
    expect(snapshot.recipientDivision).toBeNull();
    expect(snapshot.providerLocation).toEqual({ cityId: null, zoneId: null, areaId: null, storeId: null });
  });
});
