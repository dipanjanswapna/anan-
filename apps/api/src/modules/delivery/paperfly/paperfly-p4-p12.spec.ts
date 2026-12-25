import {
  DEFAULT_GLOBAL_COURIER_POLICY,
  resolveCourierAccount,
  type CourierPermissionPolicy,
} from "../courier-account-resolver";
import {
  paperflyAmbiguousFailure,
  paperflyCancelEligible,
  paperflyExchangeEligible,
  validatePaperflyOrder,
  verifyPaperflyWebhook,
} from "./paperfly-rules";

function policy(overrides: Partial<CourierPermissionPolicy> = {}): CourierPermissionPolicy {
  return {
    providerLabel: "Paperfly",
    global: { ...DEFAULT_GLOBAL_COURIER_POLICY, allowSellerOwnCredentials: true, allowSellerCourierConnection: true },
    providerOwnCredentialsAllowed: true,
    providerEnabled: true,
    centralAccountReady: true,
    seller: null,
    ...overrides,
  };
}

describe("Paperfly P6 booking validation", () => {
  const base = {
    merchantOrderReference: "ANAN-SO-10001",
    customerName: "Rahim",
    customerPhone: "01712345678",
    customerAddress: "House 1, Road 2, Dhanmondi, Dhaka",
    weightKg: "0.5",
    codPaisa: 100000n,
  };

  it("accepts a valid order and normalises +880 phone", () => {
    expect(validatePaperflyOrder({ ...base, customerPhone: "+8801712345678" })).toEqual([]);
  });

  it("refuses empty reference, bad phone, short address, zero weight and negative COD", () => {
    const errors = validatePaperflyOrder({
      merchantOrderReference: "",
      customerName: " ",
      customerPhone: "12345",
      customerAddress: "abc",
      weightKg: "0",
      codPaisa: -1n,
    });
    expect(errors.length).toBeGreaterThanOrEqual(5);
  });

  it("refuses a reference longer than 100 characters", () => {
    expect(validatePaperflyOrder({ ...base, merchantOrderReference: "A".repeat(101) }).join(" ")).toContain("100");
  });
});

describe("Paperfly P7 exchange and cancel eligibility", () => {
  it("allows exchange only before a final state", () => {
    expect(paperflyExchangeEligible(null)).toBe(true);
    expect(paperflyExchangeEligible("IN_TRANSIT")).toBe(true);
    expect(paperflyExchangeEligible("DELIVERED")).toBe(false);
    expect(paperflyExchangeEligible("RETURNED")).toBe(false);
    expect(paperflyExchangeEligible("DELIVERY_FAILED")).toBe(false);
  });

  it("allows cancel only before pickup moved forward", () => {
    expect(paperflyCancelEligible("LABEL_CREATED")).toBe(true);
    expect(paperflyCancelEligible("PICKED_UP")).toBe(true);
    expect(paperflyCancelEligible("IN_TRANSIT")).toBe(false);
    expect(paperflyCancelEligible("DELIVERED")).toBe(false);
  });
});

describe("Paperfly P6 ambiguous failure detection", () => {
  it("marks timeout and network errors as ambiguous", () => {
    expect(paperflyAmbiguousFailure("Request timed out")).toBe(true);
    expect(paperflyAmbiguousFailure("fetch failed")).toBe(true);
    expect(paperflyAmbiguousFailure("Validation failed")).toBe(false);
  });
});

describe("Paperfly P5 resolver wiring", () => {
  it("uses an approved seller account when allowed", () => {
    const result = resolveCourierAccount({
      provider: "PAPERFLY",
      policy: policy(),
      account: { id: "acc-1", approvalStatus: "APPROVED", isActive: true, hasCredentials: true },
      serviceable: null,
      pickupAllowed: null,
    });
    expect(result).toEqual({ ok: true, accountType: "SELLER", accountId: "acc-1", reason: "SELLER_ACCOUNT" });
  });

  it("refuses a pending seller account instead of silently switching", () => {
    const result = resolveCourierAccount({
      provider: "PAPERFLY",
      policy: policy({ seller: { allowOwnCredentials: null, allowCentralFallback: false, allowedProviders: [], dailyShipmentLimit: null, shipmentsToday: 0 } }),
      account: { id: "acc-1", approvalStatus: "PENDING", isActive: true, hasCredentials: true },
      serviceable: null,
      pickupAllowed: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("SELLER_ACCOUNT_PENDING");
  });

  it("refuses when the provider is switched off", () => {
    const result = resolveCourierAccount({
      provider: "PAPERFLY",
      policy: policy({ providerEnabled: false }),
      account: null,
      serviceable: null,
      pickupAllowed: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PROVIDER_DISABLED");
  });
});

describe("Paperfly P9/P11 webhook security", () => {
  it("accepts the documented header and refuses wrong or missing secret", () => {
    expect(verifyPaperflyWebhook({ headers: { "pfl-courier-signature": "s3cret" }, secret: "s3cret" }).valid).toBe(true);
    expect(verifyPaperflyWebhook({ headers: { "pfl-courier-signature": "wrong" }, secret: "s3cret" }).valid).toBe(false);
    expect(verifyPaperflyWebhook({ headers: { "pfl-courier-signature": "s3cret" }, secret: "" }).valid).toBe(false);
    expect(verifyPaperflyWebhook({ headers: {}, secret: "s3cret" }).valid).toBe(false);
  });
});
