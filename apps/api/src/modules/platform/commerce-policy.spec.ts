import { PlatformService } from "./platform.service";

/* eslint-disable @typescript-eslint/no-explicit-any */

function fakeService(overrides: {
  capabilities?: any[];
  rates?: any[];
  couriers?: any[];
  riders?: number;
  methods?: any[];
  sslAvailable?: boolean;
  bkashAvailable?: boolean;
}) {
  const prisma: any = {
    platformCapability: {
      findMany: async () => overrides.capabilities ?? [],
    },
    supportSlaTarget: { findMany: async () => [] },
    launchPhase: { findMany: async () => [] },
    courierSetting: {
      findMany: async () => overrides.couriers ?? [],
    },
    deliveryRate: {
      findMany: async () => overrides.rates ?? [],
    },
    rider: { count: async () => overrides.riders ?? 0 },
    metaAdAccount: { count: async () => 0 },
    metaAdCampaign: { count: async () => 0 },
  };
  const payments: any = {
    availability: () => ({ available: overrides.sslAvailable ?? false, environment: overrides.sslAvailable ? "sandbox" : null }),
    bkashAvailability: () => ({ available: overrides.bkashAvailable ?? false, environment: overrides.bkashAvailable ? "live" : null }),
  };
  const mfs: any = {
    publicMethods: async () => ({ methods: overrides.methods ?? [] }),
  };
  const service = new PlatformService(prisma, payments, mfs);
  return service;
}

const baseCapabilities = [
  { key: "payment.cod", area: "Payments", label: "Cash on delivery", status: "LIVE" as const, summary: "Pay the courier in cash.", detail: null, updatedAt: new Date() },
  { key: "payment.sslcommerz", area: "Payments", label: "SSLCommerz cards", status: "PARTIAL" as const, summary: "Hosted checkout.", detail: null, updatedAt: new Date() },
  { key: "payment.bkash_merchant", area: "Payments", label: "bKash merchant", status: "PARTIAL" as const, summary: "Merchant checkout.", detail: null, updatedAt: new Date() },
  { key: "payment.nagad", area: "Payments", label: "Nagad", status: "PARTIAL" as const, summary: "Personal Nagad.", detail: null, updatedAt: new Date() },
];

describe("commerce policy (live payment + delivery choices)", () => {
  it("offers COD always, and gateway methods only when configured", async () => {
    const service = fakeService({ capabilities: baseCapabilities });
    const policy = await service.getPublicCommercePolicy();
    const byCode = Object.fromEntries(policy.payments.map((m) => [m.code, m]));
    expect(byCode.COD.available).toBe(true);
    expect(byCode.COD.status).toBe("LIVE");
    expect(byCode.SSLCOMMERZ.available).toBe(false);
    expect(byCode.BKASH_MERCHANT.available).toBe(false);
    expect(policy.paymentLabels).toEqual(["Cash on delivery"]);
  });

  it("marks the gateways live with their environment when credentials exist", async () => {
    const service = fakeService({ capabilities: baseCapabilities, sslAvailable: true, bkashAvailable: true });
    const policy = await service.getPublicCommercePolicy();
    const byCode = Object.fromEntries(policy.payments.map((m) => [m.code, m]));
    expect(byCode.SSLCOMMERZ.available).toBe(true);
    expect(byCode.SSLCOMMERZ.environment).toBe("sandbox");
    expect(byCode.SSLCOMMERZ.status).toBe("LIVE");
    expect(byCode.BKASH_MERCHANT.available).toBe(true);
    expect(byCode.BKASH_MERCHANT.environment).toBe("live");
    expect(policy.paymentLabels).toContain("SSLCommerz cards");
    expect(policy.paymentLabels).toContain("bKash merchant");
  });

  it("enables personal-number mobile money only from the saved settings", async () => {
    const service = fakeService({
      capabilities: baseCapabilities,
      methods: [{ platform: "NAGAD", label: "Nagad", accountNumber: "01XXXXXXXXX", accountName: "", instructions: "" }],
    });
    const policy = await service.getPublicCommercePolicy();
    const byCode = Object.fromEntries(policy.payments.map((m) => [m.code, m]));
    expect(byCode.NAGAD.available).toBe(true);
    expect(byCode.NAGAD.status).toBe("LIVE");
    expect(byCode.BKASH.available).toBe(false);
    expect(byCode.ROCKET.available).toBe(false);
    expect(byCode.UPAY.available).toBe(false);
  });

  it("lists courier partners only when enabled and credentialed", async () => {
    const prev = process.env.PAPERFLY_API_KEY;
    process.env.PAPERFLY_USERNAME = "u";
    process.env.PAPERFLY_PASSWORD = "p";
    process.env.PAPERFLY_API_KEY = "k";
    const service = fakeService({
      capabilities: baseCapabilities,
      couriers: [
        { provider: "PAPERFLY", enabled: true, environment: "sandbox", hasCredentials: false },
        { provider: "STEADFAST", enabled: true, environment: "production", hasCredentials: false },
      ],
    });
    try {
      const policy = await service.getPublicCommercePolicy();
      const paperfly = policy.couriers.find((c) => c.provider === "PAPERFLY");
      const steadfast = policy.couriers.find((c) => c.provider === "STEADFAST");
      expect(paperfly?.enabled).toBe(true);
      expect(paperfly?.hasCredentials).toBe(true);
      expect(paperfly?.label).toBe("PaperFly");
      expect(steadfast?.enabled).toBe(false);
      expect(policy.delivery.courierLabels).toEqual(["PaperFly"]);
      expect(policy.delivery.summary).toContain("PaperFly");
    } finally {
      if (prev) process.env.PAPERFLY_API_KEY = prev; else delete process.env.PAPERFLY_API_KEY;
      delete process.env.PAPERFLY_USERNAME;
      delete process.env.PAPERFLY_PASSWORD;
    }
  });

  it("reads delivery divisions and rates from the saved table", async () => {
    const service = fakeService({
      capabilities: baseCapabilities,
      rates: [
        { division: "DHAKA", feePaisa: 7000n, freeAboveSubtotalPaisa: 250000n, minDays: 1, maxDays: 3 },
        { division: "SYLHET", feePaisa: 12000n, freeAboveSubtotalPaisa: null, minDays: 3, maxDays: 5 },
        { division: "DEFAULT", feePaisa: 15000n, freeAboveSubtotalPaisa: null, minDays: 4, maxDays: 6 },
      ],
    });
    const policy = await service.getPublicCommercePolicy();
    expect(policy.delivery.divisions).toEqual(["DHAKA", "SYLHET"]);
    expect(policy.delivery.divisionCount).toBe(2);
    const dhakaRate = policy.delivery.rates.find((rate) => rate.division === "DHAKA");
    expect(dhakaRate?.feePaisa).toBe("7000");
    expect(policy.delivery.summary).toContain("2 divisions");
  });
});

describe("capability verification (code-backed LIVE claims)", () => {
  function serviceWith(opts: { sslAvailable?: boolean; bkashAvailable?: boolean }) {
    const prisma: any = {
      platformCapability: {
        findMany: async () => [
          { key: "payment.sslcommerz", area: "Payments", label: "SSLCommerz cards", status: "PARTIAL" as const, summary: "Hosted checkout.", detail: null, sortOrder: 1, updatedAt: new Date() },
          { key: "payment.bkash_merchant", area: "Payments", label: "bKash merchant", status: "PARTIAL" as const, summary: "Merchant checkout.", detail: null, sortOrder: 2, updatedAt: new Date() },
          { key: "digital.fulfilment", area: "Digital", label: "Digital fulfilment", status: "LIVE" as const, summary: "Automatic delivery.", detail: null, sortOrder: 3, updatedAt: new Date() },
        ],
        findUnique: async () => ({ id: "cap-1", label: "SSLCommerz cards" }),
        update: async () => ({ key: "payment.sslcommerz", label: "SSLCommerz cards", status: "LIVE", summary: "Hosted checkout.", updatedAt: new Date() }),
      },
      supportSlaTarget: { findMany: async () => [] },
      launchPhase: { findMany: async () => [] },
      $transaction: async (fn: any) => fn(prisma),
      adminAuditLog: { create: async () => ({}) },
      product: { count: async () => 0 },
      productImage: { count: async () => 0 },
      sellerApplication: { count: async () => 0 },
      returnRequest: { count: async () => 0 },
      order: { count: async () => 0 },
      adminNotification: { count: async () => 0 },
      sellerProfile: { count: async () => 0 },
      outboxEvent: { count: async () => 0, findFirst: async () => null },
      digitalOrderItem: { count: async () => 0 },
    };
    const payments: any = {
      availability: () => ({ available: opts.sslAvailable ?? false }),
      bkashAvailability: () => ({ available: opts.bkashAvailable ?? false }),
    };
    const mfs: any = { publicMethods: async () => ({ methods: [] }) };
    const access: any = { require: async () => ({ id: "admin-1" }), anyAdmin: async () => ({ id: "admin-1" }) };
    return new PlatformService(prisma, payments, mfs, access);
  }

  it("reports verification=false for a gateway that is not configured", async () => {
    const service = serviceWith({});
    const admin = await service.getAdmin("Bearer admin");
    const ssl: any = admin.capabilities.find((c: any) => c.key === "payment.sslcommerz");
    expect(ssl.verification.verified).toBe(false);
    expect(ssl.verification.reason).toContain("not configured");
    const digital: any = admin.capabilities.find((c: any) => c.key === "digital.fulfilment");
    expect(digital.verification.verified).toBe(true);
  });

  it("refuses to mark an unconfigured gateway LIVE", async () => {
    const service = serviceWith({});
    await expect(
      service.updateCapability("Bearer admin", "payment.sslcommerz", { status: "LIVE", summary: "Hosted checkout." }),
    ).rejects.toThrow("Cannot mark");
  });

  it("allows LIVE when the gateway is configured", async () => {
    const service = serviceWith({ sslAvailable: true });
    const result = await service.updateCapability("Bearer admin", "payment.sslcommerz", { status: "LIVE", summary: "Hosted checkout." });
    expect(result.capability.status).toBe("LIVE");
  });
});
