import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { withSerializableRetry } from "../../database/serializable-retry";
import { loyaltyTierForSpend, pointsForDeliveredSpend } from "../customers/loyalty-policy";
import { priceDelivery, resolveDeliveryRate } from "../customers/delivery-pricing";
import { SellerFinanceService } from "../finance/seller-finance.service";
import type { CreateFreeRuleDto, UpdateDeliveryRateDto, UpdateFreeRuleDto } from "./dto/delivery.dto";
import { CourierClient, COURIER_WEBHOOK_SECRET_ENV } from "./courier-client";
import {
  COURIER_LABELS,
  COURIER_PROVIDERS,
  COURIER_SLUGS,
  credentialStatus,
  normalizeBdPhone,
  parseProvider,
  secretMatches,
  shortHash,
  type CourierProvider,
} from "./courier-providers";

/**
 * Courier delivery through RouteXpress.
 *
 * What this owns:
 * - The Admin switchboard: one row per courier with an on/off toggle, the
 *   pickup store, and whether the server env holds that courier's keys.
 * - Booking: a seller picks an enabled courier for an accepted seller order;
 *   the parcel is booked, its tracking number saved, and the order moves to
 *   SHIPPED. The booking is idempotent — booking the same seller order twice
 *   returns the existing parcel instead of charging the courier twice.
 * - Status: courier webhooks and an on-demand refresh both land here, and both
 *   write the same ShipmentEvent rows the manual flow already writes, so the
 *   buyer and seller screens need no second shape.
 *
 * Money never moves here. COD collection stays with the courier, exactly as
 * before; this only records the amount the courier was told to collect.
 */

type StoredIdentifiers = {
  pathaoStoreId?: string;
  pathaoCityId?: number;
  pathaoZoneId?: number;
  pathaoAreaId?: number;
  redxStoreId?: string;
  redxDeliveryAreaId?: number;
  carrybeeStoreId?: string;
  ecourierCity?: string;
  ecourierThana?: string;
  ecourierArea?: string;
  ecourierZip?: string;
  division?: string;
  district?: string;
  upazila?: string;
  area?: string;
  postalCode?: string;
  divisionId?: number;
  districtId?: number;
  upazilaId?: number;
  postcodeId?: number;
};

const IDENTIFIER_KEY = "courier_identifiers";

@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: CourierClient,
    private readonly finance: SellerFinanceService,
  ) {}

  // ------------------------------------------------------------- sessions

  private tokenHash(authorization?: string): string {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("A valid session is required.");
    return createHash("sha256").update(match[1]).digest("hex");
  }

  private async staffContext(authorization?: string) {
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
      if (!granted) throw new ForbiddenException("You do not have permission to change delivery settings.");
    }
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { userId: session.userId };
  }

  private async sellerContext(authorization?: string) {
    const tokenHash = this.tokenHash(authorization);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { role: "SELLER", isActive: true, sellerProfile: { is: { status: "APPROVED" } } },
      },
      select: { id: true, userId: true, user: { select: { sellerProfile: { select: { id: true, storeName: true } } } } },
    });
    if (!session?.user.sellerProfile) throw new UnauthorizedException("An approved seller session is required.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { userId: session.userId, seller: session.user.sellerProfile };
  }

  private async customerContext(authorization?: string) {
    const tokenHash = this.tokenHash(authorization);
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["CUSTOMER", "SELLER", "ADMIN", "STAFF"] } },
      },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("A valid session is required.");
    return session.userId;
  }

  // -------------------------------------------------------------- settings

  /** Ensure the six courier rows exist, then read them. */
  private async settings(client = this.prisma) {
    const existing = await client.courierSetting.findMany();
    const missing = COURIER_PROVIDERS.filter((p) => !existing.some((row) => row.provider === p));
    if (missing.length) {
      await client.courierSetting.createMany({
        data: missing.map((provider) => ({ provider })),
        skipDuplicates: true,
      });
      return client.courierSetting.findMany({ orderBy: { provider: "asc" } });
    }
    return existing.sort((a, b) => a.provider.localeCompare(b.provider));
  }

  private serializeSetting(row: Awaited<ReturnType<DeliveryService["settings"]>>[number]) {
    const creds = credentialStatus();
    return {
      provider: row.provider,
      slug: COURIER_SLUGS[row.provider],
      label: COURIER_LABELS[row.provider],
      enabled: row.enabled,
      environment: row.environment,
      storeId: row.storeId,
      storeName: row.storeName,
      hasCredentials: creds[row.provider],
      webhookConfigured: Boolean((process.env[COURIER_WEBHOOK_SECRET_ENV[row.provider]] ?? "").trim()),
      webhookPath: row.provider === "ECOURIER" ? null : `/api/v1/delivery/webhooks/${COURIER_SLUGS[row.provider]}`,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Admin switchboard: every courier, its toggle and whether keys exist. */
  async adminOverview(authorization?: string) {
    await this.staffContext(authorization);
    const rows = await this.settings();
    const [activeShipments, bookedToday] = await Promise.all([
      this.prisma.courierShipment.count({ where: { provider: { not: null }, status: { notIn: ["DELIVERED", "RETURNED"] }, cancelledAt: null } }),
      this.prisma.courierShipment.count({
        where: { provider: { not: null }, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      }),
    ]);
    return {
      couriers: rows.map((row) => this.serializeSetting(row)),
      counts: { activeShipments, bookedLast24h: bookedToday },
    };
  }

  // ---------------------------------------------------- delivery pricing

  /** Admin: every division rate row, including inactive ones. */
  async adminRates(authorization?: string) {
    await this.staffContext(authorization);
    const rates = await this.prisma.deliveryRate.findMany({ orderBy: { division: "asc" } });
    return {
      rates: rates.map((rate) => ({
        id: rate.id,
        division: rate.division,
        feePaisa: rate.feePaisa.toString(),
        freeAboveSubtotalPaisa: rate.freeAboveSubtotalPaisa?.toString() ?? null,
        weightFeePerStepPaisa: rate.weightFeePerStepPaisa.toString(),
        minDays: rate.minDays,
        maxDays: rate.maxDays,
        active: rate.active,
      })),
    };
  }

  /** Admin: change a zone fee, legacy free threshold, weight fee or days. */
  async updateRate(authorization: string | undefined, divisionInput: string, input: UpdateDeliveryRateDto) {
    const actor = await this.staffContext(authorization);
    const division = divisionInput.trim().toUpperCase();
    const current = await this.prisma.deliveryRate.findFirst({ where: { division } });
    if (!current) throw new NotFoundException("Unknown delivery zone.");
    const data: Record<string, unknown> = {};
    if (typeof input.feePaisa === "string") data.feePaisa = BigInt(input.feePaisa);
    if (input.freeAboveSubtotalPaisa === null) data.freeAboveSubtotalPaisa = null;
    else if (typeof input.freeAboveSubtotalPaisa === "string") data.freeAboveSubtotalPaisa = BigInt(input.freeAboveSubtotalPaisa);
    if (typeof input.weightFeePerStepPaisa === "string") data.weightFeePerStepPaisa = BigInt(input.weightFeePerStepPaisa);
    if (typeof input.minDays === "number") data.minDays = input.minDays;
    if (typeof input.maxDays === "number") data.maxDays = input.maxDays;
    if (typeof input.active === "boolean") data.active = input.active;
    const updated = await this.prisma.deliveryRate.update({ where: { id: current.id }, data });
    await this.prisma.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "DELIVERY_RATE_UPDATED",
        targetType: "DeliveryRate",
        targetId: updated.id,
        metadata: { division: updated.division, feePaisa: updated.feePaisa.toString(), freeAboveSubtotalPaisa: updated.freeAboveSubtotalPaisa?.toString() ?? null, weightFeePerStepPaisa: updated.weightFeePerStepPaisa.toString(), active: updated.active },
      },
    });
    return { rate: { division: updated.division, feePaisa: updated.feePaisa.toString(), freeAboveSubtotalPaisa: updated.freeAboveSubtotalPaisa?.toString() ?? null, weightFeePerStepPaisa: updated.weightFeePerStepPaisa.toString(), minDays: updated.minDays, maxDays: updated.maxDays, active: updated.active } };
  }

  private serializeFreeRule(rule: {
    id: string; name: string; kind: string; scope: string; funding: string;
    sellerSharePercent: number | null; thresholdPaisa: bigint | null;
    minQuantity: number; minOrderPaisa: bigint | null; maxSubsidyPaisa: bigint | null;
    divisions: string[]; sellerId: string | null;
    startsAt: Date | null; endsAt: Date | null; isActive: boolean;
    createdByUserId: string; createdAt: Date; updatedAt: Date;
    targets: { kind: string; targetId: string; mode: string }[];
  }) {
    return {
      id: rule.id,
      name: rule.name,
      kind: rule.kind,
      scope: rule.scope,
      funding: rule.funding,
      sellerSharePercent: rule.sellerSharePercent,
      thresholdPaisa: rule.thresholdPaisa?.toString() ?? null,
      minQuantity: rule.minQuantity,
      minOrderPaisa: rule.minOrderPaisa?.toString() ?? null,
      maxSubsidyPaisa: rule.maxSubsidyPaisa?.toString() ?? null,
      divisions: rule.divisions,
      sellerId: rule.sellerId,
      startsAt: rule.startsAt?.toISOString() ?? null,
      endsAt: rule.endsAt?.toISOString() ?? null,
      isActive: rule.isActive,
      createdByUserId: rule.createdByUserId,
      targets: rule.targets.map((t) => ({ kind: t.kind, targetId: t.targetId, mode: t.mode })),
      createdAt: rule.createdAt.toISOString(),
      updatedAt: rule.updatedAt.toISOString(),
    };
  }

  /** Admin: all free-delivery rules with their targets. */
  async freeRulesForAdmin(authorization?: string) {
    await this.staffContext(authorization);
    const rules = await this.prisma.deliveryFreeRule.findMany({
      include: { targets: true },
      orderBy: [{ kind: "asc" }, { createdAt: "desc" }],
    });
    return { rules: rules.map((rule) => this.serializeFreeRule(rule)) };
  }

  /** Admin: create a minimum-order or product free-delivery rule. */
  async createFreeRule(authorization: string | undefined, input: CreateFreeRuleDto) {
    const actor = await this.staffContext(authorization);
    const targets = (input.targets ?? []).map((t) => ({
      kind: t.kind,
      targetId: t.targetId,
      mode: t.mode ?? "INCLUDE",
    }));
    if (input.kind === "PRODUCT" && !targets.length && !input.sellerId) {
      throw new BadRequestException("A product free-delivery rule needs at least one product, variant, category or seller target.");
    }
    if (input.kind === "MIN_ORDER" && !input.thresholdPaisa) {
      throw new BadRequestException("A minimum-order rule needs a threshold amount.");
    }
    const rule = await this.prisma.deliveryFreeRule.create({
      data: {
        name: input.name,
        kind: input.kind,
        scope: input.scope ?? (input.kind === "MIN_ORDER" ? "WHOLE_SHIPMENT" : "ELIGIBLE_SHARE"),
        funding: (input.funding as "PLATFORM" | "SELLER" | "SHARED") ?? "PLATFORM",
        sellerSharePercent: input.sellerSharePercent ?? null,
        thresholdPaisa: input.thresholdPaisa ? BigInt(input.thresholdPaisa) : null,
        minQuantity: input.minQuantity ?? 1,
        minOrderPaisa: input.minOrderPaisa ? BigInt(input.minOrderPaisa) : null,
        maxSubsidyPaisa: input.maxSubsidyPaisa ? BigInt(input.maxSubsidyPaisa) : null,
        divisions: input.divisions ?? [],
        sellerId: input.sellerId ?? null,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        createdByUserId: actor.userId,
        targets: { create: targets },
      },
      include: { targets: true },
    });
    await this.prisma.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "FREE_RULE_CREATED",
        targetType: "DeliveryFreeRule",
        targetId: rule.id,
        metadata: { kind: rule.kind, scope: rule.scope, funding: rule.funding },
      },
    });
    return { rule: this.serializeFreeRule(rule) };
  }

  /** Admin: activate/deactivate a rule or adjust its threshold/funding. */
  async updateFreeRule(authorization: string | undefined, id: string, input: UpdateFreeRuleDto) {
    const actor = await this.staffContext(authorization);
    const current = await this.prisma.deliveryFreeRule.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Free-delivery rule not found.");
    const data: Record<string, unknown> = {};
    if (typeof input.name === "string") data.name = input.name;
    if (typeof input.isActive === "boolean") data.isActive = input.isActive;
    if (typeof input.thresholdPaisa === "string") data.thresholdPaisa = BigInt(input.thresholdPaisa);
    if (input.maxSubsidyPaisa === null) data.maxSubsidyPaisa = null;
    else if (typeof input.maxSubsidyPaisa === "string") data.maxSubsidyPaisa = BigInt(input.maxSubsidyPaisa);
    if (typeof input.funding === "string") data.funding = input.funding;
    if (input.sellerSharePercent === null) data.sellerSharePercent = null;
    else if (typeof input.sellerSharePercent === "number") data.sellerSharePercent = input.sellerSharePercent;
    const updated = await this.prisma.deliveryFreeRule.update({ where: { id }, data, include: { targets: true } });
    await this.prisma.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "FREE_RULE_UPDATED",
        targetType: "DeliveryFreeRule",
        targetId: id,
        metadata: { isActive: updated.isActive },
      },
    });
    return { rule: this.serializeFreeRule(updated) };
  }

  /** Seller: own free-delivery offers for own products only. */
  async sellerFreeRules(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const rules = await this.prisma.deliveryFreeRule.findMany({
      where: { sellerId: seller.id },
      include: { targets: true },
      orderBy: { createdAt: "desc" },
    });
    return { rules: rules.map((rule) => this.serializeFreeRule(rule)) };
  }

  /** Seller: create an offer for own products; funding must be seller/shared. */
  async createSellerFreeRule(authorization: string | undefined, input: CreateFreeRuleDto) {
    const { seller, userId } = await this.sellerContext(authorization);
    if (input.kind !== "PRODUCT") throw new BadRequestException("Sellers can only create product free-delivery offers.");
    if (input.funding === "PLATFORM") throw new BadRequestException("A seller offer cannot be funded entirely by ANAN. Choose Seller or Shared funding.");
    const productIds = (input.targets ?? []).filter((t) => t.kind === "PRODUCT").map((t) => t.targetId);
    if (productIds.length) {
      const owned = await this.prisma.product.count({ where: { id: { in: productIds }, sellerId: seller.id } });
      if (owned !== productIds.length) throw new ForbiddenException("A seller offer may only target the seller's own products.");
    }
    const rule = await this.prisma.deliveryFreeRule.create({
      data: {
        name: input.name,
        kind: "PRODUCT",
        scope: input.scope ?? "ELIGIBLE_SHARE",
        funding: (input.funding as "SELLER" | "SHARED") ?? "SELLER",
        sellerSharePercent: input.sellerSharePercent ?? null,
        minQuantity: input.minQuantity ?? 1,
        minOrderPaisa: input.minOrderPaisa ? BigInt(input.minOrderPaisa) : null,
        maxSubsidyPaisa: input.maxSubsidyPaisa ? BigInt(input.maxSubsidyPaisa) : null,
        divisions: input.divisions ?? [],
        sellerId: seller.id,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        createdByUserId: userId,
        targets: { create: (input.targets ?? []).map((t) => ({ kind: t.kind, targetId: t.targetId, mode: t.mode ?? "INCLUDE" })) },
      },
      include: { targets: true },
    });
    return { rule: this.serializeFreeRule(rule) };
  }

  /** Seller: toggle own offer. Subtree isolation is enforced by sellerId. */
  async updateSellerFreeRule(authorization: string | undefined, id: string, input: UpdateFreeRuleDto) {
    const { seller } = await this.sellerContext(authorization);
    const current = await this.prisma.deliveryFreeRule.findUnique({ where: { id, sellerId: seller.id } });
    if (!current) throw new NotFoundException("Offer not found.");
    const data: Record<string, unknown> = {};
    if (typeof input.isActive === "boolean") data.isActive = input.isActive;
    if (typeof input.name === "string") data.name = input.name;
    if (typeof input.maxSubsidyPaisa === "string") data.maxSubsidyPaisa = BigInt(input.maxSubsidyPaisa);
    const updated = await this.prisma.deliveryFreeRule.update({ where: { id }, data, include: { targets: true } });
    return { rule: this.serializeFreeRule(updated) };
  }

  /** Admin: recent shipments with delivery mode and subsidy snapshot. */
  async adminShipments(authorization?: string) {
    await this.staffContext(authorization);
    const rows = await this.prisma.courierShipment.findMany({
      include: {
        sellerOrder: {
          select: {
            id: true,
            deliveryMode: true,
            deliveryBaseFeePaisa: true,
            deliveryFeePaisa: true,
            deliverySubsidyPaisa: true,
            billableWeightGrams: true,
            seller: { select: { id: true, storeName: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return {
      shipments: rows.map((row) => ({
        id: row.id,
        sellerOrderId: row.sellerOrderId,
        courierName: row.courierName,
        provider: row.provider,
        trackingNumber: row.trackingNumber,
        status: row.status,
        deliveryMode: row.sellerOrder.deliveryMode,
        baseFeePaisa: row.sellerOrder.deliveryBaseFeePaisa?.toString() ?? null,
        finalFeePaisa: row.sellerOrder.deliveryFeePaisa.toString(),
        subsidyPaisa: row.sellerOrder.deliverySubsidyPaisa?.toString() ?? null,
        billableWeightGrams: row.sellerOrder.billableWeightGrams,
        storeName: row.sellerOrder.seller.storeName,
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  /** Admin changes one courier: toggle, environment or pickup store. */
  async updateSetting(
    authorization: string | undefined,
    providerInput: string,
    input: { enabled?: boolean; environment?: string; storeId?: string; storeName?: string; webhookSecret?: string },
  ) {
    const actor = await this.staffContext(authorization);
    const provider = parseProvider(providerInput);
    if (!provider) throw new NotFoundException("Unknown delivery partner.");
    await this.settings();

    const enabled = typeof input.enabled === "boolean" ? input.enabled : undefined;
    if (enabled === true && !credentialStatus()[provider]) {
      throw new BadRequestException(
        `Add the ${COURIER_LABELS[provider]} keys to the server environment before switching it on.`,
      );
    }
    const current = await this.prisma.courierSetting.findUniqueOrThrow({ where: { provider } });
    const storeId = typeof input.storeId === "string" ? input.storeId.trim().slice(0, 80) : undefined;
    const storeName = typeof input.storeName === "string" ? input.storeName.trim().slice(0, 120) : undefined;
    const environment = typeof input.environment === "string" && ["production", "sandbox", "development"].includes(input.environment)
      ? input.environment
      : undefined;

    const setting =     await this.prisma.courierSetting.update({
      where: { provider },
      data: {
        ...(enabled !== undefined ? { enabled } : {}),
        ...(environment !== undefined ? { environment } : {}),
        ...(storeId !== undefined ? { storeId } : {}),
        ...(storeName !== undefined ? { storeName } : {}),
        hasCredentials: credentialStatus()[provider],
        updatedByUserId: actor.userId,
      },
    });

    await this.prisma.adminAuditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "COURIER_SETTING_UPDATED",
        targetType: "COURIER_SETTING",
        targetId: setting.id,
        metadata: { provider, enabled: setting.enabled, previousEnabled: current.enabled },
      },
    });
    return {
      courier: this.serializeSetting(setting),
      message: enabled === undefined ? `${COURIER_LABELS[provider]} saved.` : enabled ? `${COURIER_LABELS[provider]} is now on.` : `${COURIER_LABELS[provider]} is now off.`,
    };
  }

  /** Public probe: which couriers a seller may book right now. */
  async publicCouriers() {
    const rows = await this.settings();
    const creds = credentialStatus();
    return {
      couriers: rows.map((row) => ({
        provider: row.provider,
        slug: COURIER_SLUGS[row.provider],
        label: COURIER_LABELS[row.provider],
        enabled: row.enabled,
        ready: row.enabled && creds[row.provider],
      })),
    };
  }

  /**
   * Postcode lookup for the product page: the delivery fee, the delivery
   * window (in days) and the couriers that are on, all for one postcode.
   * The caller passes the division name resolved from its own geo data;
   * the fee comes from the same DeliveryRate table the checkout prices
   * with, so the number shown here is the number charged at checkout.
   */
  async postcodeCheck(postcode: string, divisionName?: string, subtotalPaisa?: string) {
    const code = (postcode ?? "").trim();
    if (!/^\d{4}$/.test(code)) {
      throw new BadRequestException("Enter a 4-digit Bangladeshi postcode.");
    }
    const subtotal = subtotalPaisa && /^\d{1,18}$/.test(subtotalPaisa) ? BigInt(subtotalPaisa) : 0n;
    const rates = await this.prisma.deliveryRate.findMany({
      where: { active: true },
      select: { division: true, feePaisa: true, freeAboveSubtotalPaisa: true, minDays: true, maxDays: true },
    });
    const rate = resolveDeliveryRate(rates, divisionName);
    const priced = rate ? priceDelivery(rate, subtotal) : null;
    const rows = await this.settings();
    const creds = credentialStatus();
    return {
      postcode: code,
      division: divisionName?.trim() || null,
      feePaisa: priced ? priced.feePaisa.toString() : null,
      feePaisaBase: rate ? rate.feePaisa.toString() : null,
      freeAboveSubtotalPaisa: rate?.freeAboveSubtotalPaisa?.toString() ?? null,
      freeShippingApplied: priced?.freeShippingApplied ?? false,
      minDays: priced?.minDays ?? null,
      maxDays: priced?.maxDays ?? null,
      couriers: rows.map((row) => ({
        provider: row.provider,
        slug: COURIER_SLUGS[row.provider],
        label: COURIER_LABELS[row.provider],
        enabled: row.enabled,
        ready: row.enabled && creds[row.provider],
      })),
    };
  }

  // ------------------------------------------------------- seller bookings

  private async identifiers(sellerId: string): Promise<StoredIdentifiers> {
    const row = await this.prisma.cmsSetting.findUnique({ where: { key: `${IDENTIFIER_KEY}:${sellerId}` } }).catch(() => null);
    const value = (row?.value ?? {}) as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.trunc(v) : undefined);
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : undefined);
    return {
      pathaoStoreId: str(value.pathaoStoreId),
      pathaoCityId: num(value.pathaoCityId),
      pathaoZoneId: num(value.pathaoZoneId),
      pathaoAreaId: num(value.pathaoAreaId),
      redxStoreId: str(value.redxStoreId),
      redxDeliveryAreaId: num(value.redxDeliveryAreaId),
      carrybeeStoreId: str(value.carrybeeStoreId),
      ecourierCity: str(value.ecourierCity),
      ecourierThana: str(value.ecourierThana),
      ecourierArea: str(value.ecourierArea),
      ecourierZip: str(value.ecourierZip),
      division: str(value.division),
      district: str(value.district),
      upazila: str(value.upazila),
      area: str(value.area),
      postalCode: str(value.postalCode),
      divisionId: num(value.divisionId),
      districtId: num(value.districtId),
      upazilaId: num(value.upazilaId),
      postcodeId: num(value.postcodeId),
    };
  }

  /** A seller's saved courier identifiers (store IDs, city/zone/area IDs). */
  async sellerIdentifiers(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const ids = await this.identifiers(seller.id);
    return { identifiers: ids };
  }

  async updateSellerIdentifiers(authorization: string | undefined, input: StoredIdentifiers) {
    const { seller } = await this.sellerContext(authorization);
    const existing = await this.identifiers(seller.id);
    const next: StoredIdentifiers = { ...existing };
    const apply = <K extends keyof StoredIdentifiers>(key: K, value: StoredIdentifiers[K]) => {
      if (value !== undefined) next[key] = value;
    };
    apply("pathaoStoreId", input.pathaoStoreId);
    apply("pathaoCityId", input.pathaoCityId);
    apply("pathaoZoneId", input.pathaoZoneId);
    apply("pathaoAreaId", input.pathaoAreaId);
    apply("redxStoreId", input.redxStoreId);
    apply("redxDeliveryAreaId", input.redxDeliveryAreaId);
    apply("carrybeeStoreId", input.carrybeeStoreId);
    apply("ecourierCity", input.ecourierCity);
    apply("ecourierThana", input.ecourierThana);
    apply("ecourierArea", input.ecourierArea);
    apply("ecourierZip", input.ecourierZip);
    apply("division", input.division);
    apply("district", input.district);
    apply("upazila", input.upazila);
    apply("area", input.area);
    apply("postalCode", input.postalCode);
    apply("divisionId", input.divisionId);
    apply("districtId", input.districtId);
    apply("upazilaId", input.upazilaId);
    apply("postcodeId", input.postcodeId);

    await this.prisma.cmsSetting.upsert({
      where: { key: `${IDENTIFIER_KEY}:${seller.id}` },
      create: { key: `${IDENTIFIER_KEY}:${seller.id}`, value: next as never },
      update: { value: next as never },
    });
    return { identifiers: next, message: "Delivery details saved." };
  }

  private recipientOf(snapshot: unknown) {
    const s = (snapshot ?? {}) as Record<string, unknown>;
    const str = (v: unknown, fallback = "") => (typeof v === "string" && v.trim() ? v.trim() : fallback);
    const addressParts = [
      str(s.addressLine),
      str(s.area),
      str(s.upazila),
      str(s.district),
      str(s.division),
      str(s.postalCode),
    ].filter(Boolean);
    return {
      name: str(s.recipientName) || str(s.name) || "Customer",
      phone: normalizeBdPhone(str(s.phone)),
      address: addressParts.join(", ") || "Bangladesh",
      city: str(s.district) || str(s.division) || "Dhaka",
      thana: str(s.upazila) || str(s.area) || str(s.district) || "Unknown",
      area: str(s.area) || str(s.upazila) || "Unknown",
      zip: str(s.postalCode),
      division: str(s.division),
      district: str(s.district),
    };
  }

  /**
   * Book a parcel with an enabled courier for one accepted seller order.
   * Re-booking the same seller order returns the parcel already booked.
   */
  async bookDelivery(authorization: string | undefined, sellerOrderId: string, providerInput: string, note?: string) {
    const { userId, seller } = await this.sellerContext(authorization);
    const provider = parseProvider(providerInput);
    if (!provider) throw new BadRequestException("Choose a delivery partner.");

    const sellerOrder = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, sellerId: seller.id },
      include: {
        shipment: true,
        items: { select: { productNameEn: true, quantity: true } },
        order: {
          select: {
            id: true,
            status: true,
            paymentMethod: true,
            paymentStatus: true,
            totalPaisa: true,
            addressSnapshot: true,
            user: { select: { name: true, phone: true } },
          },
        },
      },
    });
    if (!sellerOrder) throw new NotFoundException("Seller order not found.");
    if (sellerOrder.shipment?.provider) {
      return { shipment: sellerOrder.shipment, message: "This parcel is already booked with " + COURIER_LABELS[sellerOrder.shipment.provider] + ".", replayed: true };
    }
    if (!["ACCEPTED", "PROCESSING", "SHIPPED"].includes(sellerOrder.status)) {
      throw new ConflictException("Accept the order before booking a delivery.");
    }
    if (sellerOrder.order.status === "CANCELLED") throw new ConflictException("This order was cancelled, so no delivery can be booked.");

    const rows = await this.settings();
    const setting = rows.find((row) => row.provider === provider);
    if (!setting?.enabled) {
      throw new ServiceUnavailableException(`${COURIER_LABELS[provider]} is switched off. Ask the Admin to turn it on, or book a manual shipment.`);
    }
    if (!credentialStatus()[provider]) {
      throw new ServiceUnavailableException(`${COURIER_LABELS[provider]} has no server keys yet. Ask the Admin to add them, or book a manual shipment.`);
    }

    const ids = await this.identifiers(seller.id);
    const recipient = this.recipientOf(sellerOrder.order.addressSnapshot);
    const phone = recipient.phone || normalizeBdPhone(sellerOrder.order.user.phone);
    if (!/^01\d{9}$/.test(phone)) {
      throw new BadRequestException("The buyer phone number on this order is not a valid mobile number, so the courier cannot book it.");
    }
    const merchantOrderId = `ANAN-${sellerOrder.id.slice(-10).toUpperCase()}`;
    const itemDescription = sellerOrder.items.map((i) => `${i.productNameEn} x${i.quantity}`).join(", ").slice(0, 200) || "ANAN order";
    const codAmountPaisa = sellerOrder.order.paymentMethod === "CASH_ON_DELIVERY" ? sellerOrder.order.totalPaisa : 0n;
    const itemQuantity = sellerOrder.items.reduce((sum, i) => sum + i.quantity, 0);

    let pathaoAuthToken: string | null = null;
    if (provider === "PATHAO") {
      try {
        pathaoAuthToken = await this.client.createPathaoToken("PATHAO");
      } catch (error) {
        throw new ServiceUnavailableException(error instanceof Error ? error.message : "Pathao sign-in failed.");
      }
    }

    const storeId =
      provider === "PATHAO" ? (ids.pathaoStoreId ?? setting.storeId) :
      provider === "REDX" ? (ids.redxStoreId ?? setting.storeId) :
      provider === "CARRYBEE" ? (ids.carrybeeStoreId ?? setting.storeId) :
      setting.storeId;

    let booking;
    try {
      booking = await this.client.book(provider, {
        merchantOrderId,
        recipientName: recipient.name || sellerOrder.order.user.name || "Customer",
        recipientPhone: phone,
        recipientAddress: recipient.address,
        codAmountPaisa,
        itemDescription,
        itemQuantity,
        storeId,
        storeName: setting.storeName || seller.storeName,
        cityId: ids.pathaoCityId ?? ids.carrybeeStoreId ? ids.pathaoCityId : undefined,
        zoneId: ids.pathaoZoneId,
        areaId: ids.pathaoAreaId ?? ids.redxDeliveryAreaId,
        deliveryAreaId: ids.redxDeliveryAreaId,
        deliveryAreaName: recipient.district || recipient.division || recipient.city,
        recipientCity: ids.ecourierCity ?? recipient.city,
        recipientThana: ids.ecourierThana ?? recipient.thana,
        recipientArea: ids.ecourierArea ?? recipient.area,
        recipientZip: ids.ecourierZip ?? recipient.zip,
        pathaoAuthToken,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The courier could not book this parcel.";
      throw new ServiceUnavailableException(message);
    }
    if (!booking.consignmentId && !booking.trackingNumber) {
      throw new ServiceUnavailableException(`${COURIER_LABELS[provider]} booked the parcel but returned no tracking number. Try again, or book a manual shipment.`);
    }

    const shipment = await withSerializableRetry(this.prisma, async (tx) => {
      const existing = await tx.courierShipment.findUnique({ where: { sellerOrderId } });
      if (existing?.provider) return existing;
      const created = await tx.courierShipment.upsert({
        where: { sellerOrderId },
        create: {
          sellerOrderId,
          courierName: COURIER_LABELS[provider],
          trackingNumber: booking.trackingNumber,
          trackingUrl: booking.trackingUrl,
          status: "LABEL_CREATED",
          provider,
          consignmentId: booking.consignmentId || null,
          merchantOrderId,
          providerStatus: booking.providerStatus,
          codAmountPaisa: booking.codAmountPaisa,
          deliveryChargePaisa: booking.deliveryChargePaisa,
          bookedAt: new Date(),
          events: {
            create: {
              status: "LABEL_CREATED",
              description: `${COURIER_LABELS[provider]} parcel booked. Tracking ${booking.trackingNumber}.${note ? ` Note: ${note.slice(0, 200)}` : ""}`,
            },
          },
        },
        update: {
          courierName: COURIER_LABELS[provider],
          trackingNumber: booking.trackingNumber,
          trackingUrl: booking.trackingUrl,
          provider,
          consignmentId: booking.consignmentId || null,
          merchantOrderId,
          providerStatus: booking.providerStatus,
          codAmountPaisa: booking.codAmountPaisa,
          deliveryChargePaisa: booking.deliveryChargePaisa,
          bookedAt: new Date(),
          cancelledAt: null,
        },
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { status: "SHIPPED" } });
      await tx.orderEvent.create({
        data: {
          orderId: sellerOrder.order.id,
          actorUserId: userId,
          actorRole: "SELLER",
          eventType: "COURIER_BOOKED",
          note: `${COURIER_LABELS[provider]} parcel booked (${booking.trackingNumber}).`,
          metadata: { sellerOrderId, provider, consignmentId: booking.consignmentId, trackingNumber: booking.trackingNumber },
        },
      });
      return created;
    });
    this.logger.log(`Booked ${provider} parcel ${booking.trackingNumber} for seller order ${sellerOrderId}.`);
    return { shipment, message: `${COURIER_LABELS[provider]} parcel booked. Tracking number ${booking.trackingNumber}.` };
  }

  /** Cancel the courier booking (where the courier supports it) and clear the parcel. */
  async cancelBooking(authorization: string | undefined, sellerOrderId: string, reason?: string) {
    const { userId, seller } = await this.sellerContext(authorization);
    const shipment = await this.prisma.courierShipment.findFirst({
      where: { sellerOrderId, sellerOrder: { sellerId: seller.id } },
      include: { sellerOrder: { select: { orderId: true } } },
    });
    if (!shipment) throw new NotFoundException("No shipment to cancel for this order.");
    if (!shipment.provider) throw new ConflictException("This shipment was entered by hand, so there is no courier booking to cancel.");
    if (shipment.cancelledAt) return { shipment, message: "This parcel is already cancelled." };
    if (["DELIVERED", "RETURNED"].includes(shipment.status)) {
      throw new ConflictException("A delivered parcel cannot be cancelled.");
    }

    try {
      await this.client.cancel(shipment.provider, shipment.consignmentId ?? shipment.trackingNumber, reason?.trim().slice(0, 300) || "Seller cancelled the delivery.", shipment.merchantOrderId ?? undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The courier could not cancel this parcel.";
      // Keep the parcel row: the seller can retry, and the buyer still sees
      // the shipment. A failed cancel must never strand tracking.
      throw new ServiceUnavailableException(message);
    }

    const updated = await withSerializableRetry(this.prisma, async (tx) => {
      const row = await tx.courierShipment.update({
        where: { id: shipment.id },
        data: {
          status: "DELIVERY_FAILED",
          providerStatus: "cancelled",
          cancelledAt: new Date(),
          events: { create: { status: "DELIVERY_FAILED", description: `Delivery cancelled with ${COURIER_LABELS[shipment.provider!]}. ${reason?.trim().slice(0, 200) ?? ""}`.trim() } },
        },
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      await tx.orderEvent.create({
        data: {
          orderId: shipment.sellerOrder.orderId,
          actorUserId: userId,
          actorRole: "SELLER",
          eventType: "COURIER_BOOKING_CANCELLED",
          note: `Seller cancelled the ${COURIER_LABELS[shipment.provider!]} delivery.`,
          metadata: { sellerOrderId, provider: shipment.provider },
        },
      });
      return row;
    });
    return { shipment: updated, message: "Delivery booking cancelled." };
  }

  /** Ask the courier for the latest status now, instead of waiting for a webhook. */
  async refreshStatus(authorization: string | undefined, sellerOrderId: string) {
    const { seller } = await this.sellerContext(authorization);
    const shipment = await this.prisma.courierShipment.findFirst({
      where: { sellerOrderId, sellerOrder: { sellerId: seller.id } },
    });
    if (!shipment) throw new NotFoundException("No shipment for this order yet.");
    if (!shipment.provider) throw new ConflictException("This shipment was entered by hand, so there is no courier status to refresh.");

    let pathaoAuthToken: string | null = null;
    if (shipment.provider === "PATHAO") {
      try {
        pathaoAuthToken = await this.client.createPathaoToken("PATHAO");
      } catch (error) {
        throw new ServiceUnavailableException(error instanceof Error ? error.message : "Pathao sign-in failed.");
      }
    }
    let update;
    try {
      update = await this.client.fetchStatus(
        shipment.provider,
        shipment.consignmentId ?? shipment.trackingNumber,
        shipment.merchantOrderId ?? undefined,
        pathaoAuthToken,
      );
    } catch (error) {
      throw new ServiceUnavailableException(error instanceof Error ? error.message : "The courier status could not be read.");
    }
    const applied = await this.applyStatusUpdate(shipment.id, update, "COURIER_STATUS_REFRESHED");
    return { shipment: applied, providerStatus: update.providerStatus, message: "Delivery status refreshed." };
  }

  /** Buyer tracking view: every seller shipment on the buyer's own order. */
  async buyerTracking(authorization: string | undefined, orderId: string) {
    const userId = await this.customerContext(authorization);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: {
        sellerOrders: {
          include: {
            seller: { select: { storeName: true } },
            shipment: { include: { events: { orderBy: { occurredAt: "asc" } } } },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!order) throw new NotFoundException("Order not found.");
    return {
      order: { id: order.id, status: order.status, paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus },
      shipments: order.sellerOrders.map((sellerOrder) => ({
        sellerOrderId: sellerOrder.id,
        seller: sellerOrder.seller,
        status: sellerOrder.status,
        shipment: sellerOrder.shipment
          ? {
              id: sellerOrder.shipment.id,
              courierName: sellerOrder.shipment.courierName,
              provider: sellerOrder.shipment.provider,
              label: sellerOrder.shipment.provider ? COURIER_LABELS[sellerOrder.shipment.provider] : sellerOrder.shipment.courierName,
              trackingNumber: sellerOrder.shipment.trackingNumber,
              trackingUrl: sellerOrder.shipment.trackingUrl,
              status: sellerOrder.shipment.status,
              providerStatus: sellerOrder.shipment.providerStatus,
              codAmountPaisa: sellerOrder.shipment.codAmountPaisa?.toString() ?? null,
              bookedAt: sellerOrder.shipment.bookedAt?.toISOString() ?? null,
              deliveredAt: sellerOrder.shipment.deliveredAt?.toISOString() ?? null,
              events: sellerOrder.shipment.events.map((e) => ({
                status: e.status,
                description: e.description,
                occurredAt: e.occurredAt.toISOString(),
              })),
            }
          : null,
      })),
    };
  }

  // ------------------------------------------------------------ webhooks

  /**
   * One courier webhook. Verification uses the shared secret the Admin saved
   * for that courier (falling back to the env secret of the same name), then
   * the parsed status moves the shipment. A repeated delivery is a no-op.
   */
  async handleWebhook(providerInput: string, body: unknown, headers: Record<string, string | undefined>) {
    const provider = parseProvider(providerInput);
    if (!provider) throw new NotFoundException("Unknown delivery partner.");
    if (provider === "ECOURIER") throw new BadRequestException("EcoCourier does not send webhooks. Use Refresh status instead.");

    const record = (body ?? {}) as Record<string, unknown>;
    const headerBag: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(headers)) headerBag[key.toLowerCase()] = value;

    // The library verifies with the credentials it was built with, so build
    // with the env secret first; a per-courier saved secret is checked too.
    const envSecret = (process.env[COURIER_WEBHOOK_SECRET_ENV[provider]] ?? "").trim();
    let verification = await this.client.verifyWebhook(provider, body as string | object, headerBag);

    if (!verification.valid) {
      const rows = await this.settings();
      const saved = (rows.find((row) => row.provider === provider)?.webhookSecret ?? "").trim();
      if (saved && secretMatches(headerBag.authorization?.replace(/^Bearer\\s+/i, "") ?? headerBag["api-access-token"] ?? headerBag["x-pathao-merchant-webhook-integration-secret"] ?? headerBag["x-carrybee-webhook-signature"] ?? headerBag["x-paperfly-webhook-secret"], saved)) {
        verification = { valid: true };
      }
    }
    if (!envSecret && !verification.valid) {
      // No secret at all: the route stays closed rather than trusting anyone.
      throw new ServiceUnavailableException(`Set ${COURIER_WEBHOOK_SECRET_ENV[provider]} (or save the webhook secret in Admin → Delivery) to accept ${COURIER_LABELS[provider]} webhooks.`);
    }
    if (!verification.valid) {
      throw new UnauthorizedException(verification.error ?? "Invalid courier webhook.");
    }

    const parsed = this.client.parseWebhook(provider, body);
    if (!parsed || !parsed.consignment) {
      return { received: true, matched: false, message: "Webhook received; nothing to update." };
    }

    const dedupeKey = shortHash(provider, parsed.consignment, parsed.update.providerStatus, String(record.timestamp ?? record.updated_at ?? ""));
    const claimed = await this.prisma.courierWebhookEvent
      .create({ data: { provider, dedupeKey, consignment: parsed.consignment, status: parsed.update.providerStatus, rawBody: record as never, processed: false } })
      .catch(() => null);
    if (!claimed) return { received: true, matched: false, duplicate: true, message: "This courier update was already processed." };

    const shipment = await this.findShipment(provider, parsed.consignment, parsed.merchantOrderId);
    if (!shipment) {
      await this.prisma.courierWebhookEvent.update({ where: { id: claimed.id }, data: { processed: true } });
      this.logger.warn(`Courier webhook for ${provider} consignment ${parsed.consignment} matched no shipment.`);
      return { received: true, matched: false, message: "No shipment matched this update." };
    }

    await this.applyStatusUpdate(shipment.id, parsed.update, "COURIER_WEBHOOK");
    await this.prisma.courierWebhookEvent.update({ where: { id: claimed.id }, data: { processed: true } });
    return { received: true, matched: true, shipmentId: shipment.id, status: parsed.update.mapping };
  }

  private async findShipment(provider: CourierProvider, consignment: string, merchantOrderId: string | null) {
    const byConsignment = await this.prisma.courierShipment.findFirst({
      where: { provider, OR: [{ consignmentId: consignment }, { trackingNumber: consignment }] },
      select: { id: true },
    });
    if (byConsignment) return byConsignment;
    if (merchantOrderId) {
      return this.prisma.courierShipment.findFirst({
        where: { provider, merchantOrderId },
        select: { id: true },
      });
    }
    return null;
  }

  /**
   * Write one courier status onto its shipment. Delivery runs the same
   * finance and loyalty effects as the seller's manual status buttons, because
   * both paths describe the same real-world delivery.
   */
  async applyStatusUpdate(
    shipmentId: string,
    update: { providerStatus: string; mapping: string; description?: string | null },
    source: "COURIER_WEBHOOK" | "COURIER_STATUS_REFRESHED" | "SELLER_MANUAL",
  ) {
    return withSerializableRetry(this.prisma, async (tx) => {
      const shipment = await tx.courierShipment.findUnique({
        where: { id: shipmentId },
        include: { sellerOrder: { select: { id: true, orderId: true, subtotalPaisa: true } } },
      });
      if (!shipment) throw new NotFoundException("Shipment not found.");
      if (shipment.cancelledAt) return shipment;

      const now = new Date();
      const mapped = update.mapping;
      const alreadyDelivered = shipment.status === "DELIVERED";
      const data: Record<string, unknown> = { providerStatus: update.providerStatus.slice(0, 120) || null };
      if (mapped === "DELIVERED" && !alreadyDelivered) data.deliveredAt = now;
      if (mapped === "PICKED_UP" && !shipment.shippedAt) data.shippedAt = now;
      if (mapped === "DELIVERED" || mapped === "RETURNED") data.status = mapped;

      const shouldRecordEvent =
        shipment.providerStatus !== update.providerStatus || ["DELIVERED", "RETURNED", "DELIVERY_FAILED"].includes(mapped);
      if (shouldRecordEvent && mapped !== "UNKNOWN") {
        data.events = {
          create: {
            status: mapped === "UNKNOWN" ? shipment.status : mapped,
            description: update.description?.slice(0, 500) || `Courier status: ${update.providerStatus}`,
            occurredAt: now,
          },
        };
      }
      const updated = await tx.courierShipment.update({
        where: { id: shipmentId },
        data: data as never,
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });

      const sellerOrderId = shipment.sellerOrder.id;
      if (mapped === "PICKED_UP" || mapped === "IN_TRANSIT" || mapped === "OUT_FOR_DELIVERY") {
        await tx.sellerOrder.updateMany({ where: { id: sellerOrderId, status: { in: ["ACCEPTED", "PROCESSING"] } }, data: { status: "SHIPPED" } });
      } else if (mapped === "DELIVERED" && !alreadyDelivered) {
        await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { status: "DELIVERED" } });
        await this.recordDeliveredEffects(tx, sellerOrderId, shipment.sellerOrder.subtotalPaisa);
      }
      if (shouldRecordEvent) {
        await tx.orderEvent.create({
          data: {
            orderId: shipment.sellerOrder.orderId,
            actorRole: "SYSTEM",
            eventType: source === "COURIER_WEBHOOK" ? "COURIER_WEBHOOK_STATUS" : "COURIER_STATUS_UPDATED",
            note: update.description?.slice(0, 500) || `Courier status changed to ${update.providerStatus}.`,
            metadata: { sellerOrderId, shipmentId, provider: shipment.provider, providerStatus: update.providerStatus, mapped },
          },
        });
        const siblings = await tx.sellerOrder.findMany({ where: { orderId: shipment.sellerOrder.orderId }, select: { status: true } });
        if (siblings.length && siblings.every((s) => s.status === "DELIVERED")) {
          await tx.order.update({ where: { id: shipment.sellerOrder.orderId }, data: { status: "DELIVERED" } });
        } else if (siblings.some((s) => s.status === "SHIPPED" || s.status === "DELIVERED")) {
          await tx.order.update({ where: { id: shipment.sellerOrder.orderId }, data: { status: "SHIPPED" } });
        }
      }
      return updated;
    });
  }

  /** Settlement and loyalty for a courier-confirmed delivery. */
  private async recordDeliveredEffects(tx: Prisma.TransactionClient, sellerOrderId: string, subtotalPaisa: bigint) {
    await this.finance.recordDelivered(tx, sellerOrderId);
    const row = await tx.sellerOrder.findUniqueOrThrow({
      where: { id: sellerOrderId },
      select: { order: { select: { userId: true } } },
    });
    const spend = subtotalPaisa;
    const points = pointsForDeliveredSpend(spend);
    const account = await tx.loyaltyAccount.upsert({
      where: { userId: row.order.userId },
      create: { userId: row.order.userId, lifetimeSpendPaisa: spend, pointsBalance: points, tier: loyaltyTierForSpend(spend) },
      update: { lifetimeSpendPaisa: { increment: spend }, pointsBalance: { increment: points } },
    });
    const tier = loyaltyTierForSpend(account.lifetimeSpendPaisa);
    if (tier !== account.tier) {
      await tx.loyaltyAccount.update({
        where: { userId: row.order.userId },
        data: { tier },
      });
    }
    if (points > 0) {
      await tx.loyaltyLedger.create({
        data: {
          sellerOrderId,
          accountId: account.id,
          userId: row.order.userId,
          type: "ORDER_EARN",
          points,
          amountPaisa: spend,
          description: `Earned ${points} points for delivered order.`,
        },
      });
    }
    await tx.sellerOrder.updateMany({
      where: { id: sellerOrderId, loyaltyCreditedAt: null },
      data: { loyaltyCreditedAt: new Date() },
    });
  }
}
