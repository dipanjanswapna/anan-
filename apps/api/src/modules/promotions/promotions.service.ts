import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { randomInt } from "node:crypto";
import { DiscountApplyBasis, Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { parsePlatformDateTime } from "../../database/platform-time";
import { DigitalAuth } from "../digital/digital-auth";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  lockAdminSessionForWrite,
  lockSellerSessionForWrite,
  lockSessionForWrite,
} from "../customers/customer-session";
import { StoreAuth } from "../stores/store-auth.service";
import {
  type DiscountPhase,
  type DiscountValueKind,
  type PriceResult,
  type PricingCandidate,
  type PricingLine,
  priceCart,
  serializePrice,
} from "./pricing-engine";

type Tx = Prisma.TransactionClient;

export type DiscountActor = { userId: string; role: string };

type CampaignWithConfig = Prisma.DiscountCampaignGetPayload<{
  include: { eligibility: true; rules: true; codes: true };
}>;

type ResolvedCode = {
  id: string;
  code: string;
  campaignId: string;
  title: string | null;
  perCustomerLimit: number | null;
  totalUsageLimit: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
};

export type PricedCart = {
  price: PriceResult;
  promoCode: string | null;
  promoCodeId: string | null;
  /** Shipping discount percent (0–100) from the applied coupon, if any. */
  shippingDiscountPercent: number;
  shippingCampaignId: string | null;
  /** Cap on the coupon shipping discount, in paisa. Null means no cap. */
  maxShippingDiscountPaisa: bigint | null;
  /**
   * Automatic campaigns that also waive shipping, best wins at delivery
   * pricing. A seller campaign only waives that seller's shipments.
   */
  autoShippingCampaigns: Array<{ campaignId: string; shippingDiscountPercent: number; maxShippingDiscountPaisa: bigint | null; sellerProfileId: string | null; combineWithShippingDiscounts: boolean }>;
  /** Coupon side of shipping combinations for the typed coupon. */
  combineWithShippingDiscounts: boolean;
  /**
   * Campaigns owned by ANAN (no seller owner). Their discount is platform
   * funded: the seller still earns it, so checkout adds it back to the
   * commission base.
   */
  platformFundedCampaignIds: string[];
};

const CAMPAIGN_INCLUDE = {
  eligibility: true,
  rules: true,
  codes: { where: { isActive: true }, orderBy: { createdAt: "asc" as const } },
} satisfies Prisma.DiscountCampaignInclude;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function money(paisa: bigint | number): string {
  const value = Number(paisa) / 100;
  return `৳${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function toBigInt(value: number | null | undefined): bigint | null {
  return value === null || value === undefined ? null : BigInt(Math.trunc(value));
}

function toDate(value: string | null | undefined, field: string): Date | null {
  if (value === null || value === undefined || value === "") return null;
  // A date typed by an Admin is Dhaka wall-clock time, not UTC (KI-073): the
  // campaign must start at 20:00 in Dhaka, not 20:00 UTC (02:00 next morning).
  const parsed = parsePlatformDateTime(value);
  if (!parsed) throw new BadRequestException(`${field} is not a valid date.`);
  return parsed;
}

function normalizePhone(value: string | null | undefined): string {
  return (value ?? "").replace(/[\s\-()]/g, "");
}

function contactMatches(input: { emails: string[]; phones: string[]; email: string | null; phone: string | null }): boolean {
  const hasRestriction = input.emails.length > 0 || input.phones.length > 0;
  if (!hasRestriction) return true;
  const email = input.email?.trim().toLowerCase();
  if (email && input.emails.some((value) => value.trim().toLowerCase() === email)) return true;
  const digits = (value: string) => value.replace(/\D/g, "");
  const phone = digits(input.phone ?? "");
  if (phone && input.phones.some((value) => {
    const allowed = digits(value);
    if (!allowed || !phone) return false;
    if (allowed === phone) return true;
    // +8801… (E.164) vs 01… (local) and vice versa.
    const stripCountry = (v: string) => (v.startsWith("880") ? v.slice(3) : v.startsWith("0") ? v.slice(1) : v);
    return stripCountry(allowed) === stripCountry(phone) && stripCountry(allowed).length >= 10;
  })) return true;
  return false;
}

function codeOf(value: string | null | undefined): string {
  return (value ?? "").trim().toUpperCase();
}

function targetsOf(value: Prisma.JsonValue | null | undefined): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function withinWindow(now: Date, startsAt: Date | null, endsAt: Date | null): boolean {
  if (startsAt && startsAt.getTime() > now.getTime()) return false;
  if (endsAt && endsAt.getTime() <= now.getTime()) return false;
  return true;
}

function matchesTarget(kind: string, targetId: string, line: PricingLine): boolean {
  switch (kind) {
    case "PRODUCT":
      return line.productId === targetId;
    case "CATEGORY":
      return Boolean(
        line.categoryId &&
          (line.categoryId === targetId || line.categoryPathIds?.includes(targetId)),
      );
    case "PLAN":
      return Boolean(line.planId && line.planId === targetId);
    case "SELLER":
      return Boolean(line.sellerId && line.sellerId === targetId);
    case "PRODUCT_TYPE":
    case "DIGITAL_TYPE":
      return Boolean(line.typeCode && line.typeCode === targetId);
    default:
      return false;
  }
}

/** Bundles name their members as `KIND:ID`, e.g. `PLAN:clx123`. */
function matchesBundleTarget(target: string, line: PricingLine): boolean {
  const separator = target.indexOf(":");
  if (separator <= 0) return false;
  const kind = target.slice(0, separator);
  const id = target.slice(separator + 1);
  if (kind === "DIGITAL_PRODUCT") return line.productId === id;
  return matchesTarget(kind === "TYPE" ? "DIGITAL_TYPE" : kind, id, line);
}

@Injectable()
export class PromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: DigitalAuth,
    private readonly storeAuth: StoreAuth,
  ) {}

  // -------------------------------------------------------------------------
  // Shared pricing core
  // -------------------------------------------------------------------------

  private async customerContext(tx: Tx, userId: string) {
    const [physicalOrders, digitalOrders, loyalty, account] = await Promise.all([
      tx.order.count({ where: { userId, status: { not: "CANCELLED" } } }),
      tx.digitalOrder.count({ where: { userId, status: { not: "CANCELLED" } } }),
      tx.loyaltyAccount.findUnique({ where: { userId }, select: { tier: true } }),
      tx.user.findUnique({ where: { id: userId }, select: { email: true, phone: true, normalizedPhone: true } }),
    ]);
    return { isNewCustomer: physicalOrders + digitalOrders === 0, tier: loyalty?.tier ?? "BRONZE", email: account?.email ?? null, phone: account?.normalizedPhone ?? account?.phone ?? null };
  }

  private async resolveCode(tx: Tx, raw: string, now: Date): Promise<{ code: ResolvedCode; campaign: CampaignWithConfig }> {
    const normalized = codeOf(raw);
    if (!normalized) throw new BadRequestException("Enter a promo code.");
    const code = await tx.promoCode.findUnique({
      where: { code: normalized },
      include: { campaign: { include: CAMPAIGN_INCLUDE } },
    });
    if (!code) throw new BadRequestException("This promo code is not valid.");
    if (!code.isActive) throw new BadRequestException("This promo code is no longer available.");
    if (!withinWindow(now, code.startsAt, code.endsAt)) throw new BadRequestException("This promo code has expired.");
    const campaign = code.campaign;
    if (campaign.status === "PAUSED") throw new BadRequestException("This promo code is paused right now.");
    if (campaign.status !== "ACTIVE") throw new BadRequestException("This promo code is not valid or has expired.");
    if (!withinWindow(now, campaign.startsAt, campaign.endsAt)) {
      throw new BadRequestException(campaign.endsAt && campaign.endsAt <= now ? "This promo code has expired." : "This promo code is not active yet.");
    }
    return {
      code: {
        id: code.id,
        code: code.code,
        campaignId: code.campaignId,
        title: code.title,
        perCustomerLimit: code.perCustomerLimit,
        totalUsageLimit: code.totalUsageLimit,
        startsAt: code.startsAt,
        endsAt: code.endsAt,
      },
      campaign,
    };
  }

  /**
   * Read-only eligibility state. An automatic campaign that is exhausted is
   * simply not offered, while an explicit promo code reports why it failed.
   */
  private async usageState(tx: Tx, campaigns: CampaignWithConfig[], code: ResolvedCode | null, userId: string, tier: string, isNewCustomer: boolean, email: string | null = null, phone: string | null = null) {
    const scopeKeys = [
      ...campaigns.map((campaign) => `campaign:${campaign.id}`),
      ...(code ? [`code:${code.id}`] : []),
    ];
    const counters = await tx.discountUsageCounter.findMany({ where: { scopeKey: { in: scopeKeys } } });
    const counterMap = new Map(counters.map((counter) => [counter.scopeKey, counter]));
    const customerCounts = await tx.promoRedemption.groupBy({
      by: ["campaignId"],
      where: {
        userId,
        campaignId: { in: campaigns.map((campaign) => campaign.id) },
        status: { in: ["RESERVED", "REDEEMED"] },
      },
      _count: { _all: true },
    });
    const customerMap = new Map(customerCounts.map((row) => [row.campaignId, row._count._all]));
    const codeCustomerCount = code
      ? await tx.promoRedemption.count({ where: { promoCodeId: code.id, userId, status: { in: ["RESERVED", "REDEEMED"] } } })
      : 0;

    const blockers = new Map<string, string>();
    for (const campaign of campaigns) {
      const counter = counterMap.get(`campaign:${campaign.id}`);
      const used = counter?.usedCount ?? 0;
      if (campaign.totalUsageLimit !== null && used >= campaign.totalUsageLimit) {
        blockers.set(campaign.id, `“${campaign.name}” has reached its usage limit.`);
      } else if (campaign.perCustomerLimit !== null && (customerMap.get(campaign.id) ?? 0) >= campaign.perCustomerLimit) {
        blockers.set(campaign.id, `You have already used “${campaign.name}”.`);
      } else if (campaign.discountBudgetPaisa !== null && (counter?.discountPaisa ?? BigInt(0)) >= campaign.discountBudgetPaisa) {
        blockers.set(campaign.id, `The discount budget for “${campaign.name}” is used up.`);
      } else if ((campaign.newCustomersOnly || campaign.firstOrderOnly) && !isNewCustomer) {
        blockers.set(campaign.id, `“${campaign.name}” is available for first orders only.`);
      } else if (campaign.loyaltyTiers.length && !campaign.loyaltyTiers.includes(tier as never)) {
        blockers.set(campaign.id, `“${campaign.name}” is available for ${campaign.loyaltyTiers.join(", ")} members.`);
      } else if (!contactMatches({ emails: campaign.eligibleEmails, phones: campaign.eligiblePhones ?? [], email, phone })) {
        blockers.set(campaign.id, `“${campaign.name}” is not available for this account.`);
      }
    }

    let codeBlocker: string | null = null;
    if (code) {
      const counter = counterMap.get(`code:${code.id}`);
      const codeCampaign = campaigns.find((campaign) => campaign.id === code.campaignId);
      if (code.totalUsageLimit !== null && (counter?.usedCount ?? 0) >= code.totalUsageLimit) {
        codeBlocker = "This promo code has reached its usage limit.";
      } else if (codeCustomerCount >= (code.perCustomerLimit ?? codeCampaign?.perCustomerLimit ?? 1)) {
        codeBlocker = "You have already used this promo code.";
      } else if (codeCampaign && blockers.has(codeCampaign.id)) {
        codeBlocker = blockers.get(codeCampaign.id)!;
      }
    }

    return { counterMap, blockers, codeBlocker };
  }

  private candidateFor(
    campaign: CampaignWithConfig,
    code: ResolvedCode | null,
    lines: PricingLine[],
    counter: { discountPaisa: bigint } | undefined,
  ): PricingCandidate | null {
    const includes = campaign.eligibility.filter((row) => row.mode === "INCLUDE");
    const excludes = campaign.eligibility.filter((row) => row.mode === "EXCLUDE");
    // Seller coupon scope: a coupon owned by a seller (sellerProfileId set)
    // applies ONLY to that seller's own lines. This holds even when the
    // coupon has no eligibility rows, so a seller coupon can never discount
    // another store's products. Platform coupons (no seller owner) stay
    // marketplace-wide.
    let eligibleLines = lines.filter(
      (line) => !campaign.sellerProfileId || line.sellerId === campaign.sellerProfileId,
    );
    eligibleLines = eligibleLines.filter((line) => !excludes.some((row) => matchesTarget(row.kind, row.targetId, line)));
    if (includes.length) {
      eligibleLines = eligibleLines.filter((line) => includes.some((row) => matchesTarget(row.kind, row.targetId, line)));
    }

    let minOrderPaisa = campaign.minOrderPaisa;
    let phase: DiscountPhase;
    const bundleRules = campaign.rules.filter((rule) => rule.type === "BUNDLE");
    const quantityRules = campaign.rules.filter((rule) => rule.type === "QUANTITY");
    const minOrderRules = campaign.rules.filter((rule) => rule.type === "MIN_ORDER");

    for (const rule of minOrderRules) {
      const threshold = BigInt(Math.max(rule.threshold, 0));
      if (threshold > minOrderPaisa) minOrderPaisa = threshold;
    }

    // Minimum quantity counts every eligible item in the order (across the
    // products this coupon applies to), not a single line's quantity.
    for (const rule of quantityRules) {
      const totalItems = eligibleLines.reduce((sum, line) => sum + line.quantity, 0);
      if (totalItems < Math.max(rule.threshold, 1)) return null;
    }
    for (const rule of bundleRules) {
      const targets = targetsOf(rule.targets);
      const matched = eligibleLines.filter((line) => targets.some((target) => matchesBundleTarget(target, line)));
      if (matched.length < Math.max(rule.threshold, 1)) return null;
      eligibleLines = matched;
    }

    if (!eligibleLines.length) return null;

    if (campaign.loyaltyTiers.length) phase = "LOYALTY";
    else if (code) phase = "PROMO";
    else if (includes.length || campaign.rules.length) phase = "PRODUCT";
    else phase = "CAMPAIGN";

    const noTargeting = includes.length === 0 && campaign.rules.length === 0;
    const budgetRemaining =
      campaign.discountBudgetPaisa === null
        ? null
        : campaign.discountBudgetPaisa - (counter?.discountPaisa ?? BigInt(0));

    return {
      campaignId: campaign.id,
      name: campaign.name,
      phase,
      kind: campaign.kind as DiscountValueKind,
      value: campaign.value,
      buyQuantity: campaign.buyQuantity,
      getQuantity: campaign.getQuantity,
      getDiscountPercent: campaign.getDiscountPercent,
      applyBasis: campaign.applyDiscountTo as "ACTUAL" | "DISCOUNTED",
      maxDiscountPaisa: campaign.maxDiscountPaisa,
      minOrderPaisa,
      stackable: campaign.stackable,
      priority: campaign.priority,
      promoCodeId: code?.id ?? null,
      code: code?.code ?? null,
      lineKeys: noTargeting ? null : eligibleLines.map((line) => line.key),
      budgetPaisa: budgetRemaining,
      combineWithProductDiscounts: campaign.combineWithProductDiscounts ?? true,
      combineWithOrderDiscounts: campaign.combineWithOrderDiscounts ?? true,
      combineWithShippingDiscounts: campaign.combineWithShippingDiscounts ?? true,
    };
  }

  /**
   * Resolve every eligible campaign for this cart and price it. All amounts are
   * computed here; nothing supplied by a browser is trusted.
   */
  async quote(
    tx: Tx,
    input: { userId: string; channel: "PHYSICAL" | "DIGITAL"; lines: PricingLine[]; promoCode?: string | null; paymentMethod?: string | null },
  ): Promise<PricedCart> {
    if (!input.lines.length) throw new BadRequestException("There is nothing to price.");
    const categoryIds = [...new Set(input.lines.map((line) => line.categoryId).filter((id): id is string => Boolean(id)))];
    if (categoryIds.length) {
      const rows = await tx.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true, parentId: true } });
      const parentOf = new Map(rows.map((row) => [row.id, row.parentId]));
      for (const line of input.lines) {
        if (!line.categoryId) continue;
        const path: string[] = [];
        let cursor: string | null | undefined = line.categoryId;
        const seen = new Set<string>();
        while (cursor && !seen.has(cursor)) {
          seen.add(cursor);
          path.unshift(cursor);
          cursor = parentOf.get(cursor) ?? null;
        }
        line.categoryPathIds = path;
      }
    }
    const now = new Date();
    let resolvedCode: ResolvedCode | null = null;
    if (input.promoCode && input.promoCode.trim()) {
      const resolved = await this.resolveCode(tx, input.promoCode, now);
      resolvedCode = resolved.code;
      if (resolved.campaign.channel !== "ALL" && resolved.campaign.channel !== input.channel) {
        throw new BadRequestException("This promo code does not apply to this type of order.");
      }
      if (input.paymentMethod && resolved.campaign.paymentMethods.length && !resolved.campaign.paymentMethods.includes(input.paymentMethod)) {
        throw new BadRequestException("This coupon works only with a different payment method.");
      }
    }

    const campaigns = await tx.discountCampaign.findMany({
      where: {
        status: "ACTIVE",
        channel: { in: [input.channel, "ALL"] },
        OR: [
          { autoApply: true },
          ...(resolvedCode ? [{ id: resolvedCode.campaignId }] : []),
        ],
      },
      include: CAMPAIGN_INCLUDE,
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
    });
    if (!campaigns.length && !resolvedCode) return { price: priceCart({ lines: input.lines, candidates: [] }), promoCode: null, promoCodeId: null, shippingDiscountPercent: 0, shippingCampaignId: null, maxShippingDiscountPaisa: null, autoShippingCampaigns: [], combineWithShippingDiscounts: true, platformFundedCampaignIds: [] };

    const codeCampaignId = resolvedCode?.campaignId ?? null;
    const inWindowCampaigns = campaigns.filter((campaign) => withinWindow(now, campaign.startsAt, campaign.endsAt));
    if (resolvedCode && !inWindowCampaigns.some((campaign) => campaign.id === resolvedCode!.campaignId)) {
      throw new BadRequestException("This promo code has expired.");
    }

    const context = await this.customerContext(tx, input.userId);
    const { counterMap, blockers, codeBlocker } = await this.usageState(
      tx,
      inWindowCampaigns,
      resolvedCode,
      input.userId,
      context.tier,
      context.isNewCustomer,
      context.email,
      context.phone,
    );
    if (codeBlocker) throw new BadRequestException(codeBlocker);
    const activeCampaigns = inWindowCampaigns.filter(
      (campaign) => !blockers.has(campaign.id) || campaign.id === codeCampaignId,
    );

    const candidates: PricingCandidate[] = [];
    let promoCodeId: string | null = null;
    let appliedCode: string | null = null;
    for (const campaign of activeCampaigns) {
      const attachedCode = campaign.id === codeCampaignId ? resolvedCode : null;
      const candidate = this.candidateFor(campaign, attachedCode, input.lines, counterMap.get(`campaign:${campaign.id}`));
      if (!candidate) {
        if (attachedCode) throw new BadRequestException("This promo code does not apply to the items in this order.");
        continue;
      }
      if (candidates.some((row) => row.campaignId === candidate.campaignId)) continue;
      candidates.push(candidate);
      if (attachedCode) {
        promoCodeId = attachedCode.id;
        appliedCode = attachedCode.code;
      }
    }

    const price = priceCart({ lines: input.lines, candidates });

    if (resolvedCode && !price.applications.some((application) => application.promoCodeId === resolvedCode!.id)) {
      const skip = price.skipped.find((entry) => entry.campaignId === resolvedCode!.campaignId);
      if (skip?.reason === "MIN_ORDER") {
        const campaign = activeCampaigns.find((row) => row.id === resolvedCode!.campaignId);
        const minRule = campaign?.rules.find((rule) => rule.type === "MIN_ORDER");
        const effectiveMin = minRule ? BigInt(minRule.threshold) : (campaign?.minOrderPaisa ?? BigInt(0));
        throw new BadRequestException(`This code needs a minimum of ${money(effectiveMin)} on the products it applies to.`);
      }
      if (skip?.reason === "NOT_STACKABLE") {
        throw new BadRequestException("This code cannot be combined with the other discounts in your cart.");
      }
      if (skip?.reason === "BUDGET_EXHAUSTED") {
        throw new BadRequestException("The discount budget for this code is used up.");
      }
      throw new BadRequestException("This promo code could not be applied to this order.");
    }

    const appliedPromoCodeId = price.applications.some((row) => row.promoCodeId === promoCodeId) ? promoCodeId : null;
    const shippingCampaign = activeCampaigns.find(
      (campaign) => campaign.id === codeCampaignId && campaign.shippingDiscountPercent > 0 && price.applications.some((row) => row.campaignId === campaign.id),
    );
    // Automatic campaigns waive shipping too, even without a customer code.
    // The code campaign itself is excluded here; it is returned above.
    const autoShippingCampaigns = activeCampaigns
      .filter((campaign) => campaign.id !== codeCampaignId && campaign.autoApply && campaign.shippingDiscountPercent > 0)
      .map((campaign) => ({
        campaignId: campaign.id,
        shippingDiscountPercent: campaign.shippingDiscountPercent,
        maxShippingDiscountPaisa: campaign.maxShippingDiscountPaisa ?? null,
        sellerProfileId: campaign.sellerProfileId ?? null,
        combineWithShippingDiscounts: campaign.combineWithShippingDiscounts ?? true,
      }));
    return {
      price,
      promoCode: appliedCode,
      promoCodeId: appliedPromoCodeId,
      shippingDiscountPercent: shippingCampaign?.shippingDiscountPercent ?? 0,
      shippingCampaignId: shippingCampaign?.id ?? null,
      maxShippingDiscountPaisa: shippingCampaign?.maxShippingDiscountPaisa ?? null,
      autoShippingCampaigns,
      combineWithShippingDiscounts: shippingCampaign ? (shippingCampaign.combineWithShippingDiscounts ?? true) : true,
      platformFundedCampaignIds: activeCampaigns
        .filter((campaign) => campaign.sellerProfileId === null)
        .map((campaign) => campaign.id),
    };
  }

  private async nextSequence(tx: Tx, orderKey: string): Promise<number> {
    const latest = await tx.orderDiscount.findFirst({
      where: { orderKey },
      orderBy: { sequence: "desc" },
      select: { sequence: true },
    });
    return (latest?.sequence ?? 0) + 1;
  }

  /**
   * Reserve every coupon in the pricing result and snapshot it on the order.
   * Runs inside the order transaction: a failed checkout reserves nothing.
   */
  async applyToOrder(
    tx: Tx,
    input: {
      quote: PricedCart;
      userId: string;
      channel: "PHYSICAL" | "DIGITAL";
      orderKey: string;
      orderId?: string;
      digitalOrderId?: string;
      commitNow?: boolean;
      commitReason?: string;
      paymentMethod?: string | null;
    },
  ): Promise<void> {
    const applications = input.quote.price.applications;
    if (!applications.length) return;
    const campaignIds = [...new Set(applications.map((application) => application.campaignId))];
    const campaigns = await tx.discountCampaign.findMany({ where: { id: { in: campaignIds } } });
    const campaignMap = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
    const owner = await this.customerContext(tx, input.userId);
    if (!owner.isNewCustomer) {
      const restricted = campaigns.find((campaign) => campaign.newCustomersOnly || campaign.firstOrderOnly);
      if (restricted) throw new BadRequestException(`“${restricted.name}” is available for first orders only.`);
    }
    for (const campaign of campaigns) {
      if (!contactMatches({ emails: campaign.eligibleEmails, phones: campaign.eligiblePhones ?? [], email: owner.email, phone: owner.phone })) {
        throw new BadRequestException(`“${campaign.name}” is not available for this account.`);
      }
      // The discount snapshot must never be written for a payment method the
      // coupon does not allow. Checkout prices before it knows the method it
      // will finally use, so the order transaction re-checks here.
      if (input.paymentMethod && campaign.paymentMethods.length && !campaign.paymentMethods.includes(input.paymentMethod)) {
        throw new BadRequestException(`“${campaign.name}” works only with a different payment method.`);
      }
    }

    let sequence = await this.nextSequence(tx, input.orderKey);
    for (const application of applications) {
      const campaign = campaignMap.get(application.campaignId);
      if (!campaign) throw new BadRequestException("A discount in your cart is no longer available.");

      const previous = await tx.promoRedemption.count({
        where: {
          campaignId: campaign.id,
          userId: input.userId,
          status: { in: ["RESERVED", "REDEEMED"] },
        },
      });
      if (campaign.perCustomerLimit !== null && previous >= campaign.perCustomerLimit) {
        throw new BadRequestException(`You have already used “${campaign.name}”.`);
      }

      await this.consumeCounter(tx, {
        scopeKey: `campaign:${campaign.id}`,
        campaignId: campaign.id,
        limit: campaign.totalUsageLimit,
        budgetPaisa: campaign.discountBudgetPaisa,
        amountPaisa: application.amountPaisa,
        message: `“${campaign.name}” has reached its usage limit.`,
      });

      let code: { id: string; code: string; perCustomerLimit: number | null; totalUsageLimit: number | null } | null = null;
      if (application.promoCodeId) {
        const row = await tx.promoCode.findUnique({ where: { id: application.promoCodeId } });
        if (!row || !row.isActive) throw new BadRequestException("This promo code is no longer available.");
        const codeUses = await tx.promoRedemption.count({
          where: { promoCodeId: row.id, userId: input.userId, status: { in: ["RESERVED", "REDEEMED"] } },
        });
        const codeLimit = row.perCustomerLimit ?? campaign.perCustomerLimit;
        if (codeLimit !== null && codeLimit !== undefined && codeUses >= codeLimit) {
          throw new BadRequestException("You have already used this promo code.");
        }
        await this.consumeCounter(tx, {
          scopeKey: `code:${row.id}`,
          campaignId: campaign.id,
          promoCodeId: row.id,
          limit: row.totalUsageLimit,
          budgetPaisa: campaign.discountBudgetPaisa,
          amountPaisa: application.amountPaisa,
          message: "This promo code has reached its usage limit.",
        });
        code = { id: row.id, code: row.code, perCustomerLimit: row.perCustomerLimit, totalUsageLimit: row.totalUsageLimit };
      }

      await tx.promoRedemption.create({
        data: {
          campaignId: campaign.id,
          promoCodeId: code?.id ?? null,
          userId: input.userId,
          channel: input.channel,
          orderKey: input.orderKey,
          orderId: input.orderId ?? null,
          digitalOrderId: input.digitalOrderId ?? null,
          status: input.commitNow ? "REDEEMED" : "RESERVED",
          discountPaisa: application.amountPaisa,
          subtotalPaisa: input.quote.price.subtotalPaisa,
          codeSnapshot: code?.code ?? null,
          committedAt: input.commitNow ? new Date() : null,
          breakdown: {
            phase: application.phase,
            label: application.label,
            kind: application.kind,
            value: application.value,
            sequence: application.sequence,
            commitReason: input.commitNow ? input.commitReason ?? null : null,
          },
        },
      });

      await tx.orderDiscount.create({
        data: {
          orderKey: input.orderKey,
          orderId: input.orderId ?? null,
          digitalOrderId: input.digitalOrderId ?? null,
          campaignId: campaign.id,
          promoCodeId: code?.id ?? null,
          phase: application.phase,
          sequence,
          label: application.label,
          kind: application.kind,
          value: application.value,
          code: code?.code ?? null,
          basePaisa: application.basePaisa,
          amountPaisa: application.amountPaisa,
          lineKeys: application.lineKeys,
          breakdown: {
            stackable: application.stackable,
            subtotalPaisa: input.quote.price.subtotalPaisa.toString(),
            discountPaisa: input.quote.price.discountPaisa.toString(),
            totalPaisa: input.quote.price.totalPaisa.toString(),
          },
        },
      });
      sequence += 1;
    }
  }

  private async consumeCounter(
    tx: Tx,
    input: { scopeKey: string; campaignId: string; promoCodeId?: string; limit: number | null; budgetPaisa?: bigint | null; amountPaisa: bigint; message: string },
  ) {
    const counter = await tx.discountUsageCounter.upsert({
      where: { scopeKey: input.scopeKey },
      create: { scopeKey: input.scopeKey, campaignId: input.campaignId, promoCodeId: input.promoCodeId ?? null, usedCount: 0 },
      update: {},
    });
    const where: Prisma.DiscountUsageCounterWhereInput = { id: counter.id };
    if (input.limit !== null) where.usedCount = { lt: input.limit };
    if (input.budgetPaisa != null) {
      // No amount may take the campaign past its taka budget. Decimal text
      // is cast directly so a very large budget is not rounded.
      const fits = await tx.$queryRaw<Array<{ fits: boolean }>>`
        SELECT ("discountPaisa" + ${input.amountPaisa}::bigint) <= (${input.budgetPaisa}::bigint) AS fits
        FROM "DiscountUsageCounter" WHERE "id" = ${counter.id}`;
      if (!fits[0]?.fits) {
        throw new ConflictException("The discount budget for this offer is used up.");
      }
      where.discountPaisa = { lte: input.budgetPaisa - input.amountPaisa };
    }
    const updated = await tx.discountUsageCounter.updateMany({
      where,
      data: { usedCount: { increment: 1 }, discountPaisa: { increment: input.amountPaisa } },
    });
    if (updated.count !== 1) {
      throw new ConflictException(
        input.budgetPaisa != null
          ? "The discount budget for this offer is used up."
          : input.message,
      );
    }
  }

  /** Verified payment: the reservation becomes a final redemption. */
  async commit(tx: Tx, orderKey: string): Promise<void> {
    await tx.promoRedemption.updateMany({
      where: { orderKey, status: "RESERVED" },
      data: { status: "REDEEMED", committedAt: new Date() },
    });
  }

  /**
   * Cancellation or refund. Usage is restored only when the campaign allows it;
   * a reservation that never got paid is always released back to capacity.
   */
  async release(tx: Tx, orderKey: string, options: { reason: string; refund?: boolean }): Promise<number> {
    const redemptions = await tx.promoRedemption.findMany({
      where: { orderKey, status: { in: ["RESERVED", "REDEEMED"] } },
      include: { campaign: { select: { id: true, restoreOnRefund: true } }, promoCode: { select: { id: true } } },
    });
    let released = 0;
    for (const redemption of redemptions) {
      const restore = redemption.status === "RESERVED" || !options.refund || redemption.campaign.restoreOnRefund;
      if (!restore) continue;
      // Claim the status transition first: only the release that actually
      // moves the row out of RESERVED/REDEEMED restores capacity. A
      // concurrent release (for example the payment-window sweep racing
      // the cancel) must not restore the usage counter twice.
      const claimed = await tx.promoRedemption.updateMany({
        where: { id: redemption.id, status: redemption.status },
        data: { status: "RELEASED", releasedAt: new Date(), releaseReason: options.reason },
      });
      if (claimed.count !== 1) continue;
      for (const scopeKey of [
        `campaign:${redemption.campaignId}`,
        ...(redemption.promoCodeId ? [`code:${redemption.promoCodeId}`] : []),
      ]) {
        const restored = await tx.discountUsageCounter.updateMany({
          where: { scopeKey, usedCount: { gt: 0 } },
          data: { usedCount: { decrement: 1 }, discountPaisa: { decrement: redemption.discountPaisa } },
        });
        if (restored.count !== 1) throw new ConflictException("Coupon capacity is inconsistent; cannot restore usage.");
      }
      released += 1;
    }
    return released;
  }

  // -------------------------------------------------------------------------
  // Customer surfaces
  // -------------------------------------------------------------------------

  private authAdmin(authorization?: string) {
    return this.auth.admin(authorization);
  }

  async customer(authorization?: string) {
    return this.auth.customer(authorization);
  }

  private offerView(
    code: { id: string; campaignId: string; code: string; title: string | null; endsAt: Date | null; campaign: CampaignWithConfig },
    collected: boolean,
  ) {
    return {
      id: code.id,
      campaignId: code.campaignId,
      code: code.code,
      title: code.title ?? code.campaign.name,
      description: code.campaign.description,
      discountType: code.campaign.kind === "PERCENT" ? "PERCENT" : "FLAT",
      discountValue: code.campaign.value,
      minSpendPaisa: code.campaign.minOrderPaisa.toString(),
      maxDiscountPaisa: code.campaign.maxDiscountPaisa?.toString() ?? null,
      expiresAt: (code.endsAt ?? code.campaign.endsAt)?.toISOString() ?? null,
      channel: code.campaign.channel,
      terms: code.campaign.terms,
      loyaltyTiers: code.campaign.loyaltyTiers,
      newCustomersOnly: code.campaign.newCustomersOnly,
      firstOrderOnly: code.campaign.firstOrderOnly,
      shippingDiscountPercent: code.campaign.shippingDiscountPercent,
      tags: code.campaign.tags,
      eligiblePhones: code.campaign.eligiblePhones ?? [],
      combineWithProductDiscounts: code.campaign.combineWithProductDiscounts ?? true,
      combineWithOrderDiscounts: code.campaign.combineWithOrderDiscounts ?? true,
      combineWithShippingDiscounts: code.campaign.combineWithShippingDiscounts ?? true,
      collected,
    };
  }

  async offers(authorization?: string) {
    const customer = await this.customer(authorization);
    const now = new Date();
    const codes = await this.prisma.promoCode.findMany({
      where: {
        isActive: true,
        campaign: {
          status: "ACTIVE",
          walletVisible: true,
          OR: [{ startsAt: null }, { startsAt: { lte: now } }],
          AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
        },
        AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
      },
      include: { campaign: { include: CAMPAIGN_INCLUDE } },
      orderBy: { createdAt: "asc" },
      take: 60,
    });
    const collected = new Set(
      (await this.prisma.couponCollection.findMany({ where: { userId: customer.userId }, select: { promoCodeId: true } })).map(
        (row) => row.promoCodeId,
      ),
    );
    return {
      coupons: codes.map((code) => this.offerView(code, collected.has(code.id))),
      checkoutRedemptionEnabled: true,
      notice: "Codes are verified by the ANAN pricing engine at checkout. The amount you see here is the rule; the server recalculates the final discount.",
    };
  }

  async wallet(authorization?: string) {
    const customer = await this.customer(authorization);
    const now = new Date();
    const collections = await this.prisma.couponCollection.findMany({
      where: { userId: customer.userId },
      include: { promoCode: { include: { campaign: { include: CAMPAIGN_INCLUDE } } } },
      orderBy: { collectedAt: "desc" },
      take: 80,
    });
    const redemptions = await this.prisma.promoRedemption.findMany({
      where: { userId: customer.userId },
      include: { campaign: { select: { name: true, channel: true } }, promoCode: { select: { code: true } } },
      orderBy: { reservedAt: "desc" },
      take: 50,
    });
    const usedCodes = new Set(redemptions.filter((row) => row.status === "REDEEMED" && row.codeSnapshot).map((row) => row.codeSnapshot!));

    const stillValid = (row: (typeof collections)[number]) => {
      const endsAt = row.promoCode.endsAt ?? row.promoCode.campaign.endsAt;
      return (
        row.promoCode.isActive &&
        row.promoCode.campaign.status === "ACTIVE" &&
        withinWindow(now, row.promoCode.campaign.startsAt, row.promoCode.campaign.endsAt) &&
        withinWindow(now, row.promoCode.startsAt, row.promoCode.endsAt) &&
        !(endsAt && endsAt.getTime() <= now.getTime())
      );
    };
    return {
      available: collections
        .filter((row) => stillValid(row) && !usedCodes.has(row.promoCode.code))
        .map((row) => ({ ...this.offerView(row.promoCode, true), collectedAt: row.collectedAt.toISOString() })),
      used: redemptions
        .filter((row) => row.status === "REDEEMED")
        .map((row) => ({
          id: row.id,
          code: row.codeSnapshot ?? row.promoCode?.code ?? null,
          label: row.campaign.name,
          discountPaisa: row.discountPaisa.toString(),
          channel: row.channel,
          orderKey: row.orderKey,
          usedAt: row.committedAt?.toISOString() ?? row.reservedAt.toISOString(),
        })),
      expired: collections
        .filter((row) => !stillValid(row) && !usedCodes.has(row.promoCode.code))
        .map((row) => ({
          ...this.offerView(row.promoCode, true),
          reason: row.promoCode.isActive ? "EXPIRED" : "REVOKED",
        })),
    };
  }

  async collect(authorization: string | undefined, rawCode: string) {
    const customer = await this.customer(authorization);
    const now = new Date();
    const code = await this.prisma.promoCode.findUnique({
      where: { code: codeOf(rawCode) },
      include: { campaign: true },
    });
    if (!code || !code.isActive) throw new NotFoundException("That promo code was not found.");
    if (!code.campaign.walletVisible) throw new BadRequestException("This offer is not collectible.");
    if (code.campaign.status !== "ACTIVE") throw new BadRequestException("This offer is not active.");
    if (!withinWindow(now, code.campaign.startsAt, code.campaign.endsAt) || !withinWindow(now, code.startsAt, code.endsAt)) {
      throw new BadRequestException("This offer has expired.");
    }
    if (code.campaign.loyaltyTiers.length) {
      const loyalty = await this.prisma.loyaltyAccount.findUnique({ where: { userId: customer.userId }, select: { tier: true } });
      if (!loyalty || !code.campaign.loyaltyTiers.includes(loyalty.tier)) {
        throw new ForbiddenException(`This offer is for ${code.campaign.loyaltyTiers.join(", ")} members.`);
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, customer.sessionId);
      await tx.couponCollection.upsert({
      where: { userId_promoCodeId: { userId: customer.userId, promoCodeId: code.id } },
      create: { userId: customer.userId, promoCodeId: code.id },
      update: {},
      });
    });
    return { collected: true, code: code.code, message: "Added to your coupon wallet." };
  }

  async collectRemove(authorization: string | undefined, codeId: string) {
    const customer = await this.customer(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, customer.sessionId);
      return tx.couponCollection.deleteMany({ where: { userId: customer.userId, promoCodeId: codeId } });
    });
    return { removed: result.count === 1, message: result.count === 1 ? "Removed from your wallet." : "That coupon is not in your wallet." };
  }

  /** Build digital cart lines once, for both preview and checkout. */
  async digitalLinesFor(planIds: string[], quantities: Map<string, number>): Promise<{ lines: PricingLine[]; plans: Array<{ id: string; name: string; productId: string; pricePaisa: bigint; costPaisa: bigint; typeCode: string }> }> {
    const plans = await this.prisma.digitalPlan.findMany({
      where: { id: { in: planIds }, isActive: true, product: { status: "APPROVED", type: { isActive: true } } },
      include: { product: { select: { id: true, nameEn: true, type: { select: { code: true } } } } },
    });
    if (plans.length !== planIds.length) throw new NotFoundException("One of the selected plans is no longer available.");
    return {
      plans: plans.map((plan) => ({
        id: plan.id,
        name: plan.name,
        productId: plan.productId,
        pricePaisa: plan.pricePaisa,
        costPaisa: plan.costPaisa,
        typeCode: plan.product.type.code,
      })),
      lines: plans.map((plan) => ({
        key: plan.id,
        channel: "DIGITAL" as const,
        productId: plan.productId,
        planId: plan.id,
        typeCode: plan.product.type.code,
        name: `${plan.product.nameEn} — ${plan.name}`,
        unitPricePaisa: plan.pricePaisa,
        quantity: quantities.get(plan.id) ?? 1,
      })),
    };
  }

  async previewQuote(authorization: string | undefined, input: { channel: "PHYSICAL" | "DIGITAL"; promoCode?: string; items?: Array<{ planId: string; quantity?: number }> }) {
    const customer = await this.customer(authorization);
    if (input.channel === "DIGITAL") {
      if (!input.items?.length) throw new BadRequestException("Choose at least one plan to price.");
      const quantities = new Map(input.items.map((item) => [item.planId, item.quantity ?? 1]));
      const { lines } = await this.digitalLinesFor([...quantities.keys()], quantities);
      const quote = await this.prisma.$transaction(
        (tx) => this.quote(tx, { userId: customer.userId, channel: "DIGITAL", lines, promoCode: input.promoCode }),
        { isolationLevel: "Serializable" },
      );
      return { quote: { ...serializePrice(quote.price), promoCode: quote.promoCode } };
    }

    const cart = await this.prisma.cartItem.findMany({
      where: { userId: customer.userId },
      include: {
        product: { select: { id: true, nameEn: true, pricePaisa: true, categoryId: true, sellerId: true } },
        variant: { select: { id: true, pricePaisa: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    if (!cart.length) throw new BadRequestException("Your cart is empty.");
    const lines: PricingLine[] = cart.map((item) => ({
      // The same line key and effective price the checkout uses, so a promo
      // preview for two variants of one product matches the order.
      key: `${item.productId}:${item.variant?.id ?? "base"}`,
      channel: "PHYSICAL",
      productId: item.productId,
      categoryId: item.product.categoryId,
      sellerId: item.product.sellerId,
      name: item.product.nameEn,
      unitPricePaisa: item.variant?.pricePaisa ?? item.product.pricePaisa,
      quantity: item.quantity,
    }));
    const quote = await this.prisma.$transaction(
      (tx) => this.quote(tx, { userId: customer.userId, channel: "PHYSICAL", lines, promoCode: input.promoCode }),
      { isolationLevel: "Serializable" },
    );
    return { quote: { ...serializePrice(quote.price), promoCode: quote.promoCode } };
  }

  // -------------------------------------------------------------------------
  // Admin console
  // -------------------------------------------------------------------------

  async adminSummary(authorization?: string) {
    await this.authAdmin(authorization);
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const [campaigns, codes, redemptions, discountAgg, monthAgg, topGroups] = await Promise.all([
      this.prisma.discountCampaign.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.promoCode.groupBy({ by: ["isActive"], _count: { _all: true } }),
      this.prisma.promoRedemption.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.orderDiscount.aggregate({ _sum: { amountPaisa: true }, _count: { _all: true } }),
      this.prisma.orderDiscount.aggregate({ where: { createdAt: { gte: monthStart } }, _sum: { amountPaisa: true }, _count: { _all: true } }),
      this.prisma.orderDiscount.groupBy({
        by: ["campaignId"],
        _sum: { amountPaisa: true },
        _count: { _all: true },
        orderBy: { _sum: { amountPaisa: "desc" } },
        take: 5,
      }),
    ]);
    const campaignNames = await this.prisma.discountCampaign.findMany({
      where: { id: { in: topGroups.map((row) => row.campaignId ?? "").filter(Boolean) } },
      select: { id: true, name: true },
    });
    const nameMap = new Map(campaignNames.map((row) => [row.id, row.name]));
    const campaignCount = (status: string) => campaigns.find((row) => row.status === status)?._count._all ?? 0;
    const redemptionCount = (status: string) => redemptions.find((row) => row.status === status)?._count._all ?? 0;

    return {
      campaigns: {
        total: campaigns.reduce((sum, row) => sum + row._count._all, 0),
        active: campaignCount("ACTIVE"),
        draft: campaignCount("DRAFT"),
        paused: campaignCount("PAUSED"),
        expired: campaignCount("EXPIRED"),
      },
      codes: {
        total: codes.reduce((sum, row) => sum + row._count._all, 0),
        active: codes.find((row) => row.isActive)?._count._all ?? 0,
      },
      redemptions: {
        reserved: redemptionCount("RESERVED"),
        redeemed: redemptionCount("REDEEMED"),
        released: redemptionCount("RELEASED"),
      },
      discount: {
        orders: discountAgg._count._all,
        totalDiscountPaisa: (discountAgg._sum.amountPaisa ?? BigInt(0)).toString(),
        thisMonthPaisa: (monthAgg._sum.amountPaisa ?? BigInt(0)).toString(),
        thisMonthOrders: monthAgg._count._all,
      },
      topCampaigns: topGroups.map((row) => ({
        campaignId: row.campaignId,
        name: row.campaignId ? nameMap.get(row.campaignId) ?? "Deleted campaign" : "Unattributed",
        discountPaisa: (row._sum.amountPaisa ?? BigInt(0)).toString(),
        orders: row._count._all,
      })),
      abuse: await this.abuseSignals(authorization),
    };
  }

  /** Same phone, different accounts, same promotion — a manual review signal. */
  private async abuseSignals(authorization?: string) {
    await this.authAdmin(authorization);
    const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const rows = await this.prisma.promoRedemption.findMany({
      where: { reservedAt: { gte: since }, status: { in: ["RESERVED", "REDEEMED"] } },
      include: { user: { select: { id: true, phone: true } }, campaign: { select: { name: true } } },
      take: 3000,
    });
    const byPhone = new Map<string, { phone: string; users: Set<string>; campaigns: Set<string>; redemptions: number }>();
    for (const row of rows) {
      if (!row.user.phone) continue;
      const entry = byPhone.get(row.user.phone) ?? { phone: row.user.phone, users: new Set<string>(), campaigns: new Set<string>(), redemptions: 0 };
      entry.users.add(row.user.id);
      entry.campaigns.add(row.campaign.name);
      entry.redemptions += 1;
      byPhone.set(row.user.phone, entry);
    }
    return [...byPhone.values()]
      .filter((entry) => entry.users.size > 1)
      .slice(0, 10)
      .map((entry) => ({
        phone: entry.phone,
        accounts: entry.users.size,
        redemptions: entry.redemptions,
        campaigns: [...entry.campaigns],
      }));
  }

  async listCampaigns(authorization?: string) {
    await this.authAdmin(authorization);
    const campaigns = await this.prisma.discountCampaign.findMany({
      include: {
        ...CAMPAIGN_INCLUDE,
        _count: { select: { codes: true, redemptions: true } },
        counters: { select: { scopeKey: true, usedCount: true, discountPaisa: true } },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 100,
    });
    const usage = await this.prisma.orderDiscount.groupBy({
      by: ["campaignId"],
      _sum: { amountPaisa: true },
      _count: { _all: true },
    });
    const usageMap = new Map(usage.map((row) => [row.campaignId, row]));
    return {
      campaigns: campaigns.map((campaign) => ({
        ...this.campaignView(campaign),
        codeCount: campaign._count.codes,
        redemptionCount: campaign._count.redemptions,
        usedCount: campaign.counters.find((row) => row.scopeKey === `campaign:${campaign.id}`)?.usedCount ?? 0,
        discountPaisa: (usageMap.get(campaign.id)?._sum.amountPaisa ?? BigInt(0)).toString(),
        orders: usageMap.get(campaign.id)?._count._all ?? 0,
        codes: campaign.codes.map((code) => this.codeView(code)),
      })),
    };
  }

  private campaignView(campaign: CampaignWithConfig) {
    return {
      id: campaign.id,
      name: campaign.name,
      description: campaign.description,
      channel: campaign.channel,
      kind: campaign.kind,
      value: campaign.value,
      buyQuantity: campaign.buyQuantity,
      getQuantity: campaign.getQuantity,
      getDiscountPercent: campaign.getDiscountPercent,
      shippingDiscountPercent: campaign.shippingDiscountPercent,
      maxShippingDiscountPaisa: campaign.maxShippingDiscountPaisa?.toString() ?? null,
      applyDiscountTo: campaign.applyDiscountTo,
      eligibleEmails: campaign.eligibleEmails,
      eligiblePhones: campaign.eligiblePhones ?? [],
      combineWithProductDiscounts: campaign.combineWithProductDiscounts ?? true,
      combineWithOrderDiscounts: campaign.combineWithOrderDiscounts ?? true,
      combineWithShippingDiscounts: campaign.combineWithShippingDiscounts ?? true,
      paymentMethods: campaign.paymentMethods,
      firstOrderOnly: campaign.firstOrderOnly,
      tags: campaign.tags,
      sellerProfileId: campaign.sellerProfileId,
      ownerType: campaign.sellerProfileId ? "SELLER" : "PLATFORM",
      maxDiscountPaisa: campaign.maxDiscountPaisa?.toString() ?? null,
      minOrderPaisa: campaign.minOrderPaisa.toString(),
      priority: campaign.priority,
      stackable: campaign.stackable,
      autoApply: campaign.autoApply,
      walletVisible: campaign.walletVisible,
      newCustomersOnly: campaign.newCustomersOnly,
      loyaltyTiers: campaign.loyaltyTiers,
      status: campaign.status,
      startsAt: campaign.startsAt?.toISOString() ?? null,
      endsAt: campaign.endsAt?.toISOString() ?? null,
      totalUsageLimit: campaign.totalUsageLimit,
      perCustomerLimit: campaign.perCustomerLimit,
      discountBudgetPaisa: campaign.discountBudgetPaisa?.toString() ?? null,
      restoreOnRefund: campaign.restoreOnRefund,
      terms: campaign.terms,
      createdAt: campaign.createdAt.toISOString(),
      eligibility: campaign.eligibility.map((row) => ({ id: row.id, kind: row.kind, targetId: row.targetId, mode: row.mode })),
      rules: campaign.rules.map((rule) => ({ id: rule.id, type: rule.type, threshold: rule.threshold, targets: targetsOf(rule.targets) })),
    };
  }

  private codeView(code: { id: string; code: string; title: string | null; isActive: boolean; totalUsageLimit: number | null; perCustomerLimit: number | null; startsAt: Date | null; endsAt: Date | null; createdAt: Date }) {
    return {
      id: code.id,
      code: code.code,
      title: code.title,
      isActive: code.isActive,
      totalUsageLimit: code.totalUsageLimit,
      perCustomerLimit: code.perCustomerLimit,
      startsAt: code.startsAt?.toISOString() ?? null,
      endsAt: code.endsAt?.toISOString() ?? null,
      createdAt: code.createdAt.toISOString(),
    };
  }

  private normalizeCouponFields(input: Record<string, unknown>) {
    const kind = typeof input.kind === "string" ? input.kind : "";
    const value = typeof input.value === "number" ? input.value : undefined;
    if (kind === "PERCENT" && (value === undefined || value < 1 || value > 100)) {
      throw new BadRequestException("A percentage discount must be between 1 and 100.");
    }
    if ((kind === "FIXED" || kind === "FIXED_PRICE") && (value === undefined || value < 1)) {
      throw new BadRequestException("Enter a discount amount of at least ৳0.01.");
    }
    if (kind === "BUY_X_GET_Y") {
      const buy = typeof input.buyQuantity === "number" ? input.buyQuantity : 0;
      const get = typeof input.getQuantity === "number" ? input.getQuantity : 0;
      if (buy < 1 || get < 1) throw new BadRequestException("Buy X Get Y needs Buy and Get quantities.");
    }
    const shippingPercent = typeof input.shippingDiscountPercent === "number" ? input.shippingDiscountPercent : 0;
    if (shippingPercent < 0 || shippingPercent > 100) throw new BadRequestException("Shipping discount must be between 0 and 100 percent.");
    const maxShipping = input.maxShippingDiscountPaisa;
    if (maxShipping !== undefined && maxShipping !== null && (typeof maxShipping !== "number" || !Number.isFinite(maxShipping) || maxShipping < 0)) {
      throw new BadRequestException("Maximum shipping discount cannot be negative.");
    }
    const phones = Array.isArray(input.eligiblePhones)
      ? [...new Set(input.eligiblePhones.filter((value): value is string => typeof value === "string").map((value) => normalizePhone(value)).filter(Boolean))].slice(0, 200)
      : [];
    const emails = Array.isArray(input.eligibleEmails)
      ? [...new Set(input.eligibleEmails.filter((value): value is string => typeof value === "string").map((value) => value.trim().toLowerCase()).filter(Boolean))]
      : [];
    const methods = Array.isArray(input.paymentMethods)
      ? [...new Set(input.paymentMethods.filter((value): value is string => typeof value === "string").map((value) => value.trim().toUpperCase()).filter(Boolean))]
      : [];
    const tags = Array.isArray(input.tags)
      ? [...new Set(input.tags.filter((value): value is string => typeof value === "string").map((value) => value.trim()).filter(Boolean))].slice(0, 20)
      : [];
    return {
      buyQuantity: kind === "BUY_X_GET_Y" ? Math.trunc(input.buyQuantity as number) : null,
      getQuantity: kind === "BUY_X_GET_Y" ? Math.trunc(input.getQuantity as number) : null,
      getDiscountPercent: kind === "BUY_X_GET_Y" ? Math.trunc(typeof input.getDiscountPercent === "number" ? input.getDiscountPercent : 100) : 100,
      shippingDiscountPercent: Math.trunc(shippingPercent),
      maxShippingDiscountPaisa: maxShipping === undefined || maxShipping === null ? null : BigInt(Math.trunc(maxShipping as number)),
      applyDiscountTo: (input.applyDiscountTo === "ACTUAL" ? "ACTUAL" : "DISCOUNTED") as DiscountApplyBasis,
      eligibleEmails: emails,
      eligiblePhones: phones,
      combineWithProductDiscounts: input.combineWithProductDiscounts === false ? false : true,
      combineWithOrderDiscounts: input.combineWithOrderDiscounts === false ? false : true,
      combineWithShippingDiscounts: input.combineWithShippingDiscounts === false ? false : true,
      paymentMethods: methods,
      firstOrderOnly: input.firstOrderOnly === true,
      tags,
    };
  }

  private normalizePayload(input: {
    kind?: string;
    value?: number;
    minOrderPaisa?: number;
    maxDiscountPaisa?: number | null;
    discountBudgetPaisa?: number | null;
    startsAt?: string | null;
    endsAt?: string | null;
  }) {
    if (input.kind === "PERCENT" && input.value !== undefined && (input.value < 1 || input.value > 100)) {
      throw new BadRequestException("A percentage discount must be between 1 and 100.");
    }
    if (input.minOrderPaisa !== undefined && input.minOrderPaisa < 0) throw new BadRequestException("Minimum order cannot be negative.");
    if (input.maxDiscountPaisa !== undefined && input.maxDiscountPaisa !== null && input.maxDiscountPaisa < 0) {
      throw new BadRequestException("Maximum discount cannot be negative.");
    }
    if (input.discountBudgetPaisa !== undefined && input.discountBudgetPaisa !== null && input.discountBudgetPaisa < 1) {
      throw new BadRequestException("A discount budget must be at least ৳0.01.");
    }
    const startsAt = toDate(input.startsAt, "Start date");
    const endsAt = toDate(input.endsAt, "End date");
    if (startsAt && endsAt && endsAt <= startsAt) throw new BadRequestException("The end date must be after the start date.");
    return { startsAt, endsAt };
  }

  private async writeConfig(
    tx: Tx,
    campaignId: string,
    eligibility: Array<{ kind: string; targetId: string; mode?: string }> | undefined,
    rules: Array<{ type: string; threshold: number; targets?: string[] }> | undefined,
  ) {
    if (rules && rules.filter((rule) => rule.type === "BUNDLE").length > 1) {
      throw new BadRequestException("Only one bundle rule is supported per campaign.");
    }
    if (eligibility) {
      await tx.discountEligibility.deleteMany({ where: { campaignId } });
      if (eligibility.length) {
        await tx.discountEligibility.createMany({
          data: eligibility.map((row) => ({
            campaignId,
            kind: row.kind as never,
            targetId: row.targetId,
            mode: (row.mode ?? "INCLUDE") as never,
          })),
        });
      }
    }
    if (rules) {
      await tx.discountRule.deleteMany({ where: { campaignId } });
      if (rules.length) {
        await tx.discountRule.createMany({
          data: rules.map((rule) => ({
            campaignId,
            type: rule.type as never,
            threshold: rule.threshold,
            targets: rule.targets ?? undefined,
          })),
        });
      }
    }
  }

  private async audit(tx: Tx, input: { campaignId?: string; promoCodeId?: string; actorUserId: string; action: string; detail?: Prisma.InputJsonValue }) {
    await tx.discountAuditLog.create({
      data: {
        campaignId: input.campaignId ?? null,
        promoCodeId: input.promoCodeId ?? null,
        actorUserId: input.actorUserId,
        action: input.action as never,
        detail: input.detail,
      },
    });
  }

  async createCampaign(authorization: string | undefined, input: Record<string, any>) {
    const actor = await this.authAdmin(authorization);
    const { startsAt, endsAt } = this.normalizePayload(input);
    const coupon = this.normalizeCouponFields(input);
    const created = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
      const campaign = await tx.discountCampaign.create({
        data: {
          name: input.name.trim(),
          description: input.description?.trim() || null,
          channel: input.channel ?? "ALL",
          kind: input.kind,
          value: input.value ?? 0,
          ...coupon,
          maxDiscountPaisa: toBigInt(input.maxDiscountPaisa),
          minOrderPaisa: BigInt(input.minOrderPaisa ?? 0),
          priority: input.priority ?? 0,
          stackable: input.stackable ?? false,
          autoApply: input.autoApply ?? false,
          walletVisible: input.walletVisible ?? false,
          newCustomersOnly: input.newCustomersOnly ?? false,
          loyaltyTiers: input.loyaltyTiers ?? [],
          status: input.status ?? "DRAFT",
          startsAt,
          endsAt,
          totalUsageLimit: typeof input.totalUsageLimit === "number" && input.totalUsageLimit > 0 ? input.totalUsageLimit : null,
          perCustomerLimit: typeof input.perCustomerLimit === "number" && input.perCustomerLimit > 0 ? input.perCustomerLimit : (input.perCustomerLimit === 0 ? null : 1),
          discountBudgetPaisa: toBigInt(input.discountBudgetPaisa),
          restoreOnRefund: input.restoreOnRefund ?? true,
          terms: input.terms?.trim() || null,
          createdByUserId: actor.userId,
        },
      });
      const adminRules = [...(Array.isArray(input.rules) ? input.rules : [])];
      if (typeof input.minQuantity === "number" && input.minQuantity > 0 && !adminRules.some((rule: { type?: string }) => rule.type === "QUANTITY")) {
        adminRules.push({ type: "QUANTITY", threshold: input.minQuantity });
      }
      await this.writeConfig(tx, campaign.id, input.eligibility, adminRules);
      await this.audit(tx, {
        campaignId: campaign.id,
        actorUserId: actor.userId,
        action: "CAMPAIGN_CREATED",
        detail: { name: campaign.name, channel: campaign.channel, kind: campaign.kind, value: campaign.value },
      });
      if (input.codes) await this.generateCodesInTx(tx, campaign, actor.userId, input.codes);
      return campaign;
    });
    return { campaign: { id: created.id, name: created.name, status: created.status }, message: "Campaign created." };
  }

  async updateCampaign(authorization: string | undefined, id: string, input: Record<string, any>) {
    const actor = await this.authAdmin(authorization);
    const existing = await this.prisma.discountCampaign.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Campaign not found.");
    if (existing.sellerProfileId) throw new ForbiddenException("A seller coupon is managed by the seller in the Seller Centre.");
    const { startsAt, endsAt } = this.normalizePayload({
      kind: input.kind ?? existing.kind,
      value: input.value,
      minOrderPaisa: input.minOrderPaisa,
      maxDiscountPaisa: input.maxDiscountPaisa,
      discountBudgetPaisa: input.discountBudgetPaisa,
      startsAt: input.startsAt !== undefined ? input.startsAt : existing.startsAt?.toISOString() ?? null,
      endsAt: input.endsAt !== undefined ? input.endsAt : existing.endsAt?.toISOString() ?? null,
    });

    const coupon = this.normalizeCouponFields({ ...input, kind: input.kind ?? existing.kind, value: input.value ?? existing.value });
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
      await tx.discountCampaign.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
          ...(input.channel !== undefined ? { channel: input.channel } : {}),
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
          ...(input.value !== undefined ? { value: input.value } : {}),
          ...(input.buyQuantity !== undefined ? { buyQuantity: coupon.buyQuantity } : {}),
          ...(input.getQuantity !== undefined ? { getQuantity: coupon.getQuantity } : {}),
          ...(input.getDiscountPercent !== undefined ? { getDiscountPercent: coupon.getDiscountPercent } : {}),
          ...(input.shippingDiscountPercent !== undefined ? { shippingDiscountPercent: coupon.shippingDiscountPercent } : {}),
          ...(input.maxShippingDiscountPaisa !== undefined ? { maxShippingDiscountPaisa: coupon.maxShippingDiscountPaisa } : {}),
          ...(input.applyDiscountTo !== undefined ? { applyDiscountTo: coupon.applyDiscountTo as never } : {}),
          ...(input.eligibleEmails !== undefined ? { eligibleEmails: coupon.eligibleEmails } : {}),
          ...(input.eligiblePhones !== undefined ? { eligiblePhones: coupon.eligiblePhones } : {}),
          ...(input.combineWithProductDiscounts !== undefined ? { combineWithProductDiscounts: coupon.combineWithProductDiscounts } : {}),
          ...(input.combineWithOrderDiscounts !== undefined ? { combineWithOrderDiscounts: coupon.combineWithOrderDiscounts } : {}),
          ...(input.combineWithShippingDiscounts !== undefined ? { combineWithShippingDiscounts: coupon.combineWithShippingDiscounts } : {}),
          ...(input.paymentMethods !== undefined ? { paymentMethods: coupon.paymentMethods } : {}),
          ...(input.firstOrderOnly !== undefined ? { firstOrderOnly: coupon.firstOrderOnly } : {}),
          ...(input.tags !== undefined ? { tags: coupon.tags } : {}),
          ...(input.maxDiscountPaisa !== undefined ? { maxDiscountPaisa: toBigInt(input.maxDiscountPaisa) } : {}),
          ...(input.minOrderPaisa !== undefined ? { minOrderPaisa: BigInt(input.minOrderPaisa) } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.stackable !== undefined ? { stackable: input.stackable } : {}),
          ...(input.autoApply !== undefined ? { autoApply: input.autoApply } : {}),
          ...(input.walletVisible !== undefined ? { walletVisible: input.walletVisible } : {}),
          ...(input.newCustomersOnly !== undefined ? { newCustomersOnly: input.newCustomersOnly } : {}),
          ...(input.loyaltyTiers !== undefined ? { loyaltyTiers: input.loyaltyTiers } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.startsAt !== undefined ? { startsAt } : {}),
          ...(input.endsAt !== undefined ? { endsAt } : {}),
          ...(input.totalUsageLimit !== undefined ? { totalUsageLimit: typeof input.totalUsageLimit === "number" && input.totalUsageLimit > 0 ? input.totalUsageLimit : null } : {}),
          ...(input.perCustomerLimit !== undefined ? { perCustomerLimit: typeof input.perCustomerLimit === "number" && input.perCustomerLimit > 0 ? input.perCustomerLimit : null } : {}),
          ...(input.discountBudgetPaisa !== undefined ? { discountBudgetPaisa: toBigInt(input.discountBudgetPaisa) } : {}),
          ...(input.restoreOnRefund !== undefined ? { restoreOnRefund: input.restoreOnRefund } : {}),
          ...(input.terms !== undefined ? { terms: input.terms?.trim() || null } : {}),
        },
      });
      await this.writeConfig(tx, id, input.eligibility, (() => {
            const merged = [...(Array.isArray(input.rules) ? input.rules : [])];
            if (typeof input.minQuantity === "number" && input.minQuantity > 0 && !merged.some((rule: { type?: string }) => rule.type === "QUANTITY")) {
              merged.push({ type: "QUANTITY", threshold: input.minQuantity });
            }
            return merged;
          })());
      await this.audit(tx, {
        campaignId: id,
        actorUserId: actor.userId,
        action: "CAMPAIGN_UPDATED",
        detail: { changed: Object.keys(input).filter((key) => key !== "codes") },
      });
    });
    return { updated: true, message: "Campaign updated. Existing orders keep their saved discount snapshot." };
  }

  async setStatus(authorization: string | undefined, id: string, status: string) {
    const actor = await this.authAdmin(authorization);
    const existing = await this.prisma.discountCampaign.findUnique({ where: { id }, select: { id: true, status: true, name: true, sellerProfileId: true } });
    if (!existing) throw new NotFoundException("Campaign not found.");
    if (existing.sellerProfileId) throw new ForbiddenException("A seller coupon is managed by the seller in the Seller Centre.");
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
      await tx.discountCampaign.update({ where: { id }, data: { status: status as never } });
      await this.audit(tx, {
        campaignId: id,
        actorUserId: actor.userId,
        action: "CAMPAIGN_STATUS_CHANGED",
        detail: { from: existing.status, to: status, name: existing.name },
      });
    });
    return { id, status, message: `Campaign ${status.toLowerCase()}.` };
  }

  /**
   * Closes every promotion whose window has passed.
   *
   * A code used to stay `isActive` when only its campaign expired (its own
   * `endsAt` was null), so the Admin list showed a usable-looking code that
   * checkout refused. Such a code is now switched off too. A PAUSED campaign
   * whose end passed is expired as well, so it cannot be resumed later.
   */
  async runDuePromotions(): Promise<{ expiredCampaigns: number; expiredCodes: number; codesFromExpiredCampaigns: number }> {
    const now = new Date();
    const campaigns = await this.prisma.discountCampaign.updateMany({
      where: { status: { in: ["ACTIVE", "PAUSED"] }, endsAt: { not: null, lte: now } },
      data: { status: "EXPIRED" },
    });
    const codes = await this.prisma.promoCode.updateMany({
      where: { isActive: true, endsAt: { not: null, lte: now } },
      data: { isActive: false },
    });
    const orphaned = await this.prisma.promoCode.updateMany({
      where: {
        isActive: true,
        campaign: { OR: [{ endsAt: { not: null, lte: now } }, { status: "EXPIRED" }] },
      },
      data: { isActive: false },
    });
    return { expiredCampaigns: campaigns.count, expiredCodes: codes.count, codesFromExpiredCampaigns: orphaned.count };
  }

  private randomCode(length: number, prefix: string): string {
    let body = "";
    for (let index = 0; index < length; index += 1) body += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
    return `${prefix}${body}`.toUpperCase();
  }

  private async generateCodesInTx(
    tx: Tx,
    campaign: { id: string; name: string; endsAt: Date | null },
    actorUserId: string,
    input: { count?: number; length?: number; code?: string; prefix?: string; totalUsageLimit?: number; perCustomerLimit?: number; ananPrefix?: boolean },
  ) {
    const existingCodes = new Set((await tx.promoCode.findMany({ select: { code: true } })).map((row) => row.code));
    const wanted = input.code ? 1 : Math.min(Math.max(input.count ?? 10, 1), 500);
    const length = Math.min(Math.max(input.length ?? 8, 4), 24);
    const prefix = (input.prefix ?? "").toUpperCase();
    const created: Array<{ id: string; code: string }> = [];
    for (let attempt = 0; attempt < wanted * 4 && created.length < wanted; attempt += 1) {
      const typed = input.code ? input.code.toUpperCase() : "";
      const code = input.code
        ? (input.ananPrefix && !typed.startsWith("ANAN_") ? `ANAN_${typed}` : typed)
        : this.randomCode(length, prefix);
      if (existingCodes.has(code)) {
        if (input.code) throw new ConflictException("That promo code already exists.");
        continue;
      }
      existingCodes.add(code);
      created.push(
        await tx.promoCode.create({
          data: {
            campaignId: campaign.id,
            code,
            title: campaign.name,
            totalUsageLimit: input.totalUsageLimit ?? null,
            perCustomerLimit: typeof input.perCustomerLimit === "number" && input.perCustomerLimit > 0 ? input.perCustomerLimit : null,
            endsAt: campaign.endsAt,
            createdByUserId: actorUserId,
          },
          select: { id: true, code: true },
        }),
      );
    }
    if (!created.length) throw new ConflictException("Could not allocate a unique code. Try a longer length.");
    await this.audit(tx, {
      campaignId: campaign.id,
      actorUserId,
      action: "CODES_GENERATED",
      detail: { count: created.length, codes: created.map((row) => row.code) },
    });
    return created;
  }

  async generateCodes(authorization: string | undefined, campaignId: string, input: Record<string, any>) {
    const actor = await this.authAdmin(authorization);
    const campaign = await this.prisma.discountCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) throw new NotFoundException("Campaign not found.");
    if (campaign.sellerProfileId) throw new ForbiddenException("A seller coupon is managed by the seller in the Seller Centre.");
    const created = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
      return this.generateCodesInTx(tx, campaign, actor.userId, input);
    });
    return { codes: created, message: `${created.length} code(s) created.` };
  }

  async listCodes(authorization: string | undefined, campaignId: string) {
    await this.authAdmin(authorization);
    const campaign = await this.prisma.discountCampaign.findUnique({ where: { id: campaignId }, select: { id: true } });
    if (!campaign) throw new NotFoundException("Campaign not found.");
    const codes = await this.prisma.promoCode.findMany({
      where: { campaignId },
      include: { _count: { select: { redemptions: true, collections: true } } },
      orderBy: { createdAt: "desc" },
    });
    const counters = await this.prisma.discountUsageCounter.findMany({ where: { promoCodeId: { in: codes.map((row) => row.id) } } });
    const counterMap = new Map(counters.map((row) => [row.promoCodeId, row]));
    return {
      codes: codes.map((code) => ({
        ...this.codeView(code),
        redemptions: code._count.redemptions,
        collections: code._count.collections,
        usedCount: counterMap.get(code.id)?.usedCount ?? 0,
      })),
    };
  }

  async revokeCode(authorization: string | undefined, codeId: string) {
    const actor = await this.authAdmin(authorization);
    const code = await this.prisma.promoCode.findUnique({ where: { id: codeId }, select: { id: true, code: true, campaignId: true, campaign: { select: { sellerProfileId: true } } } });
    if (!code) throw new NotFoundException("Promo code not found.");
    if (code.campaign.sellerProfileId) throw new ForbiddenException("A seller coupon is managed by the seller in the Seller Centre.");
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
      await tx.promoCode.update({ where: { id: codeId }, data: { isActive: false } });
      await this.audit(tx, {
        campaignId: code.campaignId,
        promoCodeId: code.id,
        actorUserId: actor.userId,
        action: "CODE_REVOKED",
        detail: { code: code.code },
      });
    });
    return { revoked: true, message: `${code.code} can no longer be redeemed.` };
  }

  // -------------------------------------------------------------------------
  // Seller coupons (vendor workspace)
  //
  // A seller coupon is a DiscountCampaign owned by that SellerProfile. It is
  // always PHYSICAL, never auto-applied, and its eligibility is forced to the
  // seller's own products (plus any categories the seller picked, which are
  // verified to belong to their products). Codes use the ANAN_ prefix by
  // default and sales analytics come from the same OrderDiscount ledger the
  // Admin console reads.
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Deletion. A coupon that has been reserved or redeemed on a real order
  // keeps its DiscountCampaign row (PromoRedemption.campaign is
  // onDelete: Restrict) so order history, finance and refunds keep the
  // discount snapshot. Delete is refused for those with a clear message;
  // the caller can pause and hide it instead. A coupon that was never used
  // is deleted together with its codes, eligibility, rules, counters and
  // wallet collections (all Cascade), so the code text can be re-created.
  // -------------------------------------------------------------------------

  private async deleteCampaignIfUnused(tx: Tx, campaignId: string, actorUserId: string, name: string) {
    const [reserved, redeemed] = await Promise.all([
      tx.promoRedemption.count({ where: { campaignId, status: "RESERVED" } }),
      tx.promoRedemption.count({ where: { campaignId, status: "REDEEMED" } }),
    ]);
    if (reserved > 0 || redeemed > 0) {
      throw new ConflictException(
        reserved > 0
          ? "This coupon is on a live order (reserved). Cancel or finish that order first, or pause the coupon instead."
          : "This coupon was already used on a real order, so it cannot be deleted. Pause or expire it instead — the discount stays on past orders for refunds and invoices.",
      );
    }
    await tx.discountCampaign.delete({ where: { id: campaignId } });
    await this.audit(tx, {
      actorUserId,
      action: "CAMPAIGN_DELETED",
      detail: { campaignId, name },
    });
  }

  async deleteCampaign(authorization: string | undefined, id: string) {
    const actor = await this.authAdmin(authorization);
    const existing = await this.prisma.discountCampaign.findUnique({
      where: { id },
      select: { id: true, name: true, sellerProfileId: true },
    });
    if (!existing) throw new NotFoundException("Coupon not found.");
    if (existing.sellerProfileId) throw new ForbiddenException("A seller coupon is deleted by the seller in the Seller Centre.");
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
      await this.deleteCampaignIfUnused(tx, id, actor.userId, existing.name);
    });
    return { id, deleted: true, message: "Coupon deleted." };
  }

  async sellerDeleteCoupon(authorization: string | undefined, id: string) {
    const seller = await this.sellerContext(authorization);
    const existing = await this.prisma.discountCampaign.findUnique({
      where: { id, sellerProfileId: seller.id },
      select: { id: true, name: true },
    });
    if (!existing) throw new NotFoundException("Coupon not found in your store.");
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, seller.sessionId);
      await this.deleteCampaignIfUnused(tx, id, seller.userId, existing.name);
    });
    return { id, deleted: true, message: "Coupon deleted." };
  }

  private async sellerContext(authorization?: string) {
    return this.storeAuth.seller(authorization);
  }

  private sellerCouponView(campaign: CampaignWithConfig & { _count?: { redemptions: number } }) {
    return {
      ...this.campaignView(campaign),
      codes: campaign.codes.map((code) => this.codeView(code)),
      redemptionCount: campaign._count?.redemptions ?? 0,
    };
  }

  async sellerListCoupons(authorization?: string) {
    const seller = await this.sellerContext(authorization);
    const campaigns = await this.prisma.discountCampaign.findMany({
      where: { sellerProfileId: seller.id },
      include: { ...CAMPAIGN_INCLUDE, _count: { select: { redemptions: true } }, counters: { select: { scopeKey: true, usedCount: true, discountPaisa: true } } },
      orderBy: [{ createdAt: "desc" }],
      take: 100,
    });
    return {
      coupons: campaigns.map((campaign) => ({
        ...this.sellerCouponView(campaign),
        usedCount: campaign.counters.find((row) => row.scopeKey === `campaign:${campaign.id}`)?.usedCount ?? 0,
      })),
    };
  }

  async sellerCreateCoupon(authorization: string | undefined, input: Record<string, any>) {
    const seller = await this.sellerContext(authorization);
    const { startsAt, endsAt } = this.normalizePayload(input);
    const coupon = this.normalizeCouponFields(input);
    const categoryIds = Array.isArray(input.categoryIds) ? [...new Set(input.categoryIds.map(String))] : [];
    const productIds = Array.isArray(input.productIds) ? [...new Set(input.productIds.map(String))] : [];
    const created = await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, seller.sessionId);
      const eligibility: Array<{ kind: string; targetId: string; mode: string }> = [
        { kind: "SELLER", targetId: seller.id, mode: "INCLUDE" },
      ];
      if (productIds.length) {
        const owned = await tx.product.findMany({ where: { id: { in: productIds }, sellerId: seller.id }, select: { id: true } });
        if (owned.length !== productIds.length) throw new BadRequestException("One of the selected products does not belong to your store.");
        for (const id of productIds) eligibility.push({ kind: "PRODUCT", targetId: id, mode: "INCLUDE" });
      }
      if (categoryIds.length) {
        const ownedCategories = await tx.product.findMany({
          where: { sellerId: seller.id, categoryId: { in: categoryIds } },
          select: { categoryId: true },
        });
        const valid = new Set(ownedCategories.map((row) => row.categoryId).filter(Boolean) as string[]);
        for (const id of categoryIds) {
          if (!valid.has(id)) throw new BadRequestException("One of the selected categories has none of your products.");
          eligibility.push({ kind: "CATEGORY", targetId: id, mode: "INCLUDE" });
        }
      }
      const rules: Array<{ type: string; threshold: number; targets?: string[] }> = [];
      if (typeof input.minOrderPaisa === "number" && input.minOrderPaisa > 0) rules.push({ type: "MIN_ORDER", threshold: input.minOrderPaisa });
      if (typeof input.minQuantity === "number" && input.minQuantity > 0) rules.push({ type: "QUANTITY", threshold: input.minQuantity });
      const campaign = await tx.discountCampaign.create({
        data: {
          name: input.name.trim(),
          description: input.description?.trim() || null,
          channel: "PHYSICAL",
          kind: input.kind,
          value: input.value ?? 0,
          ...coupon,
          paymentMethods: [],
          maxDiscountPaisa: toBigInt(input.maxDiscountPaisa),
          minOrderPaisa: BigInt(0),
          priority: 0,
          stackable: input.stackable ?? false,
          autoApply: false,
          walletVisible: input.walletVisible ?? true,
          newCustomersOnly: false,
          loyaltyTiers: [],
          status: input.isActive === false ? "DRAFT" : "ACTIVE",
          startsAt,
          endsAt,
          totalUsageLimit: typeof input.totalUsageLimit === "number" && input.totalUsageLimit > 0 ? input.totalUsageLimit : null,
          perCustomerLimit: typeof input.perCustomerLimit === "number" && input.perCustomerLimit > 0 ? input.perCustomerLimit : (input.perCustomerLimit === 0 ? null : 1),
          discountBudgetPaisa: null,
          restoreOnRefund: true,
          terms: input.description?.trim() || null,
          sellerProfileId: seller.id,
          createdByUserId: seller.userId,
        },
      });
      await this.writeConfig(tx, campaign.id, eligibility, rules);
      await this.audit(tx, {
        campaignId: campaign.id,
        actorUserId: seller.userId,
        action: "CAMPAIGN_CREATED",
        detail: { name: campaign.name, kind: campaign.kind, value: campaign.value, sellerProfileId: seller.id },
      });
      const codes = await this.generateCodesInTx(tx, campaign, seller.userId, {
        code: typeof input.code === "string" ? input.code : undefined,
        prefix: typeof input.prefix === "string" ? input.prefix : "ANAN_",
        count: 1,
        length: typeof input.codeLength === "number" ? input.codeLength : 8,
        totalUsageLimit: campaign.totalUsageLimit ?? undefined,
        perCustomerLimit: campaign.perCustomerLimit ?? undefined,
        ananPrefix: true,
      });
      return { campaign, codes };
    });
    return { coupon: { id: created.campaign.id, name: created.campaign.name, status: created.campaign.status }, codes: created.codes, message: "Coupon created." };
  }

  async sellerUpdateCoupon(authorization: string | undefined, id: string, input: Record<string, any>) {
    const seller = await this.sellerContext(authorization);
    const existing = await this.prisma.discountCampaign.findUnique({ where: { id, sellerProfileId: seller.id } });
    if (!existing) throw new NotFoundException("Coupon not found in your store.");
    const { startsAt, endsAt } = this.normalizePayload({
      kind: input.kind ?? existing.kind,
      value: input.value ?? existing.value,
      minOrderPaisa: input.minOrderPaisa,
      startsAt: input.startsAt !== undefined ? input.startsAt : existing.startsAt?.toISOString() ?? null,
      endsAt: input.endsAt !== undefined ? input.endsAt : existing.endsAt?.toISOString() ?? null,
    });
    const coupon = this.normalizeCouponFields({ ...input, kind: input.kind ?? existing.kind, value: input.value ?? existing.value });
    const categoryIds = Array.isArray(input.categoryIds) ? [...new Set(input.categoryIds.map(String))] : undefined;
    const productIds = Array.isArray(input.productIds) ? [...new Set(input.productIds.map(String))] : undefined;
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, seller.sessionId);
      await tx.discountCampaign.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
          ...(input.value !== undefined ? { value: input.value } : {}),
          ...(input.kind !== undefined || input.buyQuantity !== undefined ? { buyQuantity: coupon.buyQuantity } : {}),
          ...(input.kind !== undefined || input.getQuantity !== undefined ? { getQuantity: coupon.getQuantity } : {}),
          ...(input.kind !== undefined || input.getDiscountPercent !== undefined ? { getDiscountPercent: coupon.getDiscountPercent } : {}),
          ...(input.shippingDiscountPercent !== undefined ? { shippingDiscountPercent: coupon.shippingDiscountPercent } : {}),
          ...(input.maxShippingDiscountPaisa !== undefined ? { maxShippingDiscountPaisa: coupon.maxShippingDiscountPaisa } : {}),
          ...(input.applyDiscountTo !== undefined ? { applyDiscountTo: coupon.applyDiscountTo as never } : {}),
          ...(input.eligibleEmails !== undefined ? { eligibleEmails: coupon.eligibleEmails } : {}),
          ...(input.eligiblePhones !== undefined ? { eligiblePhones: coupon.eligiblePhones } : {}),
          ...(input.combineWithProductDiscounts !== undefined ? { combineWithProductDiscounts: coupon.combineWithProductDiscounts } : {}),
          ...(input.combineWithOrderDiscounts !== undefined ? { combineWithOrderDiscounts: coupon.combineWithOrderDiscounts } : {}),
          ...(input.combineWithShippingDiscounts !== undefined ? { combineWithShippingDiscounts: coupon.combineWithShippingDiscounts } : {}),
          ...(input.firstOrderOnly !== undefined ? { firstOrderOnly: coupon.firstOrderOnly } : {}),
          ...(input.tags !== undefined ? { tags: coupon.tags } : {}),
          ...(input.maxDiscountPaisa !== undefined ? { maxDiscountPaisa: toBigInt(input.maxDiscountPaisa) } : {}),
          ...(input.stackable !== undefined ? { stackable: input.stackable } : {}),
          ...(input.walletVisible !== undefined ? { walletVisible: input.walletVisible } : {}),
          ...(input.isActive !== undefined ? { status: input.isActive ? "ACTIVE" : "DRAFT" } : {}),
          ...(input.startsAt !== undefined ? { startsAt } : {}),
          ...(input.endsAt !== undefined ? { endsAt } : {}),
          ...(input.totalUsageLimit !== undefined ? { totalUsageLimit: typeof input.totalUsageLimit === "number" && input.totalUsageLimit > 0 ? input.totalUsageLimit : null } : {}),
          ...(input.perCustomerLimit !== undefined ? { perCustomerLimit: typeof input.perCustomerLimit === "number" && input.perCustomerLimit > 0 ? input.perCustomerLimit : null } : {}),
        },
      });
      if (categoryIds !== undefined || productIds !== undefined) {
        const eligibility: Array<{ kind: string; targetId: string; mode: string }> = [
          { kind: "SELLER", targetId: seller.id, mode: "INCLUDE" },
        ];
        if (productIds?.length) {
          const owned = await tx.product.findMany({ where: { id: { in: productIds }, sellerId: seller.id }, select: { id: true } });
          if (owned.length !== productIds.length) throw new BadRequestException("One of the selected products does not belong to your store.");
          for (const productId of productIds) eligibility.push({ kind: "PRODUCT", targetId: productId, mode: "INCLUDE" });
        }
        if (categoryIds?.length) {
          const ownedCategories = await tx.product.findMany({ where: { sellerId: seller.id, categoryId: { in: categoryIds } }, select: { categoryId: true } });
          const valid = new Set(ownedCategories.map((row) => row.categoryId).filter(Boolean) as string[]);
          for (const categoryId of categoryIds) {
            if (!valid.has(categoryId)) throw new BadRequestException("One of the selected categories has none of your products.");
            eligibility.push({ kind: "CATEGORY", targetId: categoryId, mode: "INCLUDE" });
          }
        }
        const rules: Array<{ type: string; threshold: number; targets?: string[] }> = [];
        if (typeof input.minOrderPaisa === "number" && input.minOrderPaisa > 0) rules.push({ type: "MIN_ORDER", threshold: input.minOrderPaisa });
        if (typeof input.minQuantity === "number" && input.minQuantity > 0) rules.push({ type: "QUANTITY", threshold: input.minQuantity });
        await this.writeConfig(tx, id, eligibility, rules);
      }
      await this.audit(tx, { campaignId: id, actorUserId: seller.userId, action: "CAMPAIGN_UPDATED", detail: { changed: Object.keys(input) } });
    });
    return { updated: true, message: "Coupon updated." };
  }

  async sellerSetCouponStatus(authorization: string | undefined, id: string, active: boolean) {
    const seller = await this.sellerContext(authorization);
    const existing = await this.prisma.discountCampaign.findUnique({ where: { id, sellerProfileId: seller.id }, select: { id: true, status: true, name: true } });
    if (!existing) throw new NotFoundException("Coupon not found in your store.");
    const status = active ? "ACTIVE" : "DRAFT";
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, seller.sessionId);
      await tx.discountCampaign.update({ where: { id }, data: { status: status as never } });
      await this.audit(tx, { campaignId: id, actorUserId: seller.userId, action: "CAMPAIGN_STATUS_CHANGED", detail: { from: existing.status, to: status, name: existing.name } });
    });
    return { id, status, message: active ? "Coupon activated." : "Coupon deactivated." };
  }

  async sellerCouponAnalytics(authorization?: string) {
    const seller = await this.sellerContext(authorization);
    const campaigns = await this.prisma.discountCampaign.findMany({ where: { sellerProfileId: seller.id }, select: { id: true, name: true } });
    const ids = campaigns.map((row) => row.id);
    if (!ids.length) return { coupons: [], totals: { discountPaisa: "0", orders: 0, redemptions: 0 } };
    const [stats, redemptions] = await Promise.all([
      this.prisma.orderDiscount.groupBy({ by: ["campaignId"], where: { campaignId: { in: ids } }, _sum: { amountPaisa: true }, _count: { _all: true } }),
      this.prisma.promoRedemption.groupBy({ by: ["campaignId", "status"], where: { campaignId: { in: ids } }, _count: { _all: true } }),
    ]);
    const statMap = new Map(stats.map((row) => [row.campaignId, row]));
    const redemptionMap = new Map<string, number>();
    for (const row of redemptions) redemptionMap.set(`${row.campaignId}:${row.status}`, row._count._all);
    return {
      coupons: campaigns.map((campaign) => ({
        campaignId: campaign.id,
        name: campaign.name,
        discountPaisa: (statMap.get(campaign.id)?._sum.amountPaisa ?? BigInt(0)).toString(),
        orders: statMap.get(campaign.id)?._count._all ?? 0,
        redeemed: redemptionMap.get(`${campaign.id}:REDEEMED`) ?? 0,
        reserved: redemptionMap.get(`${campaign.id}:RESERVED`) ?? 0,
        released: redemptionMap.get(`${campaign.id}:RELEASED`) ?? 0,
      })),
      totals: {
        discountPaisa: stats.reduce((sum, row) => sum + (row._sum.amountPaisa ?? BigInt(0)), BigInt(0)).toString(),
        orders: stats.reduce((sum, row) => sum + row._count._all, 0),
        redemptions: [...redemptionMap.values()].reduce((sum, value) => sum + value, 0),
      },
    };
  }

  /** Admin picker data: every product with its category path + every category. */
  async adminCouponPicker(authorization?: string) {
    await this.authAdmin(authorization);
    const [products, categories] = await Promise.all([
      this.prisma.product.findMany({
        where: { status: "APPROVED" },
        select: { id: true, nameEn: true, categoryId: true, productCode: true, sellerId: true, category: { select: { id: true, nameEn: true, parentId: true } }, seller: { select: { storeName: true } }, variants: { select: { sku: true }, take: 1 } },
        orderBy: { nameEn: "asc" },
        take: 500,
      }),
      this.prisma.category.findMany({
        where: { isActive: true, archivedAt: null },
        select: { id: true, nameEn: true, parentId: true },
        orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
      }),
    ]);
    const byId = new Map(categories.map((row) => [row.id, row]));
    const pathFor = (id: string) => {
      const trail: string[] = [];
      let cursor = byId.get(id);
      const seen = new Set<string>();
      while (cursor && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        trail.unshift(cursor.nameEn);
        cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
      }
      return trail.join(" › ");
    };
    return {
      products: products.map((row) => ({ id: row.id, nameEn: row.nameEn, categoryId: row.categoryId, productCode: row.productCode, sku: row.variants[0]?.sku ?? null, categoryName: row.category.nameEn, categoryPath: pathFor(row.categoryId), storeName: row.seller.storeName })),
      categories: categories.map((row) => ({ id: row.id, nameEn: row.nameEn, parentId: row.parentId, path: pathFor(row.id) })),
    };
  }

  async sellerProductsForCoupon(authorization?: string) {
    const seller = await this.sellerContext(authorization);
    const [products, categories] = await Promise.all([
      this.prisma.product.findMany({
        where: { sellerId: seller.id },
        select: { id: true, nameEn: true, categoryId: true, productCode: true, category: { select: { id: true, nameEn: true, parentId: true } }, pricePaisa: true, variants: { select: { sku: true }, take: 1 } },
        orderBy: { nameEn: "asc" },
        take: 200,
      }),
      this.prisma.category.findMany({
        where: { isActive: true, archivedAt: null },
        select: { id: true, nameEn: true, parentId: true },
        orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
      }),
    ]);
    const byId = new Map(categories.map((row) => [row.id, row]));
    const pathFor = (id: string) => {
      const trail: string[] = [];
      let cursor = byId.get(id);
      const seen = new Set<string>();
      while (cursor && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        trail.unshift(cursor.nameEn);
        cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
      }
      return trail.join(" › ");
    };
    return {
      products: products.map((row) => ({ id: row.id, nameEn: row.nameEn, categoryId: row.categoryId, productCode: row.productCode, sku: row.variants[0]?.sku ?? null, categoryName: pathFor(row.categoryId), pricePaisa: row.pricePaisa.toString() })),
      // Every category, so a seller coupon can target any group — not only categories already used.
      categories: categories.map((row) => ({ id: row.id, nameEn: row.nameEn, parentId: row.parentId, path: pathFor(row.id) })),
    };
  }

  async listRedemptions(authorization: string | undefined, query: { campaignId?: string; status?: string; limit?: number }) {
    await this.authAdmin(authorization);
    const rows = await this.prisma.promoRedemption.findMany({
      where: {
        ...(query.campaignId ? { campaignId: query.campaignId } : {}),
        ...(query.status ? { status: query.status as never } : {}),
      },
      include: {
        campaign: { select: { name: true } },
        promoCode: { select: { code: true } },
        user: { select: { name: true, phone: true, email: true } },
      },
      orderBy: { reservedAt: "desc" },
      take: Math.min(query.limit ?? 100, 500),
    });
    return {
      redemptions: rows.map((row) => ({
        id: row.id,
        campaignId: row.campaignId,
        campaignName: row.campaign.name,
        code: row.codeSnapshot ?? row.promoCode?.code ?? null,
        status: row.status,
        channel: row.channel,
        orderKey: row.orderKey,
        discountPaisa: row.discountPaisa.toString(),
        subtotalPaisa: row.subtotalPaisa.toString(),
        customer: row.user,
        reservedAt: row.reservedAt.toISOString(),
        committedAt: row.committedAt?.toISOString() ?? null,
        releasedAt: row.releasedAt?.toISOString() ?? null,
        releaseReason: row.releaseReason,
      })),
    };
  }

  async listAudit(authorization?: string) {
    await this.authAdmin(authorization);
    const rows = await this.prisma.discountAuditLog.findMany({
      include: { campaign: { select: { name: true } }, promoCode: { select: { code: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return {
      entries: rows.map((row) => ({
        id: row.id,
        action: row.action,
        campaignName: row.campaign?.name ?? null,
        campaignId: row.campaignId,
        code: row.promoCode?.code ?? null,
        actorUserId: row.actorUserId,
        detail: row.detail,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }
}
