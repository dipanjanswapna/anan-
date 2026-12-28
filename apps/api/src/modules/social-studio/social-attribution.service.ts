import { Injectable, Optional } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";

/**
 * Social sale attribution (KI-042).
 *
 * A tagged-product click mints an opaque, single-use attribution token
 * (only its SHA-256 hash is stored, like session tokens). The web app
 * carries the raw token to checkout, which passes it back as an optional
 * field. Inside the order transaction the token is validated (exists, not
 * expired/revoked/consumed, post still published, product still tagged,
 * order really contains that product, buyer is not the creator) and, only
 * then, one `SocialSaleAttribution` row is written. Any invalid or absent
 * token records nothing and never blocks the purchase.
 *
 * Creator commission is deliberately NOT decided by the owner yet, so it
 * is config-gated and OFF by default:
 *   SOCIAL_CREATOR_COMMISSION_ENABLED=true|false   (default false)
 *   SOCIAL_CREATOR_COMMISSION_RATE_BPS=0..5000     (default 0)
 *   SOCIAL_ATTRIBUTION_TOKEN_TTL_DAYS=1..90        (default 7)
 * When enabled, the computed amount is recorded on the attribution row
 * with status RECORDED_NOT_PAYABLE. No wallet credit, payout or money
 * movement exists for creators; do not promise creator earnings until the
 * owner decides the rate, eligibility and payout route.
 */

export type CreatorCommissionConfig = { enabled: boolean; rateBps: number };

const MAX_CREATOR_RATE_BPS = 5000;
const DEFAULT_TOKEN_TTL_DAYS = 7;
const TOKEN_PATTERN = /^sat_[A-Za-z0-9_-]{43}$/;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/**
 * Parse the commission config. Anything missing, malformed or out of
 * range resolves to disabled/0 — a typo in the environment must never
 * invent a rate or switch creator earnings on.
 */
export function creatorCommissionConfig(
  env: Record<string, string | undefined> = process.env,
): CreatorCommissionConfig {
  if ((env.SOCIAL_CREATOR_COMMISSION_ENABLED ?? "").trim().toLowerCase() !== "true") {
    return { enabled: false, rateBps: 0 };
  }
  const raw = (env.SOCIAL_CREATOR_COMMISSION_RATE_BPS ?? "").trim();
  if (!/^\d+$/.test(raw)) return { enabled: false, rateBps: 0 };
  const rateBps = Number(raw);
  if (!Number.isInteger(rateBps) || rateBps <= 0 || rateBps > MAX_CREATOR_RATE_BPS) {
    return { enabled: false, rateBps: 0 };
  }
  return { enabled: true, rateBps };
}

/** Record-only commission for an attributed amount; 0 while disabled. */
export function computeCreatorCommissionPaisa(
  attributedAmountPaisa: bigint,
  config: CreatorCommissionConfig,
): bigint {
  if (!config.enabled || config.rateBps <= 0 || attributedAmountPaisa <= 0n) return 0n;
  return (attributedAmountPaisa * BigInt(config.rateBps)) / 10000n;
}

function tokenTtlDays(env: Record<string, string | undefined> = process.env): number {
  const raw = (env.SOCIAL_ATTRIBUTION_TOKEN_TTL_DAYS ?? "").trim();
  if (!/^\d+$/.test(raw)) return DEFAULT_TOKEN_TTL_DAYS;
  const days = Number(raw);
  return days >= 1 && days <= 90 ? days : DEFAULT_TOKEN_TTL_DAYS;
}

export type AttributionOrderLine = {
  productId: string;
  lineTotalPaisa: bigint;
  discountPaisa: bigint;
};

@Injectable()
export class SocialAttributionService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  /**
   * Mint a token for one tagged-product click, inside the click
   * transaction. The raw token is returned once; only its hash is stored.
   */
  async mintForClick(
    tx: Prisma.TransactionClient,
    input: {
      postId: string;
      productId: string;
      creatorProfileId: string;
      clickedByUserId: string | null;
    },
  ): Promise<{ attributionToken: string; attributionExpiresAt: string }> {
    const raw = `sat_${randomBytes(32).toString("base64url")}`;
    const expiresAt = new Date(Date.now() + tokenTtlDays() * 24 * 60 * 60 * 1000);
    await tx.socialAttributionToken.create({
      data: {
        tokenHash: sha256(raw),
        postId: input.postId,
        productId: input.productId,
        creatorProfileId: input.creatorProfileId,
        clickedByUserId: input.clickedByUserId,
        expiresAt,
      },
    });
    return { attributionToken: raw, attributionExpiresAt: expiresAt.toISOString() };
  }

  /**
   * Validate the checkout token and record the sale attribution inside
   * the order transaction. Returns the record, or null when the token is
   * absent/invalid/mismatched — the order itself is never blocked.
   * Idempotent: the token is consumed atomically and `orderId`/`tokenId`
   * are unique, so a duplicate checkout cannot double-record.
   */
  async recordForOrder(
    tx: Prisma.TransactionClient,
    input: {
      token?: string | null;
      orderId: string;
      buyerUserId: string;
      orderSubtotalPaisa: bigint;
      lines: AttributionOrderLine[];
    },
  ) {
    const token = input.token?.trim();
    if (!token || !TOKEN_PATTERN.test(token)) return null;

    const existing = await tx.socialSaleAttribution.findUnique({
      where: { orderId: input.orderId },
      select: { id: true },
    });
    if (existing) return null;

    const now = new Date();
    const row = await tx.socialAttributionToken.findUnique({
      where: { tokenHash: sha256(token) },
      include: {
        post: {
          select: {
            id: true,
            status: true,
            deletedAt: true,
            creatorProfileId: true,
            creator: { select: { userId: true, handle: true } },
          },
        },
      },
    });
    if (!row || row.revokedAt || row.consumedAt || row.expiresAt <= now) return null;
    if (row.post.status !== "PUBLISHED" || row.post.deletedAt) return null;
    if (row.post.creatorProfileId !== row.creatorProfileId) return null;
    // A creator never earns attribution on their own purchase.
    if (row.post.creator.userId === input.buyerUserId) return null;

    const tagged = await tx.socialPostProduct.findUnique({
      where: { postId_productId: { postId: row.postId, productId: row.productId } },
      select: { id: true },
    });
    if (!tagged) return null;

    // Attributed amount: net merchandise value of the tagged product's
    // lines only (line total minus promo discount; delivery and loyalty
    // are not allocated to a creator).
    const attributedAmountPaisa = input.lines
      .filter((line) => line.productId === row.productId)
      .reduce((sum, line) => sum + (line.lineTotalPaisa - line.discountPaisa), 0n);
    if (attributedAmountPaisa <= 0n) return null;

    // Consume atomically: a concurrent checkout with the same token loses
    // here (count 0) instead of crediting a second sale.
    const consumed = await tx.socialAttributionToken.updateMany({
      where: { id: row.id, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now, consumedOrderId: input.orderId },
    });
    if (consumed.count !== 1) return null;

    const commission = creatorCommissionConfig();
    return tx.socialSaleAttribution.create({
      data: {
        orderId: input.orderId,
        tokenId: row.id,
        postId: row.postId,
        productId: row.productId,
        creatorProfileId: row.creatorProfileId,
        creatorUserId: row.post.creator.userId,
        buyerUserId: input.buyerUserId,
        orderSubtotalPaisa: input.orderSubtotalPaisa,
        attributedAmountPaisa,
        commissionEnabled: commission.enabled,
        commissionRateBps: commission.enabled ? commission.rateBps : 0,
        commissionPaisa: computeCreatorCommissionPaisa(attributedAmountPaisa, commission),
        status: "RECORDED_NOT_PAYABLE",
      },
    });
  }

  /**
   * Admin visibility (read-only). Same SOCIAL_MODERATION permission as the
   * moderation queue; amounts are records only, never payable balances.
   */
  async listForAdmin(authorization: string | undefined, limit = 100) {
    await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.SOCIAL_MODERATION);
    const take = Math.min(Math.max(Math.trunc(limit) || 100, 1), 200);
    const rows = await this.prisma.socialSaleAttribution.findMany({
      orderBy: { createdAt: "desc" },
      take,
      include: {
        creator: { select: { handle: true, displayName: true } },
        product: { select: { nameEn: true, slug: true } },
      },
    });
    const commission = creatorCommissionConfig();
    return {
      commission: { enabled: commission.enabled, rateBps: commission.rateBps, payable: false },
      attributions: rows.map((row) => ({
        id: row.id,
        orderId: row.orderId,
        postId: row.postId,
        productId: row.productId,
        productNameEn: row.product.nameEn,
        productSlug: row.product.slug,
        creatorProfileId: row.creatorProfileId,
        creatorHandle: row.creator.handle,
        creatorDisplayName: row.creator.displayName,
        creatorUserId: row.creatorUserId,
        buyerUserId: row.buyerUserId,
        orderSubtotalPaisa: row.orderSubtotalPaisa.toString(),
        attributedAmountPaisa: row.attributedAmountPaisa.toString(),
        commissionEnabled: row.commissionEnabled,
        commissionRateBps: row.commissionRateBps,
        commissionPaisa: row.commissionPaisa.toString(),
        status: row.status,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }
}
