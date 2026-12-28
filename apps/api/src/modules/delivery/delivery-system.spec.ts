import { computeDeliveryMoney, splitCodDue } from "./delivery-money";
import { autoBookBackoffMs, partnerCovers, rankPartners, validatePartnerInput } from "./delivery-partners";

describe("delivery money flow", () => {
  it("COD: courier collects product + delivery + COD fee; payable nets commission and seller-borne delivery", () => {
    const m = computeDeliveryMoney({
      paymentMethod: "CASH_ON_DELIVERY", paymentStatus: "UNPAID", shipmentStatus: "OUT_FOR_DELIVERY",
      productPaisa: 100000n, deliveryChargedPaisa: 7000n, deliveryGrossPaisa: 12000n, codFeePaisa: 1000n,
      sellerBornePaisa: 5000n, platformBornePaisa: 0n, courierActualPaisa: 11000n, commissionRateBps: 1000,
      codDueSharePaisa: 107000n,
      cod: { status: "EXPECTED", expectedPaisa: 107000n, collectedPaisa: null, remittedPaisa: null, adjustmentPaisa: 0n, sellerPayablePaisa: null },
    });
    expect(m.cashCollectionAmountPaisa).toBe("107000");
    expect(m.commissionPaisa).toBe("10000");
    // 100000 − 10000 commission − 5000 seller-borne delivery
    expect(m.sellerPayablePaisa).toBe("85000");
    // pool: 7000 charged + 5000 seller-borne − 11000 courier cost
    expect(m.deliveryPoolNetPaisa).toBe("1000");
    expect(m.moneyState).toBe("PENDING_COLLECTION");
    expect(m.flags).toHaveLength(0);
  });

  it("prepaid: delivery inside payable, no cash collection", () => {
    const m = computeDeliveryMoney({
      paymentMethod: "SSLCOMMERZ", paymentStatus: "PAID", shipmentStatus: "DELIVERED", delivered: true,
      productPaisa: 50000n, deliveryChargedPaisa: 6000n, sellerBornePaisa: 0n, platformBornePaisa: 0n,
      courierActualPaisa: 6000n, commissionRateBps: 500,
    });
    expect(m.cashCollectionAmountPaisa).toBe("0");
    expect(m.moneyState).toBe("PREPAID");
    expect(m.sellerPayablePaisa).toBe("47500");
  });

  it("flags collected/remitted mismatch and never calls it paid", () => {
    const m = computeDeliveryMoney({
      paymentMethod: "CASH_ON_DELIVERY", paymentStatus: "UNPAID", shipmentStatus: "DELIVERED", delivered: true,
      productPaisa: 100000n, deliveryChargedPaisa: 6000n, sellerBornePaisa: 0n, platformBornePaisa: 0n,
      courierActualPaisa: null, commissionRateBps: 1000, codDueSharePaisa: 106000n,
      cod: { status: "COLLECTED", expectedPaisa: 106000n, collectedPaisa: 100000n, remittedPaisa: null, adjustmentPaisa: 0n, sellerPayablePaisa: null },
    });
    expect(m.flags.map((f) => f.code)).toContain("COD_COLLECTED_MISMATCH");
    expect(m.flags.map((f) => f.code)).toContain("COURIER_COST_UNKNOWN");
    expect(m.moneyState).toBe("RECONCILIATION_REQUIRED");
  });

  it("settled COD is labelled paid-manual, remitted+delivered is payable", () => {
    const base = {
      paymentMethod: "CASH_ON_DELIVERY", paymentStatus: "UNPAID", shipmentStatus: "DELIVERED", delivered: true,
      productPaisa: 100000n, deliveryChargedPaisa: 6000n, sellerBornePaisa: 0n, platformBornePaisa: 0n,
      courierActualPaisa: 6000n, commissionRateBps: 1000,
    };
    const remitted = computeDeliveryMoney({ ...base, cod: { status: "REMITTED", expectedPaisa: 106000n, collectedPaisa: 106000n, remittedPaisa: 106000n, adjustmentPaisa: 0n, sellerPayablePaisa: null } });
    expect(remitted.moneyState).toBe("PAYABLE");
    const settled = computeDeliveryMoney({ ...base, cod: { status: "SETTLED", expectedPaisa: 106000n, collectedPaisa: 106000n, remittedPaisa: 106000n, adjustmentPaisa: 0n, sellerPayablePaisa: 90000n } });
    expect(settled.moneyState).toBe("PAID_MANUAL");
    expect(settled.sellerPayablePaisa).toBe("90000");
  });

  it("multi-seller COD split sums exactly to the order due", () => {
    const siblings = [
      { id: "a", subtotalPaisa: 100000n, deliveryFeePaisa: 6000n },
      { id: "b", subtotalPaisa: 50000n, deliveryFeePaisa: 12000n },
      { id: "c", subtotalPaisa: 33333n, deliveryFeePaisa: 6000n },
    ];
    const due = 207333n;
    const parts = siblings.map((s) => splitCodDue(siblings, due, s.id));
    expect(parts.reduce((x, y) => x + y, 0n)).toBe(due);
    expect(parts[0]).toBeLessThan(due);
    expect(splitCodDue([siblings[0]], due, "a")).toBe(due);
  });
});

describe("delivery partner registry rules", () => {
  it("validates name/phone/zones with per-field errors", () => {
    const bad = validatePartnerInput({ name: "x", phone: "123", coverageZones: [] }, { requireNamePhone: true });
    expect(bad.errors.map((e) => e.field)).toEqual(expect.arrayContaining(["name", "phone", "coverageZones"]));
    const good = validatePartnerInput(
      { name: "Mirpur Riders", phone: "+8801712345678", coverageZones: ["INSIDE_DHAKA"], baseRateInsidePaisa: "6000", priority: 5 },
      { requireNamePhone: true },
    );
    expect(good.errors).toHaveLength(0);
    expect(good.value.phone).toBe("01712345678");
    expect(good.value.baseRateInsidePaisa).toBe(6000n);
  });

  it("refuses a secret-looking credential reference with spaces/lowercase value", () => {
    const r = validatePartnerInput({ credentialEnvPrefix: "my secret key" }, { requireNamePhone: false });
    expect(r.errors.map((e) => e.field)).toContain("credentialEnvPrefix");
  });

  it("ranks seller-own first, then priority, respecting zone and enabled", () => {
    const mk = (id: string, over: Partial<Parameters<typeof rankPartners>[0][number]>) => ({
      id, ownerType: "PLATFORM", sellerId: null, kind: "BUILTIN", provider: "STEADFAST",
      enabled: true, priority: 100, coverageZones: ["ALL_BANGLADESH"], coverageDistricts: [], ...over,
    });
    const ranked = rankPartners([
      mk("platform-p1", { priority: 1 }),
      mk("seller-own", { ownerType: "SELLER", sellerId: "s1", priority: 50, provider: "PATHAO" }),
      mk("disabled", { priority: 1, enabled: false }),
      mk("dhaka-only", { priority: 1, coverageZones: ["INSIDE_DHAKA"] }),
      mk("other-seller", { ownerType: "SELLER", sellerId: "s2", priority: 1 }),
      mk("manual", { kind: "CUSTOM_MANUAL", provider: null, priority: 1 }),
    ], { sellerId: "s1", zone: "OUTSIDE_DHAKA", district: "Chattogram" });
    expect(ranked.map((p) => p.id)).toEqual(["seller-own", "platform-p1"]);
  });

  it("district coverage overrides zone list", () => {
    const p = { id: "x", ownerType: "PLATFORM", sellerId: null, kind: "CUSTOM_MANUAL", provider: null, enabled: true, priority: 1, coverageZones: ["ALL_BANGLADESH"], coverageDistricts: ["Gazipur"] };
    expect(partnerCovers(p, "OUTSIDE_DHAKA", "Gazipur")).toBe(true);
    expect(partnerCovers(p, "OUTSIDE_DHAKA", "Khulna")).toBe(false);
  });

  it("backoff grows then stops", () => {
    expect(autoBookBackoffMs(1)).toBe(5 * 60_000);
    expect(autoBookBackoffMs(5)).toBe(360 * 60_000);
    expect(autoBookBackoffMs(6)).toBeNull();
  });
});
