import {
  estimatePaperflyChargePaisa,
  paperflyZone,
  PAPERFLY_OTHER_DISTRICT,
  PAPERFLY_PERIPHERY,
  PAPERFLY_SAME_DISTRICT,
} from "./paperfly-charge";

describe("paperflyZone", () => {
  it("is same-district when pickup and recipient share a district", () => {
    expect(paperflyZone({ pickupDistrict: "Dhaka", recipientDistrict: "dhaka" })).toBe(PAPERFLY_SAME_DISTRICT);
  });

  it("is periphery when the division matches but the district differs", () => {
    expect(paperflyZone({ pickupDistrict: "Dhaka", pickupDivision: "Dhaka", recipientDistrict: "Gazipur", recipientDivision: "dhaka" })).toBe(PAPERFLY_PERIPHERY);
  });

  it("is other-district when the division differs", () => {
    expect(paperflyZone({ pickupDistrict: "Dhaka", pickupDivision: "Dhaka", recipientDistrict: "Bogura", recipientDivision: "Rajshahi" })).toBe(PAPERFLY_OTHER_DISTRICT);
  });

  it("falls back to other-district when geography is unknown", () => {
    expect(paperflyZone({})).toBe(PAPERFLY_OTHER_DISTRICT);
    expect(paperflyZone({ pickupDistrict: null, recipientDistrict: " Sylhet " })).toBe(PAPERFLY_OTHER_DISTRICT);
  });
});

describe("estimatePaperflyChargePaisa", () => {
  it("same district: 70 taka for the first kg, no COD fee", () => {
    expect(estimatePaperflyChargePaisa({ zone: PAPERFLY_SAME_DISTRICT, weightGrams: 800, codAmountPaisa: 500000n })).toBe(7000n);
  });

  it("adds 20 taka per extra kg in the same district", () => {
    // 2.5kg -> 2 extra kg -> 70 + 2*20 = 110 taka
    expect(estimatePaperflyChargePaisa({ zone: PAPERFLY_SAME_DISTRICT, weightGrams: 2500 })).toBe(11000n);
  });

  it("periphery: 100 taka base, 25 per extra kg, 1% COD", () => {
    // 1kg, COD 1000 taka -> 100 + 10 = 110 taka
    expect(estimatePaperflyChargePaisa({ zone: PAPERFLY_PERIPHERY, weightGrams: 1000, codAmountPaisa: 100000n })).toBe(11000n);
    // 2kg, no COD -> 100 + 25 = 125 taka
    expect(estimatePaperflyChargePaisa({ zone: PAPERFLY_PERIPHERY, weightGrams: 2000, codAmountPaisa: 0n })).toBe(12500n);
  });

  it("other district: 130 taka base, 20 per extra kg, 1% COD", () => {
    // 3kg, COD 2000 taka -> 130 + 40 + 20 = 190 taka
    expect(estimatePaperflyChargePaisa({ zone: PAPERFLY_OTHER_DISTRICT, weightGrams: 3000, codAmountPaisa: 200000n })).toBe(19000n);
  });

  it("exchange adds 50% of the delivery charge", () => {
    // same district 1kg exchange -> 70 + 35 = 105 taka
    expect(estimatePaperflyChargePaisa({ zone: PAPERFLY_SAME_DISTRICT, weightGrams: 1000, exchange: true })).toBe(10500n);
  });

  it("defaults to 1kg when weight is missing", () => {
    expect(estimatePaperflyChargePaisa({ zone: PAPERFLY_OTHER_DISTRICT })).toBe(13000n);
    expect(estimatePaperflyChargePaisa({ zone: PAPERFLY_OTHER_DISTRICT, weightGrams: 0 })).toBe(13000n);
  });
});
