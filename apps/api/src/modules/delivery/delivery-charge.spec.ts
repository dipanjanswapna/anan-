import {
  DEFAULT_POLICY, deliveryBearer, effectiveSellerSetting, freeDeliveryRemainingPaisa,
  resolveDeliveryZone, resolveZoneRate, returnDeliveryPayer, validateSellerSetting, weightFeePaisa,
} from "./delivery-charge";
import { priceShipmentDelivery } from "../customers/free-delivery-engine";

const line = (net: bigint, weight = 500, sellerId = "s1") => ({
  productId: "p1", variantId: null, categoryId: "c1", sellerId, quantity: 1,
  netPaisa: net, weightGrams: weight, lengthMm: null, widthMm: null, heightMm: null,
});

describe("delivery charge governance", () => {
  it("zone: Dhaka district inside, Dhaka division other district outside", () => {
    expect(resolveDeliveryZone({ district: "Dhaka", division: "Dhaka" })).toBe("INSIDE_DHAKA");
    expect(resolveDeliveryZone({ district: "ঢাকা", division: "ঢাকা" })).toBe("INSIDE_DHAKA");
    expect(resolveDeliveryZone({ district: "Gazipur", division: "Dhaka" })).toBe("OUTSIDE_DHAKA");
    expect(resolveDeliveryZone({ district: "Chattogram", division: "Chattogram" })).toBe("OUTSIDE_DHAKA");
    expect(resolveDeliveryZone({ district: "", division: "Dhaka" })).toBe("INSIDE_DHAKA");
  });

  it("fallback defaults 60/120, free >=1000, editable row wins, legacy division still works", () => {
    expect(resolveZoneRate([], "INSIDE_DHAKA").rate.feePaisa).toBe(6000n);
    expect(resolveZoneRate([], "OUTSIDE_DHAKA").rate.feePaisa).toBe(12000n);
    expect(resolveZoneRate([], "INSIDE_DHAKA").isFallback).toBe(true);
    const rows = [{ division: "INSIDE_DHAKA", feePaisa: 7000n, freeAboveSubtotalPaisa: null, weightFeePerStepPaisa: 1000n, minDays: 1, maxDays: 2 }];
    expect(resolveZoneRate(rows, "INSIDE_DHAKA").rate.feePaisa).toBe(7000n);
    const legacy = [{ division: "DHAKA", feePaisa: 5500n, freeAboveSubtotalPaisa: null, weightFeePerStepPaisa: 0n, minDays: 1, maxDays: 2 }];
    expect(resolveZoneRate(legacy, "INSIDE_DHAKA", "Dhaka").rate.feePaisa).toBe(5500n);
  });

  it("weight: first 1kg included, +20/kg over (10 per started 500g)", () => {
    expect(weightFeePaisa(1000, 1000, 1000n)).toBe(0n);
    expect(weightFeePaisa(1500, 1000, 1000n)).toBe(1000n);
    expect(weightFeePaisa(2500, 1000, 1000n)).toBe(3000n);
    expect(weightFeePaisa(3000, 1000, 1000n)).toBe(4000n); // +2kg = ৳40
  });

  it("engine: included weight, cap, free threshold, coupon interplay best-wins", () => {
    const base = { lines: [line(50000n, 3000)], division: "DHAKA", feePaisa: 6000n, minOrderRules: [], productRules: [], couponShippingPercent: 0, couponCampaignId: null, couponFunding: "PLATFORM" as const, weightFeePerStepPaisa: 1000n, includedWeightGrams: 1000 };
    const priced = priceShipmentDelivery(base);
    expect(priced.weightFeePaisa).toBe(4000n);
    expect(priced.finalFeePaisa).toBe(10000n);
    const capped = priceShipmentDelivery({ ...base, maxGrossFeePaisa: 8000n });
    expect(capped.grossFeePaisa).toBe(8000n);
    expect(capped.finalFeePaisa).toBe(8000n);
    const free = priceShipmentDelivery({ ...base, lines: [line(100000n)], minOrderRules: [{ id: "policy", thresholdPaisa: 100000n, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "PLATFORM" }] });
    expect(free.finalFeePaisa).toBe(0n);
    expect(free.freeShippingApplied).toBe(true);
    // Coupon 50% vs seller-free whole fee: seller free wins, seller bears.
    const both = priceShipmentDelivery({ ...base, couponShippingPercent: 50, couponCampaignId: "c1", minOrderRules: [{ id: "seller-mode:x", thresholdPaisa: 0n, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "SELLER" }] });
    expect(both.finalFeePaisa).toBe(0n);
    expect(both.subsidy?.sellerSharePaisa).toBe(both.grossFeePaisa);
  });

  it("seller override bounds + admin switch", () => {
    const policy = { ...DEFAULT_POLICY, sellerMinFeePaisa: 3000n, sellerMaxFeePaisa: 15000n };
    expect(validateSellerSetting({ mode: "OWN_FLAT", insideDhakaFeePaisa: 2000n, outsideDhakaFeePaisa: 9000n, freeAbovePaisa: null }, policy)[0].field).toBe("insideDhakaFeePaisa");
    expect(validateSellerSetting({ mode: "OWN_FLAT", insideDhakaFeePaisa: 4000n, outsideDhakaFeePaisa: 20000n, freeAbovePaisa: null }, policy)[0].field).toBe("outsideDhakaFeePaisa");
    expect(validateSellerSetting({ mode: "FREE", insideDhakaFeePaisa: null, outsideDhakaFeePaisa: null, freeAbovePaisa: null }, { ...policy, sellerOverrideAllowed: false })[0].field).toBe("mode");
    // Tightened bounds after saving: quote falls back to platform, no surprise charge.
    expect(effectiveSellerSetting({ mode: "OWN_FLAT", insideDhakaFeePaisa: 2000n, outsideDhakaFeePaisa: 9000n, freeAbovePaisa: null }, policy).mode).toBe("PLATFORM");
  });

  it("bearer, return payer, free progress", () => {
    expect(deliveryBearer({ customerFeePaisa: 0n, sellerSharePaisa: 6000n, platformSharePaisa: 0n })).toBe("SELLER");
    expect(deliveryBearer({ customerFeePaisa: 3000n, sellerSharePaisa: 3000n, platformSharePaisa: 0n })).toBe("CUSTOMER+SELLER");
    expect(returnDeliveryPayer("Damaged item", DEFAULT_POLICY)).toBe("SELLER");
    expect(returnDeliveryPayer("Changed my mind", DEFAULT_POLICY)).toBe("CUSTOMER");
    expect(freeDeliveryRemainingPaisa(75000n, 100000n)).toBe(25000n);
    expect(freeDeliveryRemainingPaisa(100000n, 100000n)).toBeNull();
  });
});
