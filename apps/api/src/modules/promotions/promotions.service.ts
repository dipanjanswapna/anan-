import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { DigitalAuth } from "../digital/digital-auth";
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
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new BadRequestException(`${field} is not a valid date.`);
  return parsed;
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
  ) {}

  // -------------------------------------------------------------------------
  // Shared pricing core
  // -------------------------------------------------------------------------

  private async customerContext(tx: Tx, userId: string) {
    const [physicalOrders, digitalOrders, loyalty] = await Promise.all([
      tx.order.count({ where: { userId, status: { not: "CANCELLED" } } }),
      tx.digitalOrder.count({ where: { userId, status: { not: "CANCELLED" } } }),
      tx.loyaltyAccount.findUnique({ where: { userId }, select: { tier: true } }),
    ]);
    return { isNewCustomer: physicalOrders + digitalOrders === 0, tier: loyalty?.tier ?? "BRONZE" };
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
  private async usageState(tx: Tx, campaigns: CampaignWithConfig[], code: ResolvedCode | null, userId: string, tier: string, isNewCustomer: boolean) {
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
      } else if ((customerMap.get(campaign.id) ?? 0) >= campaign.perCustomerLimit) {
        blockers.set(campaign.id, `You have already used “${campaign.name}”.`);
      } else if (campaign.discountBudgetPaisa !== null && (counter?.discountPaisa ?? BigInt(0)) >= campaign.discountBudgetPaisa) {
        blockers.set(campaign.id, `The discount budget for “${campaign.name}” is used up.`);
      } else if (campaign.newCustomersOnly && !isNewCustomer) {
        blockers.set(campaign.id, `“${campaign.name}” is available for first orders only.`);
      } else if (campaign.loyaltyTiers.length && !campaign.loyaltyTiers.includes(tier as never)) {
        blockers.set(campaign.id, `“${campaign.name}” is available for ${campaign.loyaltyTiers.join(", ")} members.`);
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
    let eligibleLines = lines.filter((line) => !excludes.some((row) => matchesTarget(row.kind, row.targetId, line)));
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

    for (const rule of quantityRules) {
      eligibleLines = eligibleLines.filter((line) => line.quantity >= Math.max(rule.threshold, 1));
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
      maxDiscountPaisa: campaign.maxDiscountPaisa,
      minOrderPaisa,
      stackable: campaign.stackable,
      priority: campaign.priority,
      promoCodeId: code?.id ?? null,
      code: code?.code ?? null,
      lineKeys: noTargeting ? null : eligibleLines.map((line) => line.key),
      budgetPaisa: budgetRemaining,
    };
  }

  /**
   * Resolve every eligible campaign for this cart and price it. All amounts are
   * computed here; nothing supplied by a browser is trusted.
   */
  async quote(
    tx: Tx,
    input: { userId: string; channel: "PHYSICAL" | "DIGITAL"; lines: PricingLine[]; promoCode?: string | null },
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
    if (!campaigns.length && !resolvedCode) return { price: priceCart({ lines: input.lines, candidates: [] }), promoCode: null, promoCodeId: null };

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
        throw new BadRequestException(`This code needs a minimum order of ${money(campaign?.minOrderPaisa ?? BigInt(0))}.`);
      }
      if (skip?.reason === "NOT_STACKABLE") {
        throw new BadRequestException("This code cannot be combined with the other discounts in your cart.");
      }
      if (skip?.reason === "BUDGET_EXHAUSTED") {
        throw new BadRequestException("The discount budget for this code is used up.");
      }
      throw new BadRequestException("This promo code could not be applied to this order.");
    }

    return { price, promoCode: appliedCode, promoCodeId: price.applications.some((row) => row.promoCodeId === promoCodeId) ? promoCodeId : null };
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
    },
  ): Promise<void> {
    const applications = input.quote.price.applications;
    if (!applications.length) return;
    const campaignIds = [...new Set(applications.map((application) => application.campaignId))];
    const campaigns = await tx.discountCampaign.findMany({ where: { id: { in: campaignIds } } });
    const campaignMap = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
    const owner = await this.customerContext(tx, input.userId);
    if (!owner.isNewCustomer) {
      const restricted = campaigns.find((campaign) => campaign.newCustomersOnly);
      if (restricted) throw new BadRequestException(`“${restricted.name}” is available for first orders only.`);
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
      if (previous >= campaign.perCustomerLimit) {
        throw new BadRequestException(`You have already used “${campaign.name}”.`);
      }

      await this.consumeCounter(tx, {
        scopeKey: `campaign:${campaign.id}`,
        campaignId: campaign.id,
        limit: campaign.totalUsageLimit,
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
        if (codeUses >= (row.perCustomerLimit ?? campaign.perCustomerLimit)) {
          throw new BadRequestException("You have already used this promo code.");
        }
        await this.consumeCounter(tx, {
          scopeKey: `code:${row.id}`,
          campaignId: campaign.id,
          promoCodeId: row.id,
          limit: row.totalUsageLimit,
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
    input: { scopeKey: string; campaignId: string; promoCodeId?: string; limit: number | null; amountPaisa: bigint; message: string },
  ) {
    const counter = await tx.discountUsageCounter.upsert({
      where: { scopeKey: input.scopeKey },
      create: { scopeKey: input.scopeKey, campaignId: input.campaignId, promoCodeId: input.promoCodeId ?? null, usedCount: 0 },
      update: {},
    });
    if (input.limit !== null) {
      const updated = await tx.discountUsageCounter.updateMany({
        where: { id: counter.id, usedCount: { lt: input.limit } },
        data: { usedCount: { increment: 1 }, discountPaisa: { increment: input.amountPaisa } },
      });
      if (updated.count !== 1) throw new ConflictException(input.message);
      return;
    }
    await tx.discountUsageCounter.update({
      where: { id: counter.id },
      data: { usedCount: { increment: 1 }, discountPaisa: { increment: input.amountPaisa } },
    });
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
      for (const scopeKey of [
        `campaign:${redemption.campaignId}`,
        ...(redemption.promoCodeId ? [`code:${redemption.promoCodeId}`] : []),
      ]) {
        await tx.discountUsageCounter.updateMany({
          where: { scopeKey, usedCount: { gt: 0 } },
          data: { usedCount: { decrement: 1 }, discountPaisa: { decrement: redemption.discountPaisa } },
        });
      }
      await tx.promoRedemption.update({
        where: { id: redemption.id },
        data: { status: "RELEASED", releasedAt: new Date(), releaseReason: options.reason },
      });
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
    await this.prisma.couponCollection.upsert({
      where: { userId_promoCodeId: { userId: customer.userId, promoCodeId: code.id } },
      create: { userId: customer.userId, promoCodeId: code.id },
      update: {},
    });
    return { collected: true, code: code.code, message: "Added to your coupon wallet." };
  }

  async collectRemove(authorization: string | undefined, codeId: string) {
    const customer = await this.customer(authorization);
    const result = await this.prisma.couponCollection.deleteMany({ where: { userId: customer.userId, promoCodeId: codeId } });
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
    const created = await this.prisma.$transaction(async (tx) => {
      const campaign = await tx.discountCampaign.create({
        data: {
          name: input.name.trim(),
          description: input.description?.trim() || null,
          channel: input.channel ?? "ALL",
          kind: input.kind,
          value: input.value,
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
          totalUsageLimit: input.totalUsageLimit ?? null,
          perCustomerLimit: input.perCustomerLimit ?? 1,
          discountBudgetPaisa: toBigInt(input.discountBudgetPaisa),
          restoreOnRefund: input.restoreOnRefund ?? true,
          terms: input.terms?.trim() || null,
          createdByUserId: actor.userId,
        },
      });
      await this.writeConfig(tx, campaign.id, input.eligibility, input.rules);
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
    const { startsAt, endsAt } = this.normalizePayload({
      kind: input.kind ?? existing.kind,
      value: input.value,
      minOrderPaisa: input.minOrderPaisa,
      maxDiscountPaisa: input.maxDiscountPaisa,
      discountBudgetPaisa: input.discountBudgetPaisa,
      startsAt: input.startsAt !== undefined ? input.startsAt : existing.startsAt?.toISOString() ?? null,
      endsAt: input.endsAt !== undefined ? input.endsAt : existing.endsAt?.toISOString() ?? null,
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.discountCampaign.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
          ...(input.channel !== undefined ? { channel: input.channel } : {}),
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
          ...(input.value !== undefined ? { value: input.value } : {}),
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
          ...(input.totalUsageLimit !== undefined ? { totalUsageLimit: input.totalUsageLimit } : {}),
          ...(input.perCustomerLimit !== undefined ? { perCustomerLimit: input.perCustomerLimit } : {}),
          ...(input.discountBudgetPaisa !== undefined ? { discountBudgetPaisa: toBigInt(input.discountBudgetPaisa) } : {}),
          ...(input.restoreOnRefund !== undefined ? { restoreOnRefund: input.restoreOnRefund } : {}),
          ...(input.terms !== undefined ? { terms: input.terms?.trim() || null } : {}),
        },
      });
      await this.writeConfig(tx, id, input.eligibility, input.rules);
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
    const existing = await this.prisma.discountCampaign.findUnique({ where: { id }, select: { id: true, status: true, name: true } });
    if (!existing) throw new NotFoundException("Campaign not found.");
    await this.prisma.$transaction(async (tx) => {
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

  private randomCode(length: number, prefix: string): string {
    let body = "";
    for (let index = 0; index < length; index += 1) body += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
    return `${prefix}${body}`.toUpperCase();
  }

  private async generateCodesInTx(
    tx: Tx,
    campaign: { id: string; name: string; endsAt: Date | null },
    actorUserId: string,
    input: { count?: number; length?: number; code?: string; prefix?: string; totalUsageLimit?: number; perCustomerLimit?: number },
  ) {
    const existingCodes = new Set((await tx.promoCode.findMany({ select: { code: true } })).map((row) => row.code));
    const wanted = input.code ? 1 : Math.min(Math.max(input.count ?? 10, 1), 500);
    const length = Math.min(Math.max(input.length ?? 8, 4), 24);
    const prefix = (input.prefix ?? "").toUpperCase();
    const created: Array<{ id: string; code: string }> = [];
    for (let attempt = 0; attempt < wanted * 4 && created.length < wanted; attempt += 1) {
      const code = input.code ? input.code.toUpperCase() : this.randomCode(length, prefix);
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
            perCustomerLimit: input.perCustomerLimit ?? null,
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
    const created = await this.prisma.$transaction((tx) => this.generateCodesInTx(tx, campaign, actor.userId, input));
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
    const code = await this.prisma.promoCode.findUnique({ where: { id: codeId }, select: { id: true, code: true, campaignId: true } });
    if (!code) throw new NotFoundException("Promo code not found.");
    await this.prisma.$transaction(async (tx) => {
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
