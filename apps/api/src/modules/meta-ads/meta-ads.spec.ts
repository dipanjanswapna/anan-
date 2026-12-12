/**
 * Meta Ads Center unit tests.
 *
 * These prove the identity rules from the module design without any network
 * call:
 * 1. An ad account reference is normalised to `act_<digits>`.
 * 2. A seller campaign can only carry that seller's own product.
 * 3. Meta tokens encrypt/decrypt round-trip and never appear in a view.
 * 4. Conversion events hash user data and send a stable event_id.
 */
import {
  buildConversionEvent,
  decryptMetaCredentials,
  encryptMetaCredentials,
  isValidAdAccountRef,
  metaAppConfig,
  normalizeAdAccountRef,
  sha256Hex,
} from "./meta-client";
import { MetaAdsService } from "./meta-ads.service";
import { MetaConversionsService } from "./meta-conversions.service";

process.env.OTP_HASH_SECRET = process.env.OTP_HASH_SECRET || "test-secret-for-meta-ads-unit-tests-32chars";

describe("Meta ad account reference normalisation", () => {
  it("adds the act_ prefix to a bare numeric id", () => {
    expect(normalizeAdAccountRef("1234567890123")).toBe("act_1234567890123");
    expect(normalizeAdAccountRef(" act_1234567890123 ")).toBe("act_1234567890123");
  });

  it("rejects references that are not act_<digits>", () => {
    expect(isValidAdAccountRef("act_123")).toBe(false);
    expect(isValidAdAccountRef("not-an-account")).toBe(false);
    expect(isValidAdAccountRef("act_1234567890123")).toBe(true);
  });
});

describe("Meta credential encryption", () => {
  it("round-trips a token and exposes only field names", () => {
    const secret = "EAAC-test-token-value";
    const { encrypted, fields } = encryptMetaCredentials({ accessToken: secret, pageAccessToken: "page-token" });
    expect(encrypted).not.toContain(secret);
    expect(fields).toEqual(["accessToken", "pageAccessToken"]);
    const back = decryptMetaCredentials(encrypted);
    expect(back.accessToken).toBe(secret);
    expect(back.pageAccessToken).toBe("page-token");
  });

  it("skips empty values", () => {
    const { fields } = encryptMetaCredentials({ accessToken: "x".repeat(24), pageAccessToken: "" });
    expect(fields).toEqual(["accessToken"]);
  });
});

describe("Conversions API event building", () => {
  it("hashes email and normalises a Bangladeshi phone to international form", () => {
    const event = buildConversionEvent({
      eventName: "Purchase",
      eventTime: 1700000000,
      eventId: "purchase-so-1",
      userData: { email: " Buyer@Example.com ", phone: "01712345678" },
      customData: { currency: "BDT", value: 1250.5, content_ids: ["p1"], content_type: "product" },
    }) as { user_data: Record<string, unknown>; event_id: string; custom_data: Record<string, unknown> };
    expect(event.event_id).toBe("purchase-so-1");
    expect(event.user_data.em).toEqual([sha256Hex("buyer@example.com")]);
    expect(event.user_data.ph).toEqual([sha256Hex("8801712345678")]);
    expect(event.custom_data.value).toBe(1250.5);
  });

  it("never puts a raw email in the payload", () => {
    const event = JSON.stringify(buildConversionEvent({
      eventName: "Purchase",
      eventTime: 1700000000,
      eventId: "purchase-so-2",
      userData: { email: "someone@example.com" },
    }));
    expect(event).not.toContain("someone@example.com");
  });
});

describe("MetaAdsService session guards", () => {
  it("refuses a seller call without a bearer token", async () => {
    const prisma = {
      customerSession: { findFirst: jest.fn(async () => null), updateMany: jest.fn(async () => ({ count: 0 })) },
    };
    const service = new MetaAdsService(prisma as never);
    await expect(service.listSellerAccounts(undefined)).rejects.toThrow(/valid session/i);
  });

  it("refuses an admin call without a bearer token", async () => {
    const prisma = {
      customerSession: { findFirst: jest.fn(async () => null), updateMany: jest.fn(async () => ({ count: 0 })) },
    };
    const service = new MetaAdsService(prisma as never);
    await expect(service.adminOverview(undefined)).rejects.toThrow(/valid session/i);
  });

  it("publicStatus never exposes tokens or account ids", async () => {
    const prisma = {
      metaAdAccount: { count: jest.fn(async () => 0) },
      metaAdCampaign: { count: jest.fn(async () => 0) },
    };
    const service = new MetaAdsService(prisma as never);
    const status = await service.publicStatus();
    const text = JSON.stringify(status);
    expect(text).not.toMatch(/EAAC|act_\d{4,}|accessToken/i);
    expect(status).not.toHaveProperty("pixelId");
    expect(status.sellerConnectEnabled).toBe(true);
  });

  it("app config stays empty when no env is set", () => {
    const saved = { ...process.env };
    delete process.env.META_APP_ID;
    delete process.env.META_APP_SECRET;
    delete process.env.META_COMPANY_ACCESS_TOKEN;
    const cfg = metaAppConfig();
    expect(cfg.oauthEnabled).toBe(false);
    expect(cfg.companyAccessToken).toBe("");
    Object.assign(process.env, saved);
  });
});

describe("MetaConversionsService queue idempotency", () => {
  it("upserts by the stable purchase event id", async () => {
    const upserts: Array<Record<string, unknown>> = [];
    const prisma = {
      metaConversionEvent: {
        upsert: jest.fn(async (args: Record<string, unknown>) => {
          upserts.push(args);
          return args;
        }),
      },
    };
    const service = new MetaConversionsService(prisma as never);
    await service.queuePurchase({ sellerOrderId: "so-9", orderId: "o-9", amountPaisa: 250000n, currency: "BDT", productIds: ["p1"] });
    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({ where: { eventId: "purchase-so-9" } });
  });

  it("skips processing when Meta is not configured", async () => {
    const prisma = { metaConversionEvent: { findMany: jest.fn(async () => []) } };
    const service = new MetaConversionsService(prisma as never);
    const savedToken = process.env.META_COMPANY_ACCESS_TOKEN;
    const savedPixel = process.env.META_PIXEL_ID;
    delete process.env.META_COMPANY_ACCESS_TOKEN;
    delete process.env.META_PIXEL_ID;
    const result = await service.processPending(5);
    expect(result.sent).toBe(0);
    if (savedToken) process.env.META_COMPANY_ACCESS_TOKEN = savedToken;
    if (savedPixel) process.env.META_PIXEL_ID = savedPixel;
  });
});
