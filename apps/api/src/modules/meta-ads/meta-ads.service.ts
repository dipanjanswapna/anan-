import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { publicMediaUrl } from "../sellers/media-url";
import type { CreateMetaCampaignDto, ReviewMetaCampaignDto, UpdateMetaAccountDto, UpdateMetaCampaignDto } from "./dto/meta-ads.dto";
import {
  decryptMetaCredentials,
  encryptMetaCredentials,
  isValidAdAccountRef,
  metaAppConfig,
  metaCreateCampaignTree,
  metaDeleteCampaign,
  metaErrorMessage,
  metaListAdAccounts,
  metaListPages,
  metaOAuthAuthorizeUrl,
  metaProbe,
  metaSetCampaignStatus,
  metaSetCampaignLifetimeCap,
  metaTokenExpiry,
  metaUpsertCatalogItem,
  normalizeAdAccountRef,
  type MetaInsightRow,
} from "./meta-client";

/**
 * Anan Meta Ads Center.
 *
 * Three rules keep money and access apart:
 * 1. A seller connects THEIR OWN Meta token and ad account. Campaigns created
 *    for that seller always push with that seller's token, so Meta charges
 *    the seller's ad account. The company identity is a separate row owned
 *    by ADMins only, with its own token from server env.
 * 2. The local campaign row is the source of truth for approval. A seller
 *    campaign stays PENDING until an Admin approves it; Meta ids are written
 *    only after a successful push, and the campaign is created PAUSED at
 *    Meta. Activation is a separate explicit step.
 * 3. Tokens live only in an AES-256-GCM blob. Views expose field names and
 *    a masked hint, never the token itself.
 */

type SellerRow = { id: string; userId: string; storeName: string };

// Token expiry alert window: warn once when a token ends within 7 days.
export const TOKEN_EXPIRY_WARN_DAYS = 7;

export type MetaTokenStatus = "OK" | "EXPIRING_SOON" | "EXPIRED" | "UNKNOWN";

/** Derived token health from a stored expiry. UNKNOWN = Meta reports none. */
export function tokenStatusFor(tokenExpiresAt: Date | null | undefined, now: Date = new Date()): MetaTokenStatus {
  if (!tokenExpiresAt) return "UNKNOWN";
  const ms = tokenExpiresAt.getTime() - now.getTime();
  if (ms <= 0) return "EXPIRED";
  if (ms <= TOKEN_EXPIRY_WARN_DAYS * 24 * 3600 * 1000) return "EXPIRING_SOON";
  return "OK";
}

function takaLabel(paisa: bigint | null | undefined): string {
  if (paisa == null) return "—";
  return `৳${(Number(paisa) / 100).toLocaleString("en-BD")}`;
}

// Spend-cap percent used for the UI progress bar; null when no cap.
export function spendCapPercent(spendPaisa: bigint, capPaisa: bigint | null | undefined): number | null {
  if (!capPaisa || capPaisa <= 0n) return null;
  const pct = Number((spendPaisa * 10000n) / capPaisa) / 100;
  return Number.isFinite(pct) ? Math.min(999, Math.round(pct * 10) / 10) : null;
}

// Early-warning line: warn the owner once spend crosses 80% of the cap.
export const SPEND_CAP_WARN_PERCENT = 80;

// ROAS = purchase value / spend. null when either side has no data yet.
export function roasOf(spendPaisa: bigint | null | undefined, purchaseValuePaisa: bigint | null | undefined): number | null {
  if (!spendPaisa || spendPaisa <= 0n || !purchaseValuePaisa || purchaseValuePaisa <= 0n) return null;
  const ratio = Number(purchaseValuePaisa) / Number(spendPaisa);
  return Number.isFinite(ratio) ? Math.round(ratio * 100) / 100 : null;
}

// True when spend has crossed the warn line for this cap (and not yet at it).
export function spendCapWarnDue(spendPaisa: bigint | null | undefined, capPaisa: bigint | null | undefined): boolean {
  if (!capPaisa || capPaisa <= 0n || spendPaisa == null) return false;
  const threshold = (capPaisa * BigInt(SPEND_CAP_WARN_PERCENT)) / 100n;
  return spendPaisa >= threshold && spendPaisa < capPaisa;
}

// Sync failures that should trigger one alert for the owner.
export const SYNC_FAIL_ALERT_THRESHOLD = 3;

// Alert exactly once when the consecutive failure count crosses the line.
// A crossing test (not "count equals") keeps the alert alive if a race or a
// missed write pushes the count past the threshold without firing it.
export function syncFailAlertDue(prevCount: number | null | undefined, nextCount: number): boolean {
  const prev = prevCount ?? 0;
  return prev < SYNC_FAIL_ALERT_THRESHOLD && nextCount >= SYNC_FAIL_ALERT_THRESHOLD;
}

function clampAge(value?: number | null): number | null {
  if (value == null) return null;
  const n = Math.trunc(value);
  return n >= 13 && n <= 65 ? n : null;
}

function accountView(row: {
  id: string;
  ownerType: string;
  sellerId: string | null;
  label: string;
  adAccountRef: string;
  pageId: string | null;
  pageName: string | null;
  instagramAccountId: string | null;
  displayName: string | null;
  catalogId: string | null;
  encryptedFields: string;
  isActive: boolean;
  isDefault: boolean;
  connectionStatus: string;
  lastTestedAt: Date | null;
  lastTestError: string | null;
  discoveredPages: unknown;
  tokenExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  const fields = row.encryptedFields ? row.encryptedFields.split(",").filter(Boolean) : [];
  return {
    id: row.id,
    ownerType: row.ownerType,
    sellerId: row.sellerId,
    label: row.label,
    adAccountRef: row.adAccountRef,
    pageId: row.pageId,
    pageName: row.pageName,
    instagramAccountId: row.instagramAccountId,
    displayName: row.displayName,
    catalogId: row.catalogId,
    isActive: row.isActive,
    isDefault: row.isDefault,
    connectionStatus: row.connectionStatus,
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    lastTestError: row.lastTestError,
    hasCredentials: fields.length > 0,
    configuredFields: fields,
    tokenExpiresAt: row.tokenExpiresAt?.toISOString() ?? null,
    tokenStatus: tokenStatusFor(row.tokenExpiresAt),
    tokenExpiryAlertedAt: (row as { tokenExpiryAlertedAt?: Date | null }).tokenExpiryAlertedAt?.toISOString() ?? null,
    discoveredPages: Array.isArray(row.discoveredPages) ? row.discoveredPages : [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function campaignView(row: {
  id: string;
  ownerType: string;
  sellerId: string | null;
  accountId: string;
  adAccountRef: string;
  productId: string | null;
  name: string;
  objective: string;
  dailyBudgetPaisa: bigint | null;
  lifetimeBudgetPaisa: bigint | null;
  spendCapPaisa?: bigint | null;
  lastSpendPaisa?: bigint;
  capPausedAt?: Date | null;
  capWarnedAt?: Date | null;
  syncFailCount?: number;
  lastPurchaseValuePaisa?: bigint;
  currency: string;
  headline: string | null;
  primaryText: string;
  description: string | null;
  destinationUrl: string | null;
  imageUrl: string | null;
  ageMin: number | null;
  metaCampaignId: string | null;
  metaAdSetId: string | null;
  metaCreativeId: string | null;
  metaAdId: string | null;
  status: string;
  approvalStatus: string;
  reviewNote: string | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  lastSyncAt: Date | null;
  lastSyncError: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  seller?: { storeName: string } | null;
  product?: { nameEn: string; slug: string } | null;
  account?: { label: string; adAccountRef: string; pageId: string | null; pageName: string | null } | null;
}) {
  return {
    id: row.id,
    ownerType: row.ownerType,
    sellerId: row.sellerId,
    accountId: row.accountId,
    adAccountRef: row.adAccountRef,
    productId: row.productId,
    productName: row.product?.nameEn ?? null,
    name: row.name,
    objective: row.objective,
    dailyBudgetPaisa: row.dailyBudgetPaisa?.toString() ?? null,
    lifetimeBudgetPaisa: row.lifetimeBudgetPaisa?.toString() ?? null,
    spendCapPaisa: row.spendCapPaisa?.toString() ?? null,
    lastSpendPaisa: (row.lastSpendPaisa ?? 0n).toString(),
    spendCapPercent: spendCapPercent(row.lastSpendPaisa ?? 0n, row.spendCapPaisa ?? null),
    capPausedAt: row.capPausedAt?.toISOString() ?? null,
    capWarnedAt: row.capWarnedAt?.toISOString() ?? null,
    syncFailCount: row.syncFailCount ?? 0,
    lastPurchaseValuePaisa: (row.lastPurchaseValuePaisa ?? 0n).toString(),
    roas: roasOf(row.lastSpendPaisa ?? 0n, row.lastPurchaseValuePaisa ?? 0n),
    currency: row.currency,
    headline: row.headline,
    primaryText: row.primaryText,
    description: row.description,
    destinationUrl: row.destinationUrl,
    imageUrl: row.imageUrl,
    ageMin: row.ageMin,
    metaCampaignId: row.metaCampaignId,
    metaAdSetId: row.metaAdSetId,
    metaCreativeId: row.metaCreativeId,
    metaAdId: row.metaAdId,
    status: row.status,
    approvalStatus: row.approvalStatus,
    reviewNote: row.reviewNote,
    reviewedByUserId: row.reviewedByUserId,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
    lastSyncError: row.lastSyncError,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    storeName: row.seller?.storeName ?? null,
    accountLabel: row.account?.label || row.account?.adAccountRef || null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class MetaAdsService {
  private readonly logger = new Logger(MetaAdsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly conversions?: { queuePurchaseEvent: (input: { sellerOrderId: string; orderId: string; amountPaisa: bigint; currency: string; productIds: string[] }) => Promise<unknown> },
  ) {}

  // ------------------------------------------------------------- sessions

  private tokenHash(authorization?: string): string {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("A valid session is required.");
    return createHash("sha256").update(match[1]).digest("hex");
  }

  private async sellerContext(authorization?: string): Promise<{ userId: string; seller: SellerRow }> {
    const tokenHash = this.tokenHash(authorization);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { role: "SELLER", isActive: true, sellerProfile: { is: { status: "APPROVED" } } },
      },
      select: { id: true, userId: true, user: { select: { sellerProfile: { select: { id: true, userId: true, storeName: true } } } } },
    });
    if (!session?.user.sellerProfile) throw new UnauthorizedException("An approved seller session is required.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { userId: session.userId, seller: session.user.sellerProfile as SellerRow };
  }

  private async staffContext(authorization?: string): Promise<{ userId: string }> {
    const tokenHash = this.tokenHash(authorization);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } },
      },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("An administrator session is required.");
    if (session.user.role !== "ADMIN") {
      const granted = await this.prisma.adminPermission.findUnique({
        where: { userId_permission: { userId: session.userId, permission: "PLATFORM_WRITE" } },
        select: { id: true },
      });
      if (!granted) throw new ForbiddenException("You do not have permission to manage Meta Ads.");
    }
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { userId: session.userId };
  }

  /** Public-safe capability summary for the storefront and help pages. */
  async publicStatus() {
    const cfg = metaAppConfig();
    const [companyReady, activeCampaigns] = await Promise.all([
      this.prisma.metaAdAccount.count({ where: { ownerType: "COMPANY", isActive: true, credentialsEncrypted: { not: "" } } }),
      this.prisma.metaAdCampaign.count({ where: { status: "ACTIVE", deletedAt: null } }),
    ]);
    return {
      pixelConfigured: Boolean(cfg.pixelId),
      oauthConfigured: cfg.oauthEnabled,
      companyAccountConfigured: companyReady > 0 || Boolean(cfg.companyAccessToken),
      sellerConnectEnabled: true,
      activeCampaignCount: activeCampaigns,
    };
  }

  // ------------------------------------------------------- seller accounts

  private credentialsOf(row: { credentialsEncrypted: string } | null): Record<string, string> {
    if (!row?.credentialsEncrypted) return {};
    try {
      return decryptMetaCredentials(row.credentialsEncrypted);
    } catch {
      return {};
    }
  }

  private async resolveSellerAccountInput(seller: SellerRow, input: { adAccountRef: string; accessToken: string; pageAccessToken?: string; pageId?: string; instagramAccountId?: string; label?: string; catalogId?: string }) {
    const ref = normalizeAdAccountRef(input.adAccountRef);
    if (!isValidAdAccountRef(ref)) throw new BadRequestException("Enter a valid Meta ad account ID, for example act_123456789.");

    // A token can only be tested against the account it claims. The probe
    // proves the token works and reads the account name/currency; Meta
    // returns an error for any account the token cannot access.
    let probe: Awaited<ReturnType<typeof metaProbe>>;
    try {
      probe = await metaProbe(input.accessToken, ref);
    } catch (error) {
      throw new BadRequestException(metaErrorMessage(error, input.accessToken));
    }
    if (!probe.account) {
      throw new BadRequestException("Meta did not return that ad account. Check the access token and the account ID.");
    }

    let discoveredPages: unknown[] = [];
    let pageName: string | null = null;
    let pageToken = (input.pageAccessToken ?? "").trim();
    const chosenPageId = (input.pageId ?? "").trim() || null;
    try {
      const pages = await metaListPages(input.accessToken);
      discoveredPages = pages.map((p) => ({ id: p.id, name: p.name ?? p.id, hasPageToken: Boolean(p.accessToken) }));
      if (chosenPageId) {
        const chosen = pages.find((p) => p.id === chosenPageId);
        pageName = chosen?.name ?? null;
        if (!pageToken) pageToken = chosen?.accessToken ?? "";
      } else if (pages.length === 1) {
        pageName = pages[0].name ?? null;
      }
    } catch {
      discoveredPages = [];
    }

    const creds: Record<string, string> = { accessToken: input.accessToken.trim() };
    if (pageToken) creds.pageAccessToken = pageToken.slice(0, 2000);
    const { encrypted, fields } = encryptMetaCredentials(creds);
    return {
      ref,
      encrypted,
      fields,
      displayName: probe.account.name ?? null,
      currency: probe.account.currency ?? null,
      pageId: chosenPageId,
      pageName,
      instagramAccountId: (input.instagramAccountId ?? "").trim() || null,
      catalogId: (input.catalogId ?? "").trim() || null,
      label: (input.label ?? "").trim().slice(0, 80),
      discoveredPages,
    };
  }

  async connectSellerAccount(authorization: string | undefined, input: { adAccountRef: string; accessToken: string; pageAccessToken?: string; pageId?: string; instagramAccountId?: string; label?: string; catalogId?: string }) {
    const { seller } = await this.sellerContext(authorization);
    const resolved = await this.resolveSellerAccountInput(seller, input);
    const existing = await this.prisma.metaAdAccount.findFirst({
      where: { sellerId: seller.id, adAccountRef: resolved.ref },
    });
    const data = {
      label: resolved.label || existing?.label || seller.storeName,
      pageId: resolved.pageId ?? existing?.pageId ?? null,
      pageName: resolved.pageName ?? existing?.pageName ?? null,
      instagramAccountId: resolved.instagramAccountId ?? existing?.instagramAccountId ?? null,
      displayName: resolved.displayName ?? existing?.displayName ?? null,
      catalogId: resolved.catalogId ?? existing?.catalogId ?? null,
      credentialsEncrypted: resolved.encrypted,
      encryptedFields: resolved.fields.join(","),
      isActive: true,
      connectionStatus: "CONNECTED" as const,
      lastTestedAt: new Date(),
      lastTestError: null,
      discoveredPages: resolved.discoveredPages as never,
    };
    const row = existing
      ? await this.prisma.metaAdAccount.update({ where: { id: existing.id }, data })
      : await this.prisma.metaAdAccount.create({
          data: { ownerType: "SELLER", sellerId: seller.id, adAccountRef: resolved.ref, isDefault: false, ...data },
        });
    // Learn when this token ends so the expiry alert can warn in time.
    await this.refreshTokenExpiry(row.id);
    // First connected account becomes the seller's default.
    const count = await this.prisma.metaAdAccount.count({ where: { sellerId: seller.id, isActive: true, id: { not: row.id } } });
    if (count === 0 && !row.isDefault) {
      const updated = await this.prisma.metaAdAccount.update({ where: { id: row.id }, data: { isDefault: true } });
      return { account: accountView(updated), message: "Meta ad account connected. Campaigns for your store will charge this account." };
    }
    return { account: accountView(row), message: "Meta ad account connected. Campaigns for your store will charge this account." };
  }

  async listSellerAccounts(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const rows = await this.prisma.metaAdAccount.findMany({
      where: { sellerId: seller.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
    const cfg = metaAppConfig();
    return {
      accounts: rows.map(accountView),
      oauthEnabled: cfg.oauthEnabled,
      graphVersion: cfg.graphVersion,
    };
  }

  async discoverSeller(authorization: string | undefined, input: { accessToken: string }) {
    await this.sellerContext(authorization);
    const token = String(input.accessToken ?? "").trim();
    if (!token) throw new BadRequestException("Enter a Meta access token first.");
    try {
      const [adAccounts, pages] = await Promise.all([metaListAdAccounts(token), metaListPages(token)]);
      return {
        adAccounts,
        pages: pages.map((p) => ({ id: p.id, name: p.name ?? p.id, instagramAccountId: p.instagramAccountId ?? null, hasPageToken: Boolean(p.accessToken) })),
      };
    } catch (error) {
      throw new BadRequestException(metaErrorMessage(error, token));
    }
  }

  async testSellerAccount(authorization: string | undefined, accountId: string) {
    const { seller } = await this.sellerContext(authorization);
    const row = await this.prisma.metaAdAccount.findFirst({ where: { id: accountId, sellerId: seller.id } });
    if (!row) throw new NotFoundException("Meta ad account not found.");
    const creds = this.credentialsOf(row);
    const token = creds.accessToken ?? "";
    if (!token) throw new BadRequestException("No saved Meta token for this account. Connect it again.");
    const now = new Date();
    try {
      const probe = await metaProbe(token, row.adAccountRef);
      const updated = await this.prisma.metaAdAccount.update({
        where: { id: row.id },
        data: {
          connectionStatus: "CONNECTED",
          lastTestedAt: now,
          lastTestError: null,
          displayName: probe.account?.name ?? row.displayName,
          pageName: row.pageName,
        },
      });
      await this.refreshTokenExpiry(row.id);
      const fresh = await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: row.id } });
      return { account: accountView(fresh), message: "Meta connection works." };
    } catch (error) {
      const message = metaErrorMessage(error, token);
      await this.prisma.metaAdAccount.update({
        where: { id: row.id },
        data: { connectionStatus: "FAILED", lastTestedAt: now, lastTestError: message },
      });
      throw new ServiceUnavailableException(`Meta test failed: ${message}`);
    }
  }

  async updateSellerAccount(authorization: string | undefined, accountId: string, input: UpdateMetaAccountDto) {
    const { seller } = await this.sellerContext(authorization);
    const row = await this.prisma.metaAdAccount.findFirst({ where: { id: accountId, sellerId: seller.id } });
    if (!row) throw new NotFoundException("Meta ad account not found.");
    const creds = this.credentialsOf(row);
    if (input.pageAccessToken?.trim()) creds.pageAccessToken = input.pageAccessToken.trim().slice(0, 2000);
    const { encrypted, fields } = encryptMetaCredentials(creds);
    const data: Record<string, unknown> = {
      credentialsEncrypted: encrypted,
      encryptedFields: fields.join(","),
      ...(input.pageId !== undefined ? { pageId: input.pageId || null } : {}),
      ...(input.label !== undefined ? { label: input.label.slice(0, 80) } : {}),
      ...(input.catalogId !== undefined ? { catalogId: input.catalogId || null } : {}),
    };
    if (input.isDefault) {
      await this.prisma.$transaction([
        this.prisma.metaAdAccount.updateMany({ where: { sellerId: seller.id, isDefault: true }, data: { isDefault: false } }),
        this.prisma.metaAdAccount.update({ where: { id: row.id }, data: { ...data, isDefault: true } }),
      ]);
      const updated = await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: row.id } });
      return { account: accountView(updated) };
    }
    const updated = await this.prisma.metaAdAccount.update({ where: { id: row.id }, data: data as never });
    return { account: accountView(updated) };
  }

  async disconnectSellerAccount(authorization: string | undefined, accountId: string) {
    const { seller } = await this.sellerContext(authorization);
    const row = await this.prisma.metaAdAccount.findFirst({ where: { id: accountId, sellerId: seller.id } });
    if (!row) throw new NotFoundException("Meta ad account not found.");
    await this.prisma.metaAdAccount.update({
      where: { id: row.id },
      data: { isActive: false, isDefault: false, credentialsEncrypted: "", encryptedFields: "", connectionStatus: "UNTESTED", lastTestError: null },
    });
    // Keep another of the seller's accounts working as the default.
    const next = await this.prisma.metaAdAccount.findFirst({ where: { sellerId: seller.id, isActive: true, credentialsEncrypted: { not: "" } }, orderBy: { createdAt: "asc" } });
    if (next) await this.prisma.metaAdAccount.update({ where: { id: next.id }, data: { isDefault: true } });
    return { message: "Meta account disconnected. Saved tokens were removed." };
  }

  // ------------------------------------------------------- company account

  private companyToken(catalogFromEnv = false): { accessToken: string; pageAccessToken: string; pageId: string } {
    const cfg = metaAppConfig();
    void catalogFromEnv;
    return {
      accessToken: cfg.companyAccessToken,
      pageAccessToken: cfg.companyPageAccessToken,
      pageId: cfg.companyPageId,
    };
  }

  /** The single COMPANY account row, created from env on first use. */
  private async companyAccountRecord() {
    const cfg = metaAppConfig();
    const existing = await this.prisma.metaAdAccount.findFirst({
      where: { ownerType: "COMPANY" },
      orderBy: { createdAt: "asc" },
    });
    if (existing) return existing;
    if (!cfg.companyAccessToken || !cfg.companyAdAccountRef) return null;
    const { encrypted, fields } = encryptMetaCredentials({
      accessToken: cfg.companyAccessToken,
      ...(cfg.companyPageAccessToken ? { pageAccessToken: cfg.companyPageAccessToken } : {}),
    });
    return this.prisma.metaAdAccount.create({
      data: {
        ownerType: "COMPANY",
        sellerId: null,
        label: "ANAN Company",
        adAccountRef: cfg.companyAdAccountRef,
        pageId: cfg.companyPageId || null,
        catalogId: (process.env.META_COMPANY_CATALOG_ID || "").trim() || null,
        credentialsEncrypted: encrypted,
        encryptedFields: fields.join(","),
        isActive: true,
        isDefault: true,
        connectionStatus: "UNTESTED",
      },
    });
  }

  async companyAccount(authorization?: string) {
    await this.staffContext(authorization);
    const row = await this.companyAccountRecord();
    const cfg = metaAppConfig();
    return {
      account: row ? accountView(row) : null,
      envConfigured: { accessToken: Boolean(cfg.companyAccessToken), adAccountRef: Boolean(cfg.companyAdAccountRef), pageId: Boolean(cfg.companyPageId) },
      pixelId: cfg.pixelId || null,
      oauthEnabled: cfg.oauthEnabled,
    };
  }

  async connectCompanyAccount(authorization: string | undefined, input: { adAccountRef: string; accessToken: string; pageAccessToken?: string; pageId?: string; label?: string; catalogId?: string }) {
    const { userId } = await this.staffContext(authorization);
    void userId;
    const ref = normalizeAdAccountRef(input.adAccountRef);
    if (!isValidAdAccountRef(ref)) throw new BadRequestException("Enter a valid Meta ad account ID, for example act_123456789.");
    let probe: Awaited<ReturnType<typeof metaProbe>>;
    try {
      probe = await metaProbe(input.accessToken, ref);
    } catch (error) {
      throw new BadRequestException(metaErrorMessage(error, input.accessToken));
    }
    if (!probe.account) throw new BadRequestException("Meta did not return that ad account. Check the token and account ID.");
    const creds: Record<string, string> = { accessToken: input.accessToken.trim() };
    if (input.pageAccessToken?.trim()) creds.pageAccessToken = input.pageAccessToken.trim().slice(0, 2000);
    const { encrypted, fields } = encryptMetaCredentials(creds);
    const existing = await this.prisma.metaAdAccount.findFirst({ where: { ownerType: "COMPANY", adAccountRef: ref } });
    const data = {
      label: (input.label ?? "").trim().slice(0, 80) || "ANAN Company",
      pageId: (input.pageId ?? "").trim() || null,
      catalogId: (input.catalogId ?? "").trim() || null,
      displayName: probe.account.name ?? null,
      credentialsEncrypted: encrypted,
      encryptedFields: fields.join(","),
      isActive: true,
      isDefault: true,
      connectionStatus: "CONNECTED" as const,
      lastTestedAt: new Date(),
      lastTestError: null,
    };
    const row = existing
      ? await this.prisma.metaAdAccount.update({ where: { id: existing.id }, data })
      : await this.prisma.metaAdAccount.create({ data: { ownerType: "COMPANY", sellerId: null, adAccountRef: ref, ...data } });
    await this.refreshTokenExpiry(row.id);
    const fresh = await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: row.id } });
    return { account: accountView(fresh), message: "ANAN company Meta account saved. Company campaigns will charge this account." };
  }

  async testCompanyAccount(authorization?: string) {
    await this.staffContext(authorization);
    const row = await this.companyAccountRecord();
    if (!row) throw new BadRequestException("No company Meta account yet. Connect one first.");
    const creds = this.credentialsOf(row);
    const token = creds.accessToken || this.companyToken().accessToken;
    if (!token) throw new BadRequestException("No saved company Meta token. Connect the account again.");
    const now = new Date();
    try {
      await metaProbe(token, row.adAccountRef);
      const updated = await this.prisma.metaAdAccount.update({ where: { id: row.id }, data: { connectionStatus: "CONNECTED", lastTestedAt: now, lastTestError: null } });
      await this.refreshTokenExpiry(row.id);
      const fresh = await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: row.id } });
      return { account: accountView(fresh), message: "Company Meta connection works." };
    } catch (error) {
      const message = metaErrorMessage(error, token);
      await this.prisma.metaAdAccount.update({ where: { id: row.id }, data: { connectionStatus: "FAILED", lastTestedAt: now, lastTestError: message } });
      throw new ServiceUnavailableException(`Meta test failed: ${message}`);
    }
  }

  // ------------------------------------------------------------- campaigns

  private async accountForCampaign(identity: { ownerType: "SELLER" | "COMPANY"; seller?: SellerRow | null; accountId?: string }) {
    if (identity.ownerType === "COMPANY") {
      // The admin UI sends the sentinel accountId "company" for the single
      // COMPANY row; treat it like an omitted accountId instead of a DB id.
      const wantedId = identity.accountId && identity.accountId !== "company" ? identity.accountId : undefined;
      const row = wantedId
        ? await this.prisma.metaAdAccount.findFirst({ where: { id: wantedId, ownerType: "COMPANY", isActive: true } })
        : await this.companyAccountRecord();
      if (!row) throw new NotFoundException("The ANAN company Meta account is not connected yet.");
      return row;
    }
    const seller = identity.seller!;
    const row = identity.accountId
      ? await this.prisma.metaAdAccount.findFirst({ where: { id: identity.accountId, sellerId: seller.id, isActive: true } })
      : await this.prisma.metaAdAccount.findFirst({ where: { sellerId: seller.id, isActive: true, isDefault: true } })
        ?? await this.prisma.metaAdAccount.findFirst({ where: { sellerId: seller.id, isActive: true }, orderBy: { createdAt: "asc" } });
    if (!row) throw new BadRequestException("Connect your Meta ad account first, then create a campaign.");
    return row;
  }

  private tokensFor(row: { credentialsEncrypted: string; pageId: string | null }) {
    const creds = this.credentialsOf(row);
    if (!creds.accessToken) {
      const env = this.companyToken();
      if (env.accessToken && row.pageId === null) return { accessToken: env.accessToken, pageAccessToken: undefined as string | undefined, pageId: row.pageId };
    }
    return { accessToken: creds.accessToken ?? "", pageAccessToken: creds.pageAccessToken, pageId: row.pageId };
  }

  private async productForCampaign(ownerType: "SELLER" | "COMPANY", seller: SellerRow | null, productId?: string) {
    if (!productId) return null;
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { images: { orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true } } },
    });
    if (!product) throw new NotFoundException("Product not found.");
    if (ownerType === "SELLER") {
      if (!seller || product.sellerId !== seller.id) throw new ForbiddenException("You can only advertise your own products.");
      if (product.status !== "APPROVED") throw new BadRequestException("Only an approved, live product can be advertised.");
    }
    return product;
  }

  async createCampaign(authorization: string | undefined, input: CreateMetaCampaignDto, ownerType: "SELLER" | "COMPANY") {
    const identity = ownerType === "SELLER" ? await this.sellerContext(authorization) : await this.staffContext(authorization);
    const seller = ownerType === "SELLER" ? (identity as unknown as { seller: SellerRow }).seller : null;
    const userId = identity.userId;
    const account = await this.accountForCampaign({ ownerType, seller, accountId: input.accountId });
    const product = await this.productForCampaign(ownerType, seller, input.productId);
    const siteBase = (process.env.ANAN_PUBLIC_WEB_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://anan.com").replace(/\/$/, "");
    const destinationUrl = (input.destinationUrl ?? "").trim() || (product ? `${siteBase}/products/${product.slug}` : seller ? `${siteBase}/stores/${seller.id}` : siteBase);
    const imageUrl = (input.imageUrl ?? "").trim() || (product?.images?.[0] ? publicMediaUrl(product.images[0].storageKey) : null);
    const { accessToken } = this.tokensFor(account);
    if (!accessToken) throw new BadRequestException("No Meta token saved for this account. Connect the account first.");

    const row = await this.prisma.metaAdCampaign.create({
      data: {
        ownerType,
        sellerId: seller?.id ?? null,
        accountId: account.id,
        adAccountRef: account.adAccountRef,
        productId: product?.id ?? null,
        name: input.name.trim().slice(0, 200),
        objective: input.objective || "OUTCOME_SALES",
        dailyBudgetPaisa: input.dailyBudgetPaisa != null ? BigInt(input.dailyBudgetPaisa) : null,
        lifetimeBudgetPaisa: input.lifetimeBudgetPaisa != null ? BigInt(input.lifetimeBudgetPaisa) : null,
        spendCapPaisa: input.spendCapPaisa != null && input.spendCapPaisa! > 0 ? BigInt(input.spendCapPaisa!) : null,
        currency: (input.currency ?? "BDT").toUpperCase().slice(0, 10),
        headline: (input.headline ?? "").trim().slice(0, 255) || null,
        primaryText: input.primaryText.trim().slice(0, 5000),
        description: (input.description ?? "").trim().slice(0, 1000) || null,
        destinationUrl,
        imageUrl,
        ageMin: clampAge(input.ageMin),
        status: "DRAFT",
        approvalStatus: ownerType === "COMPANY" ? "APPROVED" : "PENDING",
        createdByUserId: userId,
      },
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });

    // Push to Meta right away so the seller sees a real, paused campaign in
    // their Ads Manager. Company campaigns are pre-approved. A seller push
    // failure keeps the local row as DRAFT with the error recorded.
    try {
      const pushed = await this.pushToMeta(row.id, account);
      return { campaign: campaignView(pushed), message: "Campaign created at Meta in PAUSED state. Activate it when you are ready." };
    } catch (error) {
      const message = metaErrorMessage(error, accessToken);
      const updated = await this.prisma.metaAdCampaign.findUniqueOrThrow({ where: { id: row.id }, include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } } });
      return {
        campaign: campaignView({ ...updated, lastSyncError: message }),
        message: `Saved as a draft. Meta push failed: ${message}`,
      };
    }
  }

  private async pushToMeta(campaignId: string, account?: { id: string; adAccountRef: string; credentialsEncrypted: string; pageId: string | null }) {
    const campaign = await this.prisma.metaAdCampaign.findUniqueOrThrow({
      where: { id: campaignId },
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    const acc = account ?? (await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: campaign.accountId } }));
    const { accessToken, pageAccessToken, pageId } = this.tokensFor(acc);
    if (!accessToken) throw new BadRequestException("No Meta token saved for this account. Connect the account first.");
    if (!pageId) throw new BadRequestException("Connect a Facebook Page first. Meta needs a Page to publish the ad creative.");
    if (campaign.metaCampaignId) {
      return campaign;
    }
    const tree = await metaCreateCampaignTree(accessToken, {
      adAccountRef: campaign.adAccountRef,
      name: campaign.name,
      objective: campaign.objective,
      dailyBudgetPaisa: campaign.dailyBudgetPaisa,
      lifetimeBudgetPaisa: campaign.lifetimeBudgetPaisa,
      spendCapPaisa: campaign.spendCapPaisa,
      currency: campaign.currency,
      headline: campaign.headline,
      primaryText: campaign.primaryText,
      description: campaign.description,
      destinationUrl: campaign.destinationUrl,
      imageUrl: campaign.imageUrl,
      pageId,
      pageAccessToken,
      ageMin: campaign.ageMin,
      catalogProductId: campaign.productId,
    });
    return this.prisma.metaAdCampaign.update({
      where: { id: campaign.id },
      data: {
        metaCampaignId: tree.metaCampaignId,
        metaAdSetId: tree.metaAdSetId,
        metaCreativeId: tree.metaCreativeId,
        metaAdId: tree.metaAdId,
        status: "PAUSED",
        lastSyncAt: new Date(),
        lastSyncError: null,
      },
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
  }

  async listSellerCampaigns(authorization?: string, query: { status?: string; approvalStatus?: string } = {}) {
    const { seller } = await this.sellerContext(authorization);
    const rows = await this.prisma.metaAdCampaign.findMany({
      where: {
        sellerId: seller.id,
        deletedAt: null,
        ...(query.status ? { status: query.status as never } : {}),
        ...(query.approvalStatus ? { approvalStatus: query.approvalStatus as never } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    return { campaigns: rows.map(campaignView) };
  }

  async sellerProducts(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const rows = await this.prisma.product.findMany({
      where: { sellerId: seller.id, status: "APPROVED", visibility: "PUBLIC" },
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: { id: true, nameEn: true, slug: true, pricePaisa: true, stockOnHand: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true } } },
    });
    const siteBase = (process.env.ANAN_PUBLIC_WEB_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://anan.com").replace(/\/$/, "");
    return {
      products: rows.map((p) => ({
        id: p.id,
        name: p.nameEn,
        slug: p.slug,
        pricePaisa: p.pricePaisa.toString(),
        stockOnHand: p.stockOnHand,
        url: `${siteBase}/products/${p.slug}`,
        imageUrl: p.images[0] ? publicMediaUrl(p.images[0].storageKey) : null,
      })),
    };
  }

  private async sellerCampaign(authorization: string | undefined, campaignId: string) {
    const { seller } = await this.sellerContext(authorization);
    const row = await this.prisma.metaAdCampaign.findFirst({
      where: { id: campaignId, sellerId: seller.id, deletedAt: null },
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    if (!row) throw new NotFoundException("Campaign not found.");
    return row;
  }

  async updateSellerCampaign(authorization: string | undefined, campaignId: string, input: UpdateMetaCampaignDto) {
    const row = await this.sellerCampaign(authorization, campaignId);
    if (row.approvalStatus === "APPROVED" && row.metaCampaignId && row.status !== "DRAFT") {
      throw new ConflictException("This campaign is already live at Meta. Pause it before editing.");
    }
    const data: Record<string, unknown> = {};
    if (input.name !== undefined) data.name = input.name.trim().slice(0, 200);
    if (input.objective !== undefined) data.objective = input.objective;
    if (input.dailyBudgetPaisa !== undefined) data.dailyBudgetPaisa = BigInt(input.dailyBudgetPaisa);
    if (input.lifetimeBudgetPaisa !== undefined) data.lifetimeBudgetPaisa = BigInt(input.lifetimeBudgetPaisa);
    if (input.spendCapPaisa !== undefined) {
      const cap = input.spendCapPaisa!;
      data.spendCapPaisa = cap > 0 ? BigInt(cap) : null;
      if (cap > 0) { data.capPausedAt = null; data.capWarnedAt = null; }
    }
    if (input.headline !== undefined) data.headline = input.headline.trim().slice(0, 255) || null;
    if (input.primaryText !== undefined) data.primaryText = input.primaryText.trim().slice(0, 5000);
    if (input.description !== undefined) data.description = input.description.trim().slice(0, 1000) || null;
    if (input.destinationUrl !== undefined) data.destinationUrl = input.destinationUrl.trim().slice(0, 1000) || null;
    if (input.imageUrl !== undefined) data.imageUrl = input.imageUrl.trim().slice(0, 1000) || null;
    if (input.ageMin !== undefined) data.ageMin = clampAge(input.ageMin);
    // Editing a pushed campaign re-creates the creative at Meta next push.
    if (row.metaCampaignId && (input.primaryText !== undefined || input.headline !== undefined || input.imageUrl !== undefined)) {
      data.metaCreativeId = null;
      data.metaAdId = null;
      data.status = "DRAFT";
      data.approvalStatus = "PENDING";
    }
    const updated = await this.prisma.metaAdCampaign.update({
      where: { id: row.id },
      data: data as never,
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    // Keep Meta's own total spend cap in step with the cap (best effort).
    // Removing the cap (0) removes it on Meta too. The edit path above resets
    // a creative edit to DRAFT/PENDING, so the campaign is not live here.
    if (input.spendCapPaisa !== undefined && updated.metaCampaignId) {
      const capNow = updated.spendCapPaisa ?? null;
      await this.applyMetaLifetimeCap(updated.id, updated.metaCampaignId, updated.accountId, capNow);
    }
    return { campaign: campaignView(updated) };
  }

  async activateSellerCampaign(authorization: string | undefined, campaignId: string) {
    const row = await this.sellerCampaign(authorization, campaignId);
    if (row.approvalStatus !== "APPROVED") throw new BadRequestException("An Admin must approve this campaign before it can go live.");
    // Spend cap guard: a campaign already at or over its cap must not restart.
    // Raise the cap (or clear capPausedAt by editing) before activating again.
    const capNow = (row as { spendCapPaisa?: bigint | null; lastSpendPaisa?: bigint }).spendCapPaisa ?? null;
    const spentNow = (row as { lastSpendPaisa?: bigint }).lastSpendPaisa ?? 0n;
    if (capNow && spentNow >= capNow) {
      throw new BadRequestException(`Spend is ${takaLabel(spentNow)}, at or over the ${takaLabel(capNow)} spend cap. Raise or remove the cap before activating again.`);
    }
    const account = await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: row.accountId } });
    const { accessToken } = this.tokensFor(account);
    if (!accessToken) throw new BadRequestException("No Meta token saved for this account. Connect the account first.");
    let current = row;
    if (!current.metaCampaignId) {
      try {
        current = await this.pushToMeta(row.id, account);
      } catch (error) {
        const message = metaErrorMessage(error, accessToken);
        await this.prisma.metaAdCampaign.update({ where: { id: row.id }, data: { lastSyncError: message } });
        throw new ServiceUnavailableException(`Meta push failed: ${message}`);
      }
    }
    try {
      await metaSetCampaignStatus(accessToken, current.metaCampaignId!, "ACTIVE");
    } catch (error) {
      const message = metaErrorMessage(error, accessToken);
      await this.prisma.metaAdCampaign.update({ where: { id: row.id }, data: { lastSyncError: message } });
      throw new ServiceUnavailableException(`Meta activation failed: ${message}`);
    }
    const updated = await this.prisma.metaAdCampaign.update({
      where: { id: row.id },
      data: { status: "ACTIVE", lastSyncAt: new Date(), lastSyncError: null, capPausedAt: null, capWarnedAt: null },
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    return { campaign: campaignView(updated), message: "Campaign is ACTIVE at Meta. Spend charges your own ad account." };
  }

  async pauseSellerCampaign(authorization: string | undefined, campaignId: string) {
    const row = await this.sellerCampaign(authorization, campaignId);
    if (!row.metaCampaignId) throw new BadRequestException("This campaign was never pushed to Meta.");
    const account = await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: row.accountId } });
    const { accessToken } = this.tokensFor(account);
    try {
      await metaSetCampaignStatus(accessToken, row.metaCampaignId, "PAUSED");
    } catch (error) {
      throw new ServiceUnavailableException(`Meta pause failed: ${metaErrorMessage(error, accessToken)}`);
    }
    const updated = await this.prisma.metaAdCampaign.update({
      where: { id: row.id },
      data: { status: "PAUSED", lastSyncAt: new Date(), lastSyncError: null },
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    return { campaign: campaignView(updated) };
  }

  async deleteSellerCampaign(authorization: string | undefined, campaignId: string) {
    const row = await this.sellerCampaign(authorization, campaignId);
    if (row.metaCampaignId) {
      const account = await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: row.accountId } });
      const { accessToken } = this.tokensFor(account);
      if (accessToken) {
        try {
          await metaDeleteCampaign(accessToken, row.metaCampaignId);
        } catch (error) {
          this.logger.warn(`Meta campaign delete failed for ${row.id}: ${metaErrorMessage(error, accessToken)}`);
        }
      }
    }
    await this.prisma.metaAdCampaign.update({ where: { id: row.id }, data: { deletedAt: new Date(), status: "DELETED" } });
    return { message: "Campaign deleted." };
  }

  async syncSellerCampaign(authorization: string | undefined, campaignId: string) {
    const row = await this.sellerCampaign(authorization, campaignId);
    return this.syncInsights(row.id, row.metaCampaignId, row.accountId);
  }

  // ---------------------------------------------------------- admin side

  async adminOverview(authorization?: string) {
    await this.staffContext(authorization);
    const [accounts, pending, active, rejected, sellerAccounts, companyAccounts] = await Promise.all([
      this.prisma.metaAdAccount.count({ where: { isActive: true } }),
      this.prisma.metaAdCampaign.count({ where: { approvalStatus: "PENDING", deletedAt: null } }),
      this.prisma.metaAdCampaign.count({ where: { status: "ACTIVE", deletedAt: null } }),
      this.prisma.metaAdCampaign.count({ where: { approvalStatus: "REJECTED", deletedAt: null } }),
      this.prisma.metaAdAccount.count({ where: { ownerType: "SELLER", isActive: true } }),
      this.prisma.metaAdAccount.count({ where: { ownerType: "COMPANY", isActive: true } }),
    ]);
    const recent = await this.prisma.metaAdCampaign.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    return {
      stats: { accounts, sellerAccounts, companyAccounts, pending, active, rejected },
      campaigns: recent.map(campaignView),
      queue: recent.filter((r) => r.approvalStatus === "PENDING").map(campaignView),
    };
  }

  async adminCampaigns(authorization?: string, query: { approvalStatus?: string; ownerType?: string; status?: string } = {}) {
    await this.staffContext(authorization);
    const rows = await this.prisma.metaAdCampaign.findMany({
      where: {
        deletedAt: null,
        ...(query.approvalStatus ? { approvalStatus: query.approvalStatus as never } : {}),
        ...(query.ownerType ? { ownerType: query.ownerType as never } : {}),
        ...(query.status ? { status: query.status as never } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    return { campaigns: rows.map(campaignView) };
  }

  async adminReview(authorization: string | undefined, campaignId: string, input: ReviewMetaCampaignDto) {
    const { userId } = await this.staffContext(authorization);
    const row = await this.prisma.metaAdCampaign.findFirst({ where: { id: campaignId, deletedAt: null } });
    if (!row) throw new NotFoundException("Campaign not found.");
    const updated = await this.prisma.metaAdCampaign.update({
      where: { id: row.id },
      data: {
        approvalStatus: input.decision as never,
        reviewNote: (input.note ?? "").trim().slice(0, 1000) || null,
        reviewedByUserId: userId,
        reviewedAt: new Date(),
      },
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    return { campaign: campaignView(updated) };
  }

  async adminSetStatus(authorization: string | undefined, campaignId: string, status: "ACTIVE" | "PAUSED") {
    await this.staffContext(authorization);
    const row = await this.prisma.metaAdCampaign.findFirst({ where: { id: campaignId, deletedAt: null } });
    if (!row) throw new NotFoundException("Campaign not found.");
    if (!row.metaCampaignId) throw new BadRequestException("This campaign was never pushed to Meta.");
    if (status === "ACTIVE" && row.approvalStatus !== "APPROVED") throw new BadRequestException("Approve the campaign before activating it.");
    if (status === "ACTIVE") {
      const cc = row as { spendCapPaisa?: bigint | null; lastSpendPaisa?: bigint };
      if (cc.spendCapPaisa && (cc.lastSpendPaisa ?? 0n) >= cc.spendCapPaisa) {
        throw new BadRequestException(`Spend is ${takaLabel(cc.lastSpendPaisa ?? 0n)}, at or over the ${takaLabel(cc.spendCapPaisa)} spend cap. Raise or remove the cap before activating again.`);
      }
    }
    const account = await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: row.accountId } });
    const { accessToken } = this.tokensFor(account);
    try {
      await metaSetCampaignStatus(accessToken, row.metaCampaignId, status);
    } catch (error) {
      throw new ServiceUnavailableException(`Meta status change failed: ${metaErrorMessage(error, accessToken)}`);
    }
    const updated = await this.prisma.metaAdCampaign.update({
      where: { id: row.id },
      data: { status, lastSyncAt: new Date(), lastSyncError: null, ...(status === "ACTIVE" ? { capPausedAt: null, capWarnedAt: null } : {}) },
      include: { seller: { select: { storeName: true } }, product: { select: { nameEn: true, slug: true } }, account: { select: { label: true, adAccountRef: true, pageId: true, pageName: true } } },
    });
    return { campaign: campaignView(updated) };
  }

  async adminSync(authorization: string | undefined, campaignId: string) {
    await this.staffContext(authorization);
    const row = await this.prisma.metaAdCampaign.findFirst({ where: { id: campaignId, deletedAt: null } });
    if (!row) throw new NotFoundException("Campaign not found.");
    return this.syncInsights(row.id, row.metaCampaignId, row.accountId);
  }

  async adminInsights(authorization?: string, campaignId?: string) {
    await this.staffContext(authorization);
    const rows = await this.prisma.metaAdInsightSnapshot.findMany({
      where: campaignId ? { campaignId } : undefined,
      orderBy: { syncedAt: "desc" },
      take: 200,
      include: { campaign: { select: { id: true, name: true, ownerType: true, metaCampaignId: true } } },
    });
    return {
      snapshots: rows.map((r) => ({
        id: r.id,
        campaignId: r.campaignId,
        campaignName: r.campaign.name,
        ownerType: r.campaign.ownerType,
        metaCampaignId: r.campaign.metaCampaignId,
        periodStart: r.periodStart.toISOString(),
        periodEnd: r.periodEnd.toISOString(),
        impressions: r.impressions.toString(),
        clicks: r.clicks.toString(),
        spendPaisa: r.spendPaisa.toString(),
        currency: r.currency,
        purchases: r.purchases.toString(),
        purchaseValuePaisa: r.purchaseValuePaisa.toString(),
        syncedAt: r.syncedAt.toISOString(),
      })),
    };
  }

  /** Seller notice + admin alert when a spend cap pauses a campaign. */
  private async notifySpendCap(row: { id: string; name: string; ownerType: string; sellerId: string | null }, spendPaisa: bigint, capPaisa: bigint) {
    const message = `Campaign "${row.name}" reached its ${takaLabel(capPaisa)} spend cap (spend ${takaLabel(spendPaisa)}). It was auto-paused at Meta. Raise or remove the cap to run it again.`;
    if (row.ownerType === "SELLER" && row.sellerId) {
      await this.prisma.sellerNotification.create({
        data: { sellerProfileId: row.sellerId, type: "META_SPEND_CAP", title: "Meta spend cap reached", message },
      }).catch(() => undefined);
    } else {
      await this.prisma.adminNotification.createMany({
        data: [{ type: "META_SPEND_CAP", title: "Meta spend cap reached", message, targetType: "META_AD_CAMPAIGN", targetId: row.id, dedupeKey: `meta-spend-cap:${row.id}:${capPaisa.toString()}` }],
        skipDuplicates: true,
      }).catch(() => undefined);
    }
  }

  /** Early warning at 80% of the cap: seller notice, or deduped admin alert. */
  private async notifySpendCapWarning(row: { id: string; name: string; ownerType: string; sellerId: string | null }, spendPaisa: bigint, capPaisa: bigint) {
    const pct = spendCapPercent(spendPaisa, capPaisa);
    const message = `Campaign "${row.name}" has spent ${takaLabel(spendPaisa)} of its ${takaLabel(capPaisa)} spend cap (${pct ?? "—"}%). It will auto-pause at the cap. Raise the cap now if you want it to keep running.`;
    if (row.ownerType === "SELLER" && row.sellerId) {
      await this.prisma.sellerNotification.create({
        data: { sellerProfileId: row.sellerId, type: "META_SPEND_CAP_WARNING", title: "Meta spend cap 80% reached", message },
      }).catch(() => undefined);
    } else {
      await this.prisma.adminNotification.createMany({
        data: [{ type: "META_SPEND_CAP_WARNING", title: "Meta spend cap 80% reached", message, targetType: "META_AD_CAMPAIGN", targetId: row.id, dedupeKey: `meta-spend-cap-warn:${row.id}:${capPaisa.toString()}` }],
        skipDuplicates: true,
      }).catch(() => undefined);
    }
  }

  /** Alert after 3 failed syncs in a row. Seller notice, or admin alert for COMPANY. */
  private async notifySyncFailures(row: { id: string; name: string; ownerType: string; sellerId: string | null }, failCount: number, error: string) {
    const message = `Campaign "${row.name}" sync from Meta failed ${failCount} times in a row. Last error: ${error}. Check the Meta token in Ads Center and press Sync insights.`;
    if (row.ownerType === "SELLER" && row.sellerId) {
      await this.prisma.sellerNotification.create({
        data: { sellerProfileId: row.sellerId, type: "META_SYNC_FAILURE", title: "Meta sync is failing", message },
      }).catch(() => undefined);
    } else {
      await this.prisma.adminNotification.createMany({
        data: [{ type: "META_SYNC_FAILURE", title: "Meta sync is failing", message, targetType: "META_AD_CAMPAIGN", targetId: row.id, dedupeKey: `meta-sync-fail:${row.id}:${failCount}` }],
        skipDuplicates: true,
      }).catch(() => undefined);
    }
  }

  /** Apply (or remove) the total spend cap on Meta itself. Best effort, logs only. */
  private async applyMetaLifetimeCap(campaignId: string, metaCampaignId: string | null, accountId: string, capPaisa: bigint | null) {
    if (!metaCampaignId) return;
    const account = await this.prisma.metaAdAccount.findUnique({ where: { id: accountId } }).catch(() => null);
    if (!account) return;
    const { accessToken } = this.tokensFor(account);
    if (!accessToken) return;
    await metaSetCampaignLifetimeCap(accessToken, metaCampaignId, capPaisa)
      .catch((error: unknown) => this.logger.warn(`Meta lifetime cap set failed for ${campaignId}: ${metaErrorMessage(error, accessToken)}`));
  }

  /** Read token expiry from Meta and save it. Best effort: never throws. */
  async refreshTokenExpiry(accountId: string): Promise<boolean> {
    const account = await this.prisma.metaAdAccount.findUnique({ where: { id: accountId } });
    if (!account) return false;
    const { accessToken } = this.tokensFor(account);
    if (!accessToken) return false;
    try {
      const info = await metaTokenExpiry(accessToken);
      if (!info) return false;
      const expiresAt = info.expiresAt > 0 ? new Date(info.expiresAt * 1000) : null;
      await this.prisma.metaAdAccount.update({ where: { id: accountId }, data: { tokenExpiresAt: expiresAt, tokenExpiryAlertedAt: null } });
      return true;
    } catch {
      return false;
    }
  }

  /** Send one expiry warning per token: seller notice, or admin alert for COMPANY. */
  async alertExpiringTokens(now: Date = new Date()): Promise<{ checked: number; alerted: number }> {
    const horizon = new Date(now.getTime() + TOKEN_EXPIRY_WARN_DAYS * 24 * 3600 * 1000);
    const rows = await this.prisma.metaAdAccount.findMany({
      where: { isActive: true, tokenExpiresAt: { not: null, lte: horizon }, tokenExpiryAlertedAt: null, credentialsEncrypted: { not: "" } },
      take: 100,
    });
    let alerted = 0;
    for (const row of rows) {
      const status = tokenStatusFor(row.tokenExpiresAt, now);
      if (status !== "EXPIRING_SOON" && status !== "EXPIRED") continue;
      const when = row.tokenExpiresAt ? row.tokenExpiresAt.toISOString().slice(0, 10) : "?";
      const label = row.displayName || row.label || row.adAccountRef;
      if (row.ownerType === "SELLER" && row.sellerId) {
        await this.prisma.sellerNotification.create({
          data: {
            sellerProfileId: row.sellerId,
            type: "META_TOKEN_EXPIRY",
            title: status === "EXPIRED" ? "Meta token expired" : "Meta token expiring soon",
            message: `Your Meta token for ${label} ${status === "EXPIRED" ? "expired" : "ends"} on ${when}. Reconnect the account in Meta Ads Center before campaigns stop syncing.`,
          },
        }).catch(() => undefined);
      } else {
        await this.prisma.adminNotification.createMany({
          data: [{
            type: "META_TOKEN_EXPIRY",
            title: status === "EXPIRED" ? "Company Meta token expired" : "Company Meta token expiring soon",
            message: `The ANAN company Meta token ${status === "EXPIRED" ? "expired" : "ends"} on ${when}. Update META_COMPANY_ACCESS_TOKEN or reconnect the company account in Meta Ads Center.`,
            targetType: "META_AD_ACCOUNT",
            targetId: row.id,
            dedupeKey: `meta-token-expiry:${row.id}:${when}`,
          }],
          skipDuplicates: true,
        }).catch(() => undefined);
      }
      await this.prisma.metaAdAccount.update({ where: { id: row.id }, data: { tokenExpiryAlertedAt: now } }).catch(() => undefined);
      alerted += 1;
    }
    return { checked: rows.length, alerted };
  }

  /**
   * Hourly sweep used by the auto-sync worker: refresh token expiry for
   * accounts that have no expiry yet, sync every pushed campaign whose last
   * sync is older than the interval, then send token expiry alerts.
   * Per-campaign failures are recorded (lastSyncError) and never stop the sweep.
   */
  async autoSyncInsights(opts: { staleMinutes?: number; limit?: number } = {}) {
    const staleMinutes = opts.staleMinutes ?? 55;
    const limit = Math.min(200, Math.max(1, opts.limit ?? 50));
    const cutoff = new Date(Date.now() - staleMinutes * 60 * 1000);
    const campaigns = await this.prisma.metaAdCampaign.findMany({
      where: { deletedAt: null, metaCampaignId: { not: null }, OR: [{ status: "ACTIVE" }, { status: "PAUSED" }], AND: [{ OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: cutoff } }] }] },
      orderBy: { lastSyncAt: { sort: "asc", nulls: "first" } },
      take: limit,
      select: { id: true, metaCampaignId: true, accountId: true },
    });
    // Refresh expiry for accounts Meta has not dated yet (best effort, cheap).
    const accountIds = [...new Set(campaigns.map((c) => c.accountId))];
    const undated = await this.prisma.metaAdAccount.findMany({
      where: { id: { in: accountIds }, tokenExpiresAt: null, credentialsEncrypted: { not: "" } },
      select: { id: true },
    });
    for (const u of undated) await this.refreshTokenExpiry(u.id);
    let synced = 0;
    let failed = 0;
    for (const c of campaigns) {
      try {
        await this.syncInsights(c.id, c.metaCampaignId, c.accountId);
        synced += 1;
      } catch {
        failed += 1; // syncInsights already recorded lastSyncError
      }
    }
    const alerts = await this.alertExpiringTokens().catch(() => ({ checked: 0, alerted: 0 }));
    return { synced, failed, tokenAlerts: alerts.alerted };
  }

  private async syncInsights(campaignId: string, metaCampaignId: string | null, accountId: string) {
    if (!metaCampaignId) throw new BadRequestException("This campaign was never pushed to Meta, so there is nothing to sync.");
    const account = await this.prisma.metaAdAccount.findUniqueOrThrow({ where: { id: accountId } });
    const { accessToken } = this.tokensFor(account);
    if (!accessToken) throw new BadRequestException("No Meta token saved for this account. Connect the account first.");
    const now = new Date();
    const since = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    let rowMeta: MetaInsightRow | null;
    try {
      rowMeta = await (async () => {
        // Lazy import keeps the Insights call behind the same client module.
        const { metaCampaignInsights } = await import("./meta-client");
        return metaCampaignInsights(accessToken, metaCampaignId, since, now);
      })();
    } catch (error) {
      const message = metaErrorMessage(error, accessToken);
      const prev = await this.prisma.metaAdCampaign.findUnique({ where: { id: campaignId }, select: { syncFailCount: true, ownerType: true, sellerId: true, name: true } }).catch(() => null);
      const failCount = (prev?.syncFailCount ?? 0) + 1;
      await this.prisma.metaAdCampaign.update({ where: { id: campaignId }, data: { lastSyncError: message, lastSyncAt: now, syncFailCount: failCount } });
      if (syncFailAlertDue(prev?.syncFailCount, failCount)) {
        await this.notifySyncFailures({ id: campaignId, name: prev?.name ?? "", ownerType: prev?.ownerType ?? "SELLER", sellerId: prev?.sellerId ?? null }, failCount, message);
      }
      throw new ServiceUnavailableException(`Insights sync failed: ${message}`);
    }
    const spendPaisa = rowMeta?.spend ? BigInt(Math.round(Number(rowMeta.spend) * 100)) : 0n;
    let purchases = 0n;
    let purchaseValue = 0n;
    for (const a of rowMeta?.actions ?? []) {
      if (a.action_type === "purchase" || a.action_type === "offsite_conversion.fb_pixel_purchase") purchases += BigInt(Math.trunc(Number(a.value ?? 0)) || 0);
    }
    for (const a of rowMeta?.actionValues ?? []) {
      if (a.action_type === "purchase" || a.action_type === "offsite_conversion.fb_pixel_purchase") purchaseValue += BigInt(Math.round(Number(a.value ?? 0) * 100));
    }
    const campaign = await this.prisma.metaAdCampaign.findUniqueOrThrow({ where: { id: campaignId }, select: { id: true, currency: true, spendCapPaisa: true, status: true, ownerType: true, sellerId: true, name: true, metaCampaignId: true, capWarnedAt: true } });
    const snapshot = await this.prisma.metaAdInsightSnapshot.upsert({
      where: {
        campaignId_periodStart_periodEnd: { campaignId, periodStart: since, periodEnd: now },
      },
      create: {
        campaignId,
        periodStart: since,
        periodEnd: now,
        impressions: BigInt(rowMeta?.impressions ?? 0),
        clicks: BigInt(rowMeta?.clicks ?? 0),
        spendPaisa,
        currency: campaign.currency,
        purchases,
        purchaseValuePaisa: purchaseValue,
        rawActions: (rowMeta?.actions ?? []) as never,
      },
      update: {
        impressions: BigInt(rowMeta?.impressions ?? 0),
        clicks: BigInt(rowMeta?.clicks ?? 0),
        spendPaisa,
        purchases,
        purchaseValuePaisa: purchaseValue,
        rawActions: (rowMeta?.actions ?? []) as never,
        syncedAt: now,
      },
    });
    await this.prisma.metaAdCampaign.update({ where: { id: campaignId }, data: { lastSyncAt: now, lastSyncError: null, syncFailCount: 0, lastSpendPaisa: spendPaisa, lastPurchaseValuePaisa: purchaseValue } });
    // Spend cap guard (runs after every sync, manual or auto): when the
    // reported spend reaches the cap, pause the campaign at Meta once,
    // mark capPausedAt, and tell the owner (seller notice / admin alert).
    // A failed Meta pause is recorded as lastSyncError and retried next sync.
    const cap = campaign.spendCapPaisa;
    let capPaused = false;
    // Early warning at 80% of the cap: tell the owner once per cap value,
    // before the auto-pause fires. Cleared when the cap is raised/removed.
    if (cap && !campaign.capWarnedAt && spendCapWarnDue(spendPaisa, cap)) {
      await this.prisma.metaAdCampaign.update({ where: { id: campaignId }, data: { capWarnedAt: now } });
      await this.notifySpendCapWarning(campaign, spendPaisa, cap);
    }
    if (cap && cap > 0n && spendPaisa >= cap && campaign.status === "ACTIVE") {
      try {
        await metaSetCampaignStatus(accessToken, metaCampaignId, "PAUSED");
        await this.prisma.metaAdCampaign.update({ where: { id: campaignId }, data: { status: "PAUSED", capPausedAt: now } });
        capPaused = true;
        await this.notifySpendCap(campaign, spendPaisa, cap);
      } catch (error) {
        const message = metaErrorMessage(error, accessToken);
        await this.prisma.metaAdCampaign.update({ where: { id: campaignId }, data: { lastSyncError: `Spend cap reached but Meta pause failed: ${message}` } });
      }
    }
    return {
      snapshot: {
        impressions: snapshot.impressions.toString(),
        clicks: snapshot.clicks.toString(),
        spendPaisa: snapshot.spendPaisa.toString(),
        currency: snapshot.currency,
        purchases: snapshot.purchases.toString(),
        purchaseValuePaisa: snapshot.purchaseValuePaisa.toString(),
        periodStart: snapshot.periodStart.toISOString(),
        periodEnd: snapshot.periodEnd.toISOString(),
      },
      message: capPaused ? `Insights synced. Spend cap reached — campaign auto-paused at ${takaLabel(cap ?? 0n)}.` : "Insights synced from Meta.",
    };
  }

  // ------------------------------------------------------------ OAuth flow

  async startOAuth(authorization: string | undefined, ownerType: "SELLER" | "COMPANY") {
    let sellerId: string | null = null;
    let userId: string;
    if (ownerType === "SELLER") {
      const ctx = await this.sellerContext(authorization);
      userId = ctx.userId;
      sellerId = ctx.seller.id;
    } else {
      const ctx = await this.staffContext(authorization);
      userId = ctx.userId;
    }
    const cfg = metaAppConfig();
    if (!cfg.oauthEnabled) throw new ServiceUnavailableException("Facebook Login is not configured yet. Set META_APP_ID and META_APP_SECRET on the server, or paste a Meta access token instead.");
    const state = randomBytes(24).toString("base64url");
    const stateHash = createHash("sha256").update(state).digest("hex");
    await this.prisma.metaOAuthState.create({
      data: { stateHash, ownerType, sellerId, userId, expiresAt: new Date(Date.now() + 10 * 60 * 1000) },
    });
    return { authorizeUrl: metaOAuthAuthorizeUrl(state), expiresInSeconds: 600 };
  }

  async handleOAuthCallback(input: { code: string; state: string }) {
    const stateHash = createHash("sha256").update(input.state).digest("hex");
    const row = await this.prisma.metaOAuthState.findFirst({ where: { stateHash, consumedAt: null, expiresAt: { gt: new Date() } } });
    if (!row) throw new BadRequestException("This Meta sign-in link is invalid or expired. Start again from the Ads Center.");
    await this.prisma.metaOAuthState.update({ where: { id: row.id }, data: { consumedAt: new Date() } });
    const cfg = metaAppConfig();
    if (!cfg.oauthEnabled) throw new ServiceUnavailableException("Facebook Login is not configured on the server yet.");
    const { metaExchangeCode, metaExchangeLongLivedToken } = await import("./meta-client");
    const short = await metaExchangeCode(input.code);
    let accessToken = short.accessToken;
    let tokenExpiresAt: Date | null = null;
    try {
      const long = await metaExchangeLongLivedToken(short.accessToken);
      accessToken = long.accessToken;
      if (long.expiresIn) tokenExpiresAt = new Date(Date.now() + long.expiresIn * 1000);
    } catch {
      // A short-lived token still works for the first connect; the seller
      // can reconnect before it expires.
    }
    if (row.ownerType === "SELLER" && row.sellerId) {
      const seller: SellerRow = { id: row.sellerId, userId: row.userId, storeName: "" };
      const discovered = await this.discoverForToken(accessToken);
      const firstAd = discovered.adAccounts[0];
      const firstPage = discovered.pages[0];
      if (!firstAd) throw new BadRequestException("Meta returned no ad account for this login. Grant ads access and try again.");
      const result = await this.connectSellerAccountAs(`Bearer ${""}`, seller, {
        adAccountRef: firstAd.id,
        accessToken,
        pageId: firstPage?.id,
        pageAccessToken: firstPage?.accessToken,
      });
      void result;
      // Attach the long-lived expiry when Meta gave one.
      if (tokenExpiresAt) {
        await this.prisma.metaAdAccount.updateMany({ where: { sellerId: row.sellerId, adAccountRef: firstAd.id }, data: { tokenExpiresAt } });
      }
      return { ownerType: "SELLER" as const, adAccountRef: firstAd.id };
    }
    const discovered = await this.discoverForToken(accessToken);
    const firstAd = discovered.adAccounts[0];
    const firstPage = discovered.pages[0];
    if (!firstAd) throw new BadRequestException("Meta returned no ad account for this login. Grant ads access and try again.");
    await this.connectCompanyAccountInternal({
      adAccountRef: firstAd.id,
      accessToken,
      pageId: firstPage?.id,
      pageAccessToken: firstPage?.accessToken,
      tokenExpiresAt,
    });
    return { ownerType: "COMPANY" as const, adAccountRef: firstAd.id };
  }

  private async discoverForToken(token: string) {
    const [adAccounts, pages] = await Promise.all([metaListAdAccounts(token), metaListPages(token)]);
    return { adAccounts, pages };
  }

  private async connectSellerAccountAs(_authorization: string, seller: SellerRow, input: { adAccountRef: string; accessToken: string; pageId?: string; pageAccessToken?: string }) {
    const resolved = await this.resolveSellerAccountInput(seller, {
      adAccountRef: input.adAccountRef,
      accessToken: input.accessToken,
      pageId: input.pageId,
      pageAccessToken: input.pageAccessToken,
    });
    const existing = await this.prisma.metaAdAccount.findFirst({ where: { sellerId: seller.id, adAccountRef: resolved.ref } });
    const data = {
      label: resolved.label || existing?.label || seller.storeName,
      pageId: resolved.pageId ?? existing?.pageId ?? null,
      pageName: resolved.pageName ?? existing?.pageName ?? null,
      instagramAccountId: resolved.instagramAccountId ?? existing?.instagramAccountId ?? null,
      displayName: resolved.displayName ?? existing?.displayName ?? null,
      catalogId: resolved.catalogId ?? existing?.catalogId ?? null,
      credentialsEncrypted: resolved.encrypted,
      encryptedFields: resolved.fields.join(","),
      isActive: true,
      connectionStatus: "CONNECTED" as const,
      lastTestedAt: new Date(),
      lastTestError: null,
      discoveredPages: resolved.discoveredPages as never,
    };
    const row = existing
      ? await this.prisma.metaAdAccount.update({ where: { id: existing.id }, data })
      : await this.prisma.metaAdAccount.create({ data: { ownerType: "SELLER", sellerId: seller.id, adAccountRef: resolved.ref, isDefault: false, ...data } });
    const count = await this.prisma.metaAdAccount.count({ where: { sellerId: seller.id, isActive: true, id: { not: row.id } } });
    if (count === 0 && !row.isDefault) await this.prisma.metaAdAccount.update({ where: { id: row.id }, data: { isDefault: true } });
    return row;
  }

  private async connectCompanyAccountInternal(input: { adAccountRef: string; accessToken: string; pageId?: string; pageAccessToken?: string; tokenExpiresAt?: Date | null }) {
    const ref = normalizeAdAccountRef(input.adAccountRef);
    const creds: Record<string, string> = { accessToken: input.accessToken };
    if (input.pageAccessToken) creds.pageAccessToken = input.pageAccessToken;
    const { encrypted, fields } = encryptMetaCredentials(creds);
    const existing = await this.prisma.metaAdAccount.findFirst({ where: { ownerType: "COMPANY", adAccountRef: ref } });
    const data = {
      label: "ANAN Company",
      pageId: input.pageId ?? null,
      credentialsEncrypted: encrypted,
      encryptedFields: fields.join(","),
      isActive: true,
      isDefault: true,
      connectionStatus: "CONNECTED" as const,
      lastTestedAt: new Date(),
      lastTestError: null,
      tokenExpiresAt: input.tokenExpiresAt ?? null,
    };
    return existing
      ? this.prisma.metaAdAccount.update({ where: { id: existing.id }, data })
      : this.prisma.metaAdAccount.create({ data: { ownerType: "COMPANY", sellerId: null, adAccountRef: ref, ...data } });
  }

  /** ROAS spend report for admin: per-campaign spend vs purchase value. */
  async adminRoas(authorization?: string) {
    await this.staffContext(authorization);
    const rows = await this.prisma.metaAdCampaign.findMany({
      where: { deletedAt: null, OR: [{ lastSpendPaisa: { gt: 0n } }, { lastPurchaseValuePaisa: { gt: 0n } }] },
      orderBy: { lastSpendPaisa: "desc" },
      take: 200,
      select: {
        id: true, name: true, ownerType: true, sellerId: true, currency: true, status: true,
        lastSpendPaisa: true, lastPurchaseValuePaisa: true, spendCapPaisa: true, lastSyncAt: true,
        seller: { select: { storeName: true } },
      },
    });
    const campaigns = rows.map((r) => ({
      id: r.id,
      name: r.name,
      ownerType: r.ownerType,
      storeName: r.seller?.storeName ?? null,
      currency: r.currency,
      status: r.status,
      spendPaisa: r.lastSpendPaisa.toString(),
      purchaseValuePaisa: r.lastPurchaseValuePaisa.toString(),
      roas: roasOf(r.lastSpendPaisa, r.lastPurchaseValuePaisa),
      spendCapPaisa: r.spendCapPaisa?.toString() ?? null,
      lastSyncAt: r.lastSyncAt?.toISOString() ?? null,
    }));
    const totals = rows.reduce(
      (acc, r) => ({ spend: acc.spend + r.lastSpendPaisa, value: acc.value + r.lastPurchaseValuePaisa }),
      { spend: 0n, value: 0n },
    );
    return {
      campaigns,
      totals: {
        spendPaisa: totals.spend.toString(),
        purchaseValuePaisa: totals.value.toString(),
        roas: roasOf(totals.spend, totals.value),
      },
    };
  }

  // --------------------------------------------------------- catalog sync

  async syncCatalog(authorization: string | undefined, ownerType: "SELLER" | "COMPANY", accountId?: string) {
    let seller: SellerRow | null = null;
    let userId: string;
    if (ownerType === "SELLER") {
      const ctx = await this.sellerContext(authorization);
      seller = ctx.seller;
      userId = ctx.userId;
    } else {
      const ctx = await this.staffContext(authorization);
      userId = ctx.userId;
    }
    const account = await this.accountForCampaign({ ownerType, seller, accountId });
    const catalogId = (account.catalogId ?? "").trim();
    if (!catalogId) throw new BadRequestException("This Meta account has no catalog ID. Add the catalog ID next to the ad account first.");
    const { accessToken } = this.tokensFor(account);
    if (!accessToken) throw new BadRequestException("No Meta token saved for this account. Connect the account first.");

    const siteBase = (process.env.ANAN_PUBLIC_WEB_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://anan.com").replace(/\/$/, "");
    const products = await this.prisma.product.findMany({
      where: ownerType === "SELLER"
        ? { sellerId: seller!.id, status: "APPROVED", visibility: "PUBLIC" }
        : { status: "APPROVED", visibility: "PUBLIC" },
      orderBy: { updatedAt: "desc" },
      take: 500,
      include: { images: { orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true } } },
    });

    let succeeded = 0;
    let failed = 0;
    const errors: string[] = [];
    for (const p of products) {
      try {
        await metaUpsertCatalogItem(accessToken, catalogId, {
          retailerId: p.productCode || p.id,
          name: p.nameEn,
          description: p.shortDescriptionEn ?? p.descriptionEn,
          pricePaisa: p.compareAtPricePaisa ?? p.pricePaisa,
          currency: "BDT",
          availability: p.stockOnHand > 0 ? "in_stock" : "out_of_stock",
          imageUrl: p.images[0] ? publicMediaUrl(p.images[0].storageKey) : null,
          url: `${siteBase}/products/${p.slug}`,
          brand: p.brand,
        });
        succeeded += 1;
      } catch (error) {
        failed += 1;
        if (errors.length < 3) errors.push(`${p.nameEn}: ${metaErrorMessage(error, accessToken)}`);
      }
    }
    const log = await this.prisma.metaCatalogSyncLog.create({
      data: {
        ownerType,
        sellerId: seller?.id ?? null,
        catalogId,
        total: products.length,
        succeeded,
        failed,
        errorSummary: errors.join(" | ") || null,
        createdByUserId: userId,
      },
    });
    return { logId: log.id, total: products.length, succeeded, failed, errors };
  }

  // ------------------------------------------------ delivered hook (CAPI)

  /**
   * Called when a seller order is delivered. Best-effort only: a Meta
   * failure must never roll back money or delivery. The queue row is
   * written inside the caller's transaction when one is passed.
   */
  async queuePurchaseOnDelivered(input: { sellerOrderId: string; orderId: string; amountPaisa: bigint; currency: string; productIds: string[]; tx?: unknown }) {
    const eventId = `purchase-${input.sellerOrderId}`;
    const client = (input.tx as PrismaService | undefined) ?? this.prisma;
    await client.metaConversionEvent.upsert({
      where: { eventId },
      create: {
        eventId,
        eventName: "Purchase",
        orderId: input.orderId,
        sellerOrderId: input.sellerOrderId,
        status: "PENDING",
        payload: { amountPaisa: input.amountPaisa.toString(), currency: input.currency, productIds: input.productIds } as never,
      },
      update: {},
    });
  }

  // -------------------------------------------------------------- helpers

  static timingSafeSecretEquals(expected: string, provided: string): boolean {
    if (!expected || !provided) return false;
    const a = createHash("sha256").update(expected).digest();
    const b = createHash("sha256").update(provided).digest();
    return timingSafeEqual(a, b);
  }

  static signWebhook(secret: string, body: string): string {
    return createHmac("sha256", secret).update(body).digest("hex");
  }
}
