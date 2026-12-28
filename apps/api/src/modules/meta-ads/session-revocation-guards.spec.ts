import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { MetaAdsService } from "./meta-ads.service";
import * as metaClient from "./meta-client";

/**
 * Batch-5: Meta Ads writes re-check the session inside the writing
 * transaction, and re-check immediately before external Meta calls. The
 * upfront check passes, then the revoke / suspension / permission removal
 * lands. Seller routes mirror the APPROVED-seller upfront check; admin
 * routes mirror PLATFORM_MANAGE.
 */

jest.mock("./meta-client", () => ({
  decryptMetaCredentials: jest.fn(() => ({ accessToken: "saved-token" })),
  encryptMetaCredentials: jest.fn(() => ({ encrypted: "blob", fields: ["accessToken"] })),
  isValidAdAccountRef: jest.fn((ref: string) => /^act_\d+$/.test(ref)),
  metaAppConfig: jest.fn(() => ({
    pixelId: "",
    oauthEnabled: true,
    graphVersion: "v21.0",
    companyAccessToken: "",
    companyPageAccessToken: "",
    companyPageId: "",
    companyAdAccountRef: "",
  })),
  metaCreateCampaignTree: jest.fn(async () => ({ metaCampaignId: "m1", metaAdSetId: "m2", metaCreativeId: "m3", metaAdId: "m4" })),
  metaDeleteCampaign: jest.fn(async () => undefined),
  metaErrorMessage: jest.fn((error: unknown) => (error instanceof Error ? error.message : "meta error")),
  metaExchangeCode: jest.fn(async () => ({ accessToken: "short-token" })),
  metaExchangeLongLivedToken: jest.fn(async () => {
    throw new Error("no long-lived token");
  }),
  metaListAdAccounts: jest.fn(async () => [{ id: "act_123", name: "Shop" }]),
  metaListPages: jest.fn(async () => []),
  metaOAuthAuthorizeUrl: jest.fn(() => "https://facebook.example/oauth"),
  metaProbe: jest.fn(async () => ({ account: { name: "Shop", currency: "BDT" } })),
  metaSetCampaignLifetimeCap: jest.fn(async () => undefined),
  metaSetCampaignStatus: jest.fn(async () => undefined),
  metaTokenExpiry: jest.fn(async () => null),
  metaUpsertCatalogItem: jest.fn(async () => undefined),
  normalizeAdAccountRef: jest.fn((ref: string) => ref.trim()),
}));

const TOKEN = `Bearer ${"t".repeat(48)}`;
const client = metaClient as unknown as Record<string, jest.Mock>;

type TxKind = "revoked" | "seller" | "admin" | "adminNoPerm";

function txSession(kind: TxKind) {
  if (kind === "revoked") return null;
  if (kind === "seller") {
    return {
      id: "session-1",
      userId: "seller-user-1",
      user: { sellerProfile: { id: "seller-1", status: "APPROVED", verifiedAt: null } },
    };
  }
  return {
    id: "session-1",
    userId: "admin-1",
    user: {
      id: "admin-1",
      // STAFF: access depends on the permission rows (ADMIN always passes).
      role: "STAFF",
      isSuperAdmin: false,
      adminPermissions: kind === "admin" ? [{ permission: ADMIN_PERMISSIONS.PLATFORM_MANAGE }] : [],
    },
  };
}

function accountRow(extra: Record<string, unknown> = {}) {
  return {
    id: "account-1",
    ownerType: "SELLER",
    sellerId: "seller-1",
    label: "Shop",
    adAccountRef: "act_123",
    pageId: "page-1",
    pageName: "Shop Page",
    instagramAccountId: null,
    displayName: "Shop",
    catalogId: "catalog-1",
    credentialsEncrypted: "blob",
    encryptedFields: "accessToken",
    isActive: true,
    isDefault: true,
    connectionStatus: "CONNECTED",
    lastTestedAt: null,
    lastTestError: null,
    discoveredPages: [],
    tokenExpiresAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  };
}

function campaignRow(extra: Record<string, unknown> = {}) {
  return {
    id: "campaign-1",
    ownerType: "SELLER",
    sellerId: "seller-1",
    accountId: "account-1",
    adAccountRef: "act_123",
    productId: null,
    name: "Sale",
    objective: "OUTCOME_SALES",
    dailyBudgetPaisa: 10000n,
    lifetimeBudgetPaisa: null,
    spendCapPaisa: null,
    lastSpendPaisa: 0n,
    capPausedAt: null,
    capWarnedAt: null,
    syncFailCount: 0,
    lastPurchaseValuePaisa: 0n,
    currency: "BDT",
    headline: null,
    primaryText: "Buy now",
    description: null,
    destinationUrl: "https://anan.example",
    imageUrl: null,
    ageMin: null,
    metaCampaignId: "meta-1",
    metaAdSetId: "meta-2",
    metaCreativeId: "meta-3",
    metaAdId: "meta-4",
    status: "ACTIVE",
    approvalStatus: "APPROVED",
    reviewNote: null,
    reviewedByUserId: null,
    reviewedAt: null,
    lastSyncAt: null,
    lastSyncError: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    seller: { storeName: "Shop" },
    product: null,
    account: { label: "Shop", adAccountRef: "act_123", pageId: "page-1", pageName: "Shop Page" },
    ...extra,
  };
}

function makeService(kind: TxKind, prismaExtra: Record<string, unknown> = {}, txExtra: Record<string, unknown> = {}) {
  const tx = {
    $executeRaw: jest.fn(async () => 1),
    customerSession: { findFirst: jest.fn(async () => txSession(kind)) },
    metaAdAccount: {
      update: jest.fn(async () => accountRow()),
      updateMany: jest.fn(async () => ({ count: 1 })),
      create: jest.fn(async () => accountRow()),
      count: jest.fn(async () => 1),
    },
    metaAdCampaign: {
      update: jest.fn(async () => campaignRow()),
      create: jest.fn(async () => campaignRow()),
    },
    metaCatalogSyncLog: { create: jest.fn(async () => ({ id: "log-1" })) },
    metaOAuthState: { create: jest.fn(async () => ({})) },
    ...txExtra,
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    customerSession: {
      // Upfront seller check passes; the guard inside the tx is what varies.
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "seller-user-1",
        user: { sellerProfile: { id: "seller-1", userId: "seller-user-1", storeName: "Shop" } },
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    metaAdAccount: {
      findFirst: jest.fn(async () => accountRow()),
      findUniqueOrThrow: jest.fn(async () => accountRow()),
      findUnique: jest.fn(async () => accountRow()),
      count: jest.fn(async () => 1),
      create: jest.fn(async () => accountRow()),
      update: jest.fn(async () => accountRow()),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    metaAdCampaign: { findFirst: jest.fn(async () => campaignRow()) },
    product: {
      findMany: jest.fn(async () => [
        {
          id: "product-1",
          productCode: "P1",
          nameEn: "Shoe",
          shortDescriptionEn: null,
          descriptionEn: "A shoe",
          compareAtPricePaisa: null,
          pricePaisa: 10000n,
          stockOnHand: 3,
          slug: "shoe",
          brand: null,
          images: [],
        },
      ]),
    },
    ...prismaExtra,
  };
  const access = {
    require: jest.fn(async () => ({
      id: "admin-1",
      sessionId: "session-1",
      role: "ADMIN",
      isSuperAdmin: false,
      permissions: [ADMIN_PERMISSIONS.PLATFORM_MANAGE],
    })),
  };
  const service = new MetaAdsService(prisma as never, undefined, access as never);
  return { service, tx, prisma };
}

beforeEach(() => jest.clearAllMocks());

describe("Meta Ads seller writes refuse a session revoked after the upfront check", () => {
  it("updateSellerAccount writes nothing when revoked; allowed path updates", async () => {
    const bad = makeService("revoked");
    await expect(bad.service.updateSellerAccount(TOKEN, "account-1", { label: "New" } as never)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(bad.tx.metaAdAccount.update).not.toHaveBeenCalled();

    const good = makeService("seller");
    await expect(good.service.updateSellerAccount(TOKEN, "account-1", { label: "New" } as never)).resolves.toMatchObject({
      account: { id: "account-1" },
    });
    expect(good.tx.metaAdAccount.update).toHaveBeenCalled();
  });

  it("pauseSellerCampaign never reaches Meta when revoked; allowed path pauses and records", async () => {
    const bad = makeService("revoked");
    await expect(bad.service.pauseSellerCampaign(TOKEN, "campaign-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(client.metaSetCampaignStatus).not.toHaveBeenCalled();
    expect(bad.tx.metaAdCampaign.update).not.toHaveBeenCalled();

    const good = makeService("seller");
    await expect(good.service.pauseSellerCampaign(TOKEN, "campaign-1")).resolves.toMatchObject({
      campaign: { id: "campaign-1" },
    });
    expect(client.metaSetCampaignStatus).toHaveBeenCalledTimes(1);
    expect(good.tx.metaAdCampaign.update).toHaveBeenCalled();
  });

  it("discoverSeller never sends the token to Meta when revoked; allowed path discovers", async () => {
    const bad = makeService("revoked");
    await expect(bad.service.discoverSeller(TOKEN, { accessToken: "tok" })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(client.metaListAdAccounts).not.toHaveBeenCalled();
    expect(client.metaListPages).not.toHaveBeenCalled();

    const good = makeService("seller");
    await expect(good.service.discoverSeller(TOKEN, { accessToken: "tok" })).resolves.toMatchObject({
      adAccounts: [{ id: "act_123" }],
    });
    expect(client.metaListAdAccounts).toHaveBeenCalledTimes(1);
  });

  it("syncCatalog upserts nothing and writes no log when revoked; allowed path syncs and logs", async () => {
    const bad = makeService("revoked");
    await expect(bad.service.syncCatalog(TOKEN, "SELLER")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(client.metaUpsertCatalogItem).not.toHaveBeenCalled();
    expect(bad.tx.metaCatalogSyncLog.create).not.toHaveBeenCalled();

    const good = makeService("seller");
    await expect(good.service.syncCatalog(TOKEN, "SELLER")).resolves.toMatchObject({ total: 1, succeeded: 1, failed: 0 });
    expect(client.metaUpsertCatalogItem).toHaveBeenCalledTimes(1);
    expect(good.tx.metaCatalogSyncLog.create).toHaveBeenCalled();
  });
});

describe("Meta Ads admin writes refuse a removed PLATFORM_MANAGE permission", () => {
  it("adminReview writes nothing when the permission was removed; allowed path reviews", async () => {
    const bad = makeService("adminNoPerm");
    await expect(bad.service.adminReview(TOKEN, "campaign-1", { decision: "APPROVED" } as never)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(bad.tx.metaAdCampaign.update).not.toHaveBeenCalled();

    const good = makeService("admin");
    await expect(good.service.adminReview(TOKEN, "campaign-1", { decision: "APPROVED" } as never)).resolves.toMatchObject({
      campaign: { id: "campaign-1" },
    });
    expect(good.tx.metaAdCampaign.update).toHaveBeenCalled();
  });

  it("adminSetStatus never reaches Meta when the permission was removed; allowed path sets status", async () => {
    const bad = makeService("adminNoPerm");
    await expect(bad.service.adminSetStatus(TOKEN, "campaign-1", "PAUSED")).rejects.toBeInstanceOf(ForbiddenException);
    expect(client.metaSetCampaignStatus).not.toHaveBeenCalled();
    expect(bad.tx.metaAdCampaign.update).not.toHaveBeenCalled();

    const good = makeService("admin");
    await expect(good.service.adminSetStatus(TOKEN, "campaign-1", "PAUSED")).resolves.toMatchObject({
      campaign: { id: "campaign-1" },
    });
    expect(client.metaSetCampaignStatus).toHaveBeenCalledTimes(1);
    expect(good.tx.metaAdCampaign.update).toHaveBeenCalled();
  });
});

describe("Meta OAuth callback re-checks the starting user (no session exists)", () => {
  const stateRow = { id: "state-1", ownerType: "SELLER", sellerId: "seller-1", userId: "seller-user-1" };

  it("refuses the token exchange when the seller was suspended during the round-trip", async () => {
    const { service, prisma } = makeService("seller", {
      metaOAuthState: {
        findFirst: jest.fn(async () => stateRow),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      user: {
        findUnique: jest.fn(async () => ({
          id: "seller-user-1",
          role: "SELLER",
          isActive: true,
          isSuperAdmin: false,
          adminPermissions: [],
          sellerProfile: { id: "seller-1", status: "SUSPENDED" },
        })),
      },
    });
    await expect(service.handleOAuthCallback({ code: "code", state: "state" })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(client.metaExchangeCode).not.toHaveBeenCalled();
    expect((prisma as never as { metaAdAccount: { create: jest.Mock } }).metaAdAccount.create).not.toHaveBeenCalled();
  });

  it("allowed path exchanges the code and connects the seller account", async () => {
    const { service, prisma } = makeService("seller", {
      metaOAuthState: {
        findFirst: jest.fn(async () => stateRow),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      user: {
        findUnique: jest.fn(async () => ({
          id: "seller-user-1",
          role: "SELLER",
          isActive: true,
          isSuperAdmin: false,
          adminPermissions: [],
          sellerProfile: { id: "seller-1", status: "APPROVED" },
        })),
      },
    });
    // No existing account for the discovered ad account.
    (prisma as never as { metaAdAccount: { findFirst: jest.Mock } }).metaAdAccount.findFirst = jest.fn(async () => null);
    await expect(service.handleOAuthCallback({ code: "code", state: "state" })).resolves.toMatchObject({
      ownerType: "SELLER",
      adAccountRef: "act_123",
    });
    expect(client.metaExchangeCode).toHaveBeenCalledTimes(1);
    expect((prisma as never as { metaAdAccount: { create: jest.Mock } }).metaAdAccount.create).toHaveBeenCalled();
  });
});
