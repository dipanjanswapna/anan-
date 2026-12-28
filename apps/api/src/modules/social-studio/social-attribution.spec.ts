/**
 * KI-042 slice: social sale attribution. A product click mints a hashed,
 * expiring, single-use token; checkout may carry it and, only when it is
 * valid and the order really contains the tagged product, records one
 * attribution row. Invalid/absent tokens never block a purchase, creator
 * commission is config-gated OFF by default and only ever a recorded
 * amount (never payable, never moved), and the admin list refuses callers
 * without the social moderation permission.
 */
import { ForbiddenException } from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  SocialAttributionService,
  computeCreatorCommissionPaisa,
  creatorCommissionConfig,
} from "./social-attribution.service";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const RAW_TOKEN = "sat_" + "a".repeat(43);
const LINES = [
  { productId: "prod-1", lineTotalPaisa: 10000n, discountPaisa: 1000n },
  { productId: "prod-2", lineTotalPaisa: 5000n, discountPaisa: 0n },
];

function tokenRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "tok-1",
    tokenHash: sha256(RAW_TOKEN),
    postId: "post-1",
    productId: "prod-1",
    creatorProfileId: "creator-1",
    clickedByUserId: "buyer-1",
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    consumedAt: null,
    consumedOrderId: null,
    post: {
      id: "post-1",
      status: "PUBLISHED",
      deletedAt: null,
      creatorProfileId: "creator-1",
      creator: { userId: "creator-user-1", handle: "maker" },
    },
    ...overrides,
  };
}

function makeTx(row: unknown, consumeCount = 1) {
  const created: Array<Record<string, unknown>> = [];
  const tx = {
    socialAttributionToken: {
      findUnique: jest.fn(async () => row),
      updateMany: jest.fn(async () => ({ count: consumeCount })),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "tok-new", ...data })),
    },
    socialPostProduct: { findUnique: jest.fn(async () => ({ id: "tag-1" })) },
    socialSaleAttribution: {
      findUnique: jest.fn(async () => null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return { id: "attr-1", ...data };
      }),
    },
  };
  return { tx, created };
}

function recordInput(overrides: Record<string, unknown> = {}) {
  return {
    token: RAW_TOKEN,
    orderId: "order-1",
    buyerUserId: "buyer-1",
    orderSubtotalPaisa: 14000n,
    lines: LINES,
    ...overrides,
  };
}

const ENV_KEYS = [
  "SOCIAL_CREATOR_COMMISSION_ENABLED",
  "SOCIAL_CREATOR_COMMISSION_RATE_BPS",
  "SOCIAL_ATTRIBUTION_TOKEN_TTL_DAYS",
];
let savedEnv: Record<string, string | undefined>;
beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
});
afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

describe("creator commission config (default OFF, never invented)", () => {
  it("is disabled with a zero rate when nothing is configured", () => {
    expect(creatorCommissionConfig({})).toEqual({ enabled: false, rateBps: 0 });
    expect(computeCreatorCommissionPaisa(9000n, creatorCommissionConfig({}))).toBe(0n);
  });

  it("stays zero when a rate is set but the enable flag is off", () => {
    const config = creatorCommissionConfig({ SOCIAL_CREATOR_COMMISSION_RATE_BPS: "500" });
    expect(config.enabled).toBe(false);
    expect(computeCreatorCommissionPaisa(9000n, config)).toBe(0n);
  });

  it("computes a floored record-only amount when enabled with a valid rate", () => {
    const config = creatorCommissionConfig({
      SOCIAL_CREATOR_COMMISSION_ENABLED: "true",
      SOCIAL_CREATOR_COMMISSION_RATE_BPS: "500",
    });
    expect(config).toEqual({ enabled: true, rateBps: 500 });
    expect(computeCreatorCommissionPaisa(9001n, config)).toBe(450n);
  });

  it("refuses garbage or out-of-range rates instead of guessing", () => {
    for (const rate of ["abc", "-5", "5001", "5.5"]) {
      const config = creatorCommissionConfig({
        SOCIAL_CREATOR_COMMISSION_ENABLED: "true",
        SOCIAL_CREATOR_COMMISSION_RATE_BPS: rate,
      });
      expect(config).toEqual({ enabled: false, rateBps: 0 });
    }
  });
});

describe("attribution token minting on product click", () => {
  it("stores only the hash and returns the raw token once with an expiry", async () => {
    const { tx } = makeTx(null);
    const service = new SocialAttributionService({} as never);
    const minted = await service.mintForClick(tx as never, {
      postId: "post-1",
      productId: "prod-1",
      creatorProfileId: "creator-1",
      clickedByUserId: "buyer-1",
    });
    expect(minted.attributionToken).toMatch(/^sat_[A-Za-z0-9_-]{43}$/);
    const stored = (tx.socialAttributionToken.create.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(stored.tokenHash).toBe(sha256(minted.attributionToken));
    expect(JSON.stringify(stored)).not.toContain(minted.attributionToken);
    expect((stored.expiresAt as Date).getTime()).toBeGreaterThan(Date.now());
    expect(minted.attributionExpiresAt).toBe((stored.expiresAt as Date).toISOString());
  });
});

describe("recordForOrder", () => {
  it("records creator/post/product and the net tagged-line amount, commission 0 while off", async () => {
    const { tx, created } = makeTx(tokenRow());
    const service = new SocialAttributionService({} as never);
    const record = await service.recordForOrder(tx as never, recordInput());
    expect(record).not.toBeNull();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      orderId: "order-1",
      tokenId: "tok-1",
      postId: "post-1",
      productId: "prod-1",
      creatorProfileId: "creator-1",
      creatorUserId: "creator-user-1",
      buyerUserId: "buyer-1",
      orderSubtotalPaisa: 14000n,
      attributedAmountPaisa: 9000n,
      commissionEnabled: false,
      commissionRateBps: 0,
      commissionPaisa: 0n,
      status: "RECORDED_NOT_PAYABLE",
    });
    // Token is consumed for this order so it cannot credit a second sale.
    expect(tx.socialAttributionToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "tok-1", consumedAt: null, revokedAt: null }),
        data: expect.objectContaining({ consumedOrderId: "order-1" }),
      }),
    );
  });

  it("records the computed commission only as a not-payable amount when enabled", async () => {
    process.env.SOCIAL_CREATOR_COMMISSION_ENABLED = "true";
    process.env.SOCIAL_CREATOR_COMMISSION_RATE_BPS = "1000";
    const { tx, created } = makeTx(tokenRow());
    const service = new SocialAttributionService({} as never);
    await service.recordForOrder(tx as never, recordInput());
    expect(created[0]).toMatchObject({
      commissionEnabled: true,
      commissionRateBps: 1000,
      commissionPaisa: 900n,
      status: "RECORDED_NOT_PAYABLE",
    });
  });

  it.each([
    ["absent token", { token: undefined }, tokenRow()],
    ["malformed token", { token: "nope" }, tokenRow()],
    ["unknown token", {}, null],
    ["expired token", {}, tokenRow({ expiresAt: new Date(Date.now() - 1000) })],
    ["revoked token", {}, tokenRow({ revokedAt: new Date() })],
    ["already consumed token", {}, tokenRow({ consumedAt: new Date(), consumedOrderId: "order-0" })],
    ["unpublished post", {}, tokenRow({ post: { ...tokenRow().post, status: "HIDDEN" } })],
    ["creator buying their own tagged product", { buyerUserId: "creator-user-1" }, tokenRow()],
    [
      "order without the tagged product",
      { lines: [{ productId: "prod-9", lineTotalPaisa: 100n, discountPaisa: 0n }] },
      tokenRow(),
    ],
  ])("records nothing and never throws for %s", async (_name, overrides, row) => {
    const { tx, created } = makeTx(row);
    const service = new SocialAttributionService({} as never);
    await expect(service.recordForOrder(tx as never, recordInput(overrides))).resolves.toBeNull();
    expect(created).toHaveLength(0);
    expect(tx.socialAttributionToken.updateMany).not.toHaveBeenCalled();
  });

  it("records nothing when the product tag was removed after the click", async () => {
    const { tx, created } = makeTx(tokenRow());
    tx.socialPostProduct.findUnique.mockResolvedValue(null as never);
    const service = new SocialAttributionService({} as never);
    await expect(service.recordForOrder(tx as never, recordInput())).resolves.toBeNull();
    expect(created).toHaveLength(0);
  });

  it("does not double-record when the consume race is lost (duplicate checkout)", async () => {
    const { tx, created } = makeTx(tokenRow(), 0);
    const service = new SocialAttributionService({} as never);
    await expect(service.recordForOrder(tx as never, recordInput())).resolves.toBeNull();
    expect(created).toHaveLength(0);
  });

  it("does not double-record when this order already has an attribution", async () => {
    const { tx, created } = makeTx(tokenRow());
    tx.socialSaleAttribution.findUnique.mockResolvedValue({ id: "attr-0" } as never);
    const service = new SocialAttributionService({} as never);
    await expect(service.recordForOrder(tx as never, recordInput())).resolves.toBeNull();
    expect(created).toHaveLength(0);
    expect(tx.socialAttributionToken.updateMany).not.toHaveBeenCalled();
  });
});

describe("admin attribution list", () => {
  it("refuses a caller without the social moderation permission", async () => {
    const access = { require: jest.fn(async () => { throw new ForbiddenException("no"); }) };
    const prisma = { socialSaleAttribution: { findMany: jest.fn(async () => []) } };
    const service = new SocialAttributionService(prisma as never, access as never);
    await expect(service.listForAdmin("Bearer x")).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.socialSaleAttribution.findMany).not.toHaveBeenCalled();
  });

  it("lists records with stringified paisa for a permitted admin", async () => {
    const access = { require: jest.fn(async () => ({ userId: "admin-1", sessionId: "sess-1" })) };
    const prisma = {
      socialSaleAttribution: {
        findMany: jest.fn(async () => [
          {
            id: "attr-1", orderId: "order-1", postId: "post-1", productId: "prod-1",
            creatorProfileId: "creator-1", creatorUserId: "creator-user-1", buyerUserId: "buyer-1",
            orderSubtotalPaisa: 14000n, attributedAmountPaisa: 9000n, commissionEnabled: false,
            commissionRateBps: 0, commissionPaisa: 0n, status: "RECORDED_NOT_PAYABLE",
            createdAt: new Date("2026-12-28T00:00:00Z"),
            creator: { handle: "maker", displayName: "Maker" },
            product: { nameEn: "Shoes", slug: "shoes" },
          },
        ]),
      },
    };
    const service = new SocialAttributionService(prisma as never, access as never);
    const result = await service.listForAdmin("Bearer x");
    expect(access.require).toHaveBeenCalledWith("Bearer x", "social:moderation");
    expect(result.attributions[0]).toMatchObject({
      id: "attr-1",
      attributedAmountPaisa: "9000",
      commissionPaisa: "0",
      status: "RECORDED_NOT_PAYABLE",
      creatorHandle: "maker",
    });
    expect(result.commission).toEqual({ enabled: false, rateBps: 0, payable: false });
  });
});
