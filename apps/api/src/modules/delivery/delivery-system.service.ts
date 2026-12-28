import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { DeliveryService } from "./delivery.service";
import { COURIER_LABELS, COURIER_SLUGS, credentialStatus, parseProvider, type CourierProvider } from "./courier-providers";
import { computeDeliveryMoney, splitCodDue } from "./delivery-money";
import { validatePartnerInput, type PartnerInput } from "./delivery-partners";
import { adminWriteTx, sellerWriteTx } from "./session-guard";
import { COURIER_WEBHOOK_SECRET_ENV } from "./courier-client";
import { CourierPermissionsService } from "./courier-permissions.service";
import { DEFAULT_POLICY, DEFAULT_ZONE_RATES, effectiveSellerSetting, validateSellerSetting, type DeliveryChargePolicy, type SellerDeliverySetting } from "./delivery-charge";
import { priceShipmentDelivery } from "../customers/free-delivery-engine";

/**
 * Delivery management system layer over the existing courier module:
 * partner registry (Admin platform + seller own), seller delivery
 * dashboard, shipment detail + printable label, manual partner
 * assignment/marking, per-order delivery money breakdown with mismatch
 * flags, and Admin/seller override (rebook / change partner / cancel)
 * with reason + audit. Booking itself stays in DeliveryService so the
 * idempotent claim, permission engine and webhook handling are reused.
 */
@Injectable()
export class DeliverySystemService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: DeliveryService,
    private readonly permissions: CourierPermissionsService,
  ) {}

  // ------------------------------------------------------------- helpers

  private fieldError(errors: Array<{ field: string; messageEn: string; messageBn: string }>) {
    return new BadRequestException({
      code: "VALIDATION",
      message: errors[0]?.messageEn ?? "Check the highlighted fields.",
      fieldErrors: errors,
    });
  }

  private serializePartner(row: any, extra: Record<string, unknown> = {}) {
    return {
      id: row.id,
      ownerType: row.ownerType,
      sellerId: row.sellerId,
      kind: row.kind,
      provider: row.provider,
      name: row.name,
      phone: row.phone,
      coverageZones: row.coverageZones,
      coverageDistricts: row.coverageDistricts,
      baseRateInsidePaisa: row.baseRateInsidePaisa?.toString() ?? null,
      baseRateOutsidePaisa: row.baseRateOutsidePaisa?.toString() ?? null,
      enabled: row.enabled,
      priority: row.priority,
      environment: row.environment,
      // Env-var NAME only; the secret value is never stored or returned.
      credentialEnvPrefix: row.credentialEnvPrefix,
      notes: row.notes,
      lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
      lastTestStatus: row.lastTestStatus,
      lastTestMessage: row.lastTestMessage,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      ...extra,
    };
  }

  private async partnerStats(partner: any) {
    const shipmentWhere = partner.kind === "BUILTIN" && partner.provider
      ? { OR: [{ partnerId: partner.id }, { provider: partner.provider, partnerId: null }] }
      : { partnerId: partner.id };
    const [total, delivered, returned, codRows, deliveredRows] = await Promise.all([
      this.prisma.courierShipment.count({ where: shipmentWhere as never }),
      this.prisma.courierShipment.count({ where: { ...(shipmentWhere as object), status: "DELIVERED" } as never }),
      this.prisma.courierShipment.count({ where: { ...(shipmentWhere as object), status: "RETURNED" } as never }),
      this.prisma.codSettlement.findMany({
        where: { status: { in: ["EXPECTED", "COLLECTED", "REMITTANCE_PENDING", "RECONCILIATION_REQUIRED"] }, shipment: shipmentWhere as never },
        select: { expectedAmountPaisa: true, collectedAmountPaisa: true, remittedAmountPaisa: true },
        take: 1000,
      }).catch(() => []),
      this.prisma.courierShipment.findMany({
        where: { ...(shipmentWhere as object), status: "DELIVERED", deliveredAt: { not: null }, bookedAt: { not: null } } as never,
        select: { bookedAt: true, deliveredAt: true }, take: 500, orderBy: { deliveredAt: "desc" },
      }),
    ]);
    const codPending = (codRows as Array<{ expectedAmountPaisa: bigint; remittedAmountPaisa: bigint | null }>).reduce((sum, r) => sum + (r.expectedAmountPaisa - (r.remittedAmountPaisa ?? 0n)), 0n);
    const avgDays = deliveredRows.length
      ? Math.round((deliveredRows.reduce((sum, r) => sum + (r.deliveredAt!.getTime() - r.bookedAt!.getTime()), 0) / deliveredRows.length / 86400000) * 10) / 10
      : null;
    return {
      parcels: total,
      delivered,
      returned,
      deliveredPercent: total ? Math.round((delivered / total) * 1000) / 10 : null,
      avgDeliveryDays: avgDays,
      codPendingPaisa: codPending.toString(),
      codPendingCount: codRows.length,
    };
  }

  private async builtinStatus(partner: any) {
    if (partner.kind !== "BUILTIN" || !partner.provider) {
      return {
        credentialStatus: "MANUAL_NO_API",
        credentialDetail: "Manual partner — no API credentials. Assign by hand and mark pickup/delivery/COD.",
        webhookConfigured: false, webhookPath: null,
      };
    }
    const provider = partner.provider as CourierProvider;
    const envReady = credentialStatus()[provider];
    const [central, setting, sellerAccounts] = await Promise.all([
      this.prisma.courierAccount.findFirst({ where: { provider, isCentral: true }, select: { encryptedFields: true, environment: true, isActive: true } }).catch(() => null),
      this.prisma.courierSetting.findUnique({ where: { provider } }).catch(() => null),
      this.prisma.sellerCourierAccount.count({ where: { provider, isActive: true, connectionStatus: "CONNECTED" } }).catch(() => 0),
    ]);
    const centralFields = (central?.encryptedFields ?? "").split(",").filter(Boolean);
    const configured = envReady || centralFields.length > 0;
    return {
      credentialStatus: configured ? "CONFIGURED" : "NOT_CONFIGURED",
      credentialDetail: configured
        ? `Credentials present (${envReady ? "server env" : "encrypted central account"}; values never shown). ${sellerAccounts} seller account(s) connected.`
        : `No central credentials yet. Add them in the ${COURIER_LABELS[provider]} account screen or server env (${partner.credentialEnvPrefix ?? provider}_*). Sellers can still use their own connected account.`,
      credentialFields: centralFields,
      webhookConfigured: Boolean((process.env[COURIER_WEBHOOK_SECRET_ENV[provider]] ?? "").trim() || setting?.webhookSecret?.trim()),
      webhookPath: provider === "ECOURIER" ? null : `/api/v1/delivery/webhooks/${COURIER_SLUGS[provider]}`,
    };
  }

  // ------------------------------------------------------- admin partners

  async adminPartners(authorization?: string) {
    await this.delivery.staffActor(authorization);
    await this.delivery.ensureBuiltinPartners();
    const rows = await this.prisma.deliveryPartner.findMany({
      orderBy: [{ ownerType: "asc" }, { priority: "asc" }, { createdAt: "asc" }],
      include: { seller: { select: { storeName: true } } },
    });
    const partners = [];
    for (const row of rows) {
      partners.push(this.serializePartner(row, {
        storeName: row.seller?.storeName ?? null,
        ...(await this.builtinStatus(row)),
        stats: await this.partnerStats(row),
      }));
    }
    return { partners };
  }

  async adminCreatePartner(authorization: string | undefined, input: PartnerInput & { provider?: string }) {
    const actor = await this.delivery.staffActor(authorization);
    const provider = input.provider ? parseProvider(input.provider) : null;
    if (input.provider && !provider) throw this.fieldError([{ field: "provider", messageEn: "Choose a built-in courier provider.", messageBn: "বিল্ট-ইন কুরিয়ার প্রোভাইডার বেছে নিন।" }]);
    const kind = provider ? "BUILTIN" : "CUSTOM_MANUAL";
    const { errors, value } = validatePartnerInput(
      { ...input, kind, name: input.name ?? (provider ? COURIER_LABELS[provider] : ""), phone: input.phone ?? (provider ? "01700000000" : "") },
      { requireNamePhone: !provider },
    );
    if (errors.length) throw this.fieldError(errors);
    if (provider) {
      const existing = await this.prisma.deliveryPartner.findFirst({ where: { ownerType: "PLATFORM", kind: "BUILTIN", provider } });
      if (existing) throw new ConflictException(`${COURIER_LABELS[provider]} is already in the partner registry. Edit that row instead.`);
    }
    const created = await adminWriteTx(this.prisma, actor, async (tx) => {
      const row = await tx.deliveryPartner.create({
        data: {
          ownerType: "PLATFORM", kind, provider,
          name: value.name, phone: provider ? (input.phone ? value.phone : "") : value.phone,
          coverageZones: value.coverageZones.length ? value.coverageZones : ["ALL_BANGLADESH"],
          coverageDistricts: value.coverageDistricts,
          baseRateInsidePaisa: value.baseRateInsidePaisa, baseRateOutsidePaisa: value.baseRateOutsidePaisa,
          enabled: value.enabled ?? true, priority: value.priority, environment: value.environment,
          credentialEnvPrefix: value.credentialEnvPrefix ?? provider, notes: value.notes,
          createdByUserId: actor.userId,
        },
      });
      await tx.adminAuditLog.create({ data: { actorUserId: actor.userId, action: "DELIVERY_PARTNER_CREATED", targetType: "DeliveryPartner", targetId: row.id, metadata: { kind, provider, name: row.name } } });
      return row;
    });
    return { partner: this.serializePartner(created, { ...(await this.builtinStatus(created)), stats: await this.partnerStats(created) }), message: "Delivery partner added." };
  }

  async adminUpdatePartner(authorization: string | undefined, id: string, input: PartnerInput) {
    const actor = await this.delivery.staffActor(authorization);
    const existing = await this.prisma.deliveryPartner.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Delivery partner not found.");
    const merged: PartnerInput = {
      name: input.name ?? existing.name, phone: input.phone ?? (existing.phone || "01700000000"),
      coverageZones: input.coverageZones ?? existing.coverageZones,
      coverageDistricts: input.coverageDistricts ?? existing.coverageDistricts,
      priority: input.priority ?? existing.priority,
      environment: input.environment ?? existing.environment,
      credentialEnvPrefix: input.credentialEnvPrefix ?? existing.credentialEnvPrefix,
      baseRateInsidePaisa: input.baseRateInsidePaisa ?? existing.baseRateInsidePaisa?.toString() ?? null,
      baseRateOutsidePaisa: input.baseRateOutsidePaisa ?? existing.baseRateOutsidePaisa?.toString() ?? null,
      notes: input.notes ?? existing.notes,
    };
    const { errors, value } = validatePartnerInput(merged, { requireNamePhone: existing.kind === "CUSTOM_MANUAL" });
    if (errors.length) throw this.fieldError(errors);
    const updated = await adminWriteTx(this.prisma, actor, async (tx) => {
      const row = await tx.deliveryPartner.update({
        where: { id },
        data: {
          name: value.name, phone: existing.kind === "BUILTIN" && !input.phone ? existing.phone : value.phone,
          coverageZones: value.coverageZones, coverageDistricts: value.coverageDistricts,
          baseRateInsidePaisa: value.baseRateInsidePaisa, baseRateOutsidePaisa: value.baseRateOutsidePaisa,
          enabled: input.enabled ?? existing.enabled, priority: value.priority,
          environment: value.environment, credentialEnvPrefix: value.credentialEnvPrefix, notes: value.notes,
        },
      });
      // One truth for built-in couriers: registry enable/mode mirrors the
      // courier switchboard the booking path already checks.
      if (row.kind === "BUILTIN" && row.provider) {
        await tx.courierSetting.upsert({
          where: { provider: row.provider },
          create: { provider: row.provider, enabled: row.enabled, environment: row.environment },
          update: { enabled: row.enabled, environment: row.environment },
        });
      }
      await tx.adminAuditLog.create({ data: { actorUserId: actor.userId, action: "DELIVERY_PARTNER_UPDATED", targetType: "DeliveryPartner", targetId: row.id, metadata: { enabled: row.enabled, priority: row.priority, environment: row.environment } } });
      return row;
    });
    return { partner: this.serializePartner(updated, { ...(await this.builtinStatus(updated)), stats: await this.partnerStats(updated) }), message: "Delivery partner saved." };
  }

  async adminDeletePartner(authorization: string | undefined, id: string) {
    const actor = await this.delivery.staffActor(authorization);
    const existing = await this.prisma.deliveryPartner.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Delivery partner not found.");
    if (existing.kind === "BUILTIN") throw new ConflictException("Built-in couriers cannot be deleted. Disable the partner instead — booked parcels keep tracking.");
    const shipments = await this.prisma.courierShipment.count({ where: { partnerId: id } });
    if (shipments > 0) throw new ConflictException(`This partner already carried ${shipments} parcel(s), so it cannot be deleted. Disable it instead.`);
    await adminWriteTx(this.prisma, actor, async (tx) => {
      await tx.deliveryPartner.delete({ where: { id } });
      await tx.adminAuditLog.create({ data: { actorUserId: actor.userId, action: "DELIVERY_PARTNER_DELETED", targetType: "DeliveryPartner", targetId: id, metadata: { name: existing.name } } });
    });
    return { message: "Delivery partner deleted." };
  }

  /** Mock-safe health check: configuration only, never a live courier call
   * with possibly-wrong credentials, and never a fake "connected". */
  async testPartner(authorization: string | undefined, id: string, scope: "admin" | "seller") {
    const row = await this.prisma.deliveryPartner.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Delivery partner not found.");
    let save: (data: Record<string, unknown>) => Promise<unknown>;
    if (scope === "admin") {
      const actor = await this.delivery.staffActor(authorization);
      save = (data) => adminWriteTx(this.prisma, actor, (tx) => tx.deliveryPartner.update({ where: { id }, data: data as never }));
    } else {
      const { seller, sessionId } = await this.delivery.sellerContext(authorization);
      if (row.ownerType !== "SELLER" || row.sellerId !== seller.id) throw new NotFoundException("Delivery partner not found.");
      save = (data) => sellerWriteTx(this.prisma, sessionId, (tx) => tx.deliveryPartner.update({ where: { id }, data: data as never }));
    }
    const status = await this.builtinStatus(row);
    const ok = row.kind === "CUSTOM_MANUAL" ? Boolean(row.phone) : status.credentialStatus === "CONFIGURED";
    const message = row.kind === "CUSTOM_MANUAL"
      ? (row.phone ? `Manual partner ready: call ${row.phone} to hand over parcels. No API to test.` : "Add a phone number so parcels can be handed over.")
      : ok
        ? "Configuration check passed: credentials are present (values never shown). This did not place a live courier call."
        : "Configuration check: no central credentials yet. Sellers with their own connected account can still book; add central credentials to enable platform booking.";
    await save({ lastTestedAt: new Date(), lastTestStatus: ok ? "OK" : "NOT_CONFIGURED", lastTestMessage: message });
    return { ok, status: ok ? "OK" : "NOT_CONFIGURED", message, credentialStatus: status.credentialStatus, webhookConfigured: status.webhookConfigured, webhookPath: status.webhookPath };
  }

  // ------------------------------------------------------ seller partners

  async sellerPartners(authorization?: string) {
    const { seller } = await this.delivery.sellerContext(authorization);
    await this.delivery.ensureBuiltinPartners();
    const own = await this.permissions.ownIntegrationEnabled(seller.id);
    const rows = await this.prisma.deliveryPartner.findMany({
      where: own.enabled ? { OR: [{ ownerType: "PLATFORM" }, { ownerType: "SELLER", sellerId: seller.id }] } : { ownerType: "PLATFORM" },
      orderBy: [{ ownerType: "asc" }, { priority: "asc" }, { createdAt: "asc" }],
    });
    const partners = [];
    for (const row of rows) {
      partners.push(this.serializePartner(row, {
        mine: row.ownerType === "SELLER",
        ...(await this.builtinStatus(row)),
        stats: await this.partnerStats(row),
      }));
    }
    return { partners, ownIntegrationEnabled: own.enabled };
  }

  async sellerCreatePartner(authorization: string | undefined, input: PartnerInput) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    await this.permissions.assertOwnIntegration(seller.id);
    const { errors, value } = validatePartnerInput({ ...input, kind: "CUSTOM_MANUAL" }, { requireNamePhone: true });
    if (errors.length) throw this.fieldError(errors);
    const created = await sellerWriteTx(this.prisma, sessionId, (tx) => tx.deliveryPartner.create({
      data: {
        ownerType: "SELLER", sellerId: seller.id, kind: "CUSTOM_MANUAL", provider: null,
        name: value.name, phone: value.phone,
        coverageZones: value.coverageZones.length ? value.coverageZones : ["ALL_BANGLADESH"],
        coverageDistricts: value.coverageDistricts,
        baseRateInsidePaisa: value.baseRateInsidePaisa, baseRateOutsidePaisa: value.baseRateOutsidePaisa,
        enabled: value.enabled ?? true, priority: value.priority, environment: "production", notes: value.notes,
      },
    }));
    return { partner: this.serializePartner(created, { mine: true }), message: "Your delivery partner added. Assign parcels to them from the shipment list." };
  }

  async sellerUpdatePartner(authorization: string | undefined, id: string, input: PartnerInput) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    await this.permissions.assertOwnIntegration(seller.id);
    const existing = await this.prisma.deliveryPartner.findFirst({ where: { id, ownerType: "SELLER", sellerId: seller.id } });
    if (!existing) throw new NotFoundException("Delivery partner not found.");
    const { errors, value } = validatePartnerInput({
      name: input.name ?? existing.name, phone: input.phone ?? existing.phone,
      coverageZones: input.coverageZones ?? existing.coverageZones,
      coverageDistricts: input.coverageDistricts ?? existing.coverageDistricts,
      priority: input.priority ?? existing.priority,
      baseRateInsidePaisa: input.baseRateInsidePaisa ?? existing.baseRateInsidePaisa?.toString() ?? null,
      baseRateOutsidePaisa: input.baseRateOutsidePaisa ?? existing.baseRateOutsidePaisa?.toString() ?? null,
      notes: input.notes ?? existing.notes,
    }, { requireNamePhone: true });
    if (errors.length) throw this.fieldError(errors);
    const updated = await sellerWriteTx(this.prisma, sessionId, (tx) => tx.deliveryPartner.update({
      where: { id },
      data: {
        name: value.name, phone: value.phone, coverageZones: value.coverageZones,
        coverageDistricts: value.coverageDistricts, baseRateInsidePaisa: value.baseRateInsidePaisa,
        baseRateOutsidePaisa: value.baseRateOutsidePaisa, enabled: input.enabled ?? existing.enabled,
        priority: value.priority, notes: value.notes,
      },
    }));
    return { partner: this.serializePartner(updated, { mine: true }), message: "Delivery partner saved." };
  }

  async sellerDeletePartner(authorization: string | undefined, id: string) {
    const { seller, sessionId } = await this.delivery.sellerContext(authorization);
    await this.permissions.assertOwnIntegration(seller.id);
    const existing = await this.prisma.deliveryPartner.findFirst({ where: { id, ownerType: "SELLER", sellerId: seller.id } });
    if (!existing) throw new NotFoundException("Delivery partner not found.");
    const shipments = await this.prisma.courierShipment.count({ where: { partnerId: id } });
    if (shipments > 0) throw new ConflictException(`This partner already carried ${shipments} parcel(s). Disable it instead of deleting.`);
    await sellerWriteTx(this.prisma, sessionId, (tx) => tx.deliveryPartner.delete({ where: { id } }));
    return { message: "Delivery partner deleted." };
  }

  // ------------------------------------------------------------ money

  async moneyBreakdown(sellerOrderId: string) {
    const row = await this.prisma.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      include: {
        shipment: true, codSettlement: true,
        deliverySubsidies: { select: { sellerSharePaisa: true, platformSharePaisa: true } },
        order: { select: { paymentMethod: true, paymentStatus: true, codDuePaisa: true, totalPaisa: true } },
      },
    });
    if (!row) throw new NotFoundException("Seller order not found.");
    const [siblings, ledger, paidEntries] = await Promise.all([
      this.prisma.sellerOrder.findMany({ where: { orderId: row.orderId }, select: { id: true, subtotalPaisa: true, platformFundedDiscountPaisa: true, deliveryFeePaisa: true } }),
      this.prisma.sellerLedgerEntry.findMany({ where: { sellerOrderId }, select: { kind: true, reference: true, amountPaisa: true } }),
      this.prisma.sellerLedgerEntry.count({ where: { sellerOrderId, payout: { status: "PAID" } } }).catch(() => 0),
    ]);
    const sellerBorne = row.deliverySubsidies.reduce((s, x) => s + x.sellerSharePaisa, 0n);
    const platformBorne = row.deliverySubsidies.reduce((s, x) => s + x.platformSharePaisa, 0n);
    const otherAdjustments = ledger
      .filter((e) => e.kind === "ADJUSTMENT" && e.reference !== "delivery-subsidy")
      .reduce((s, e) => s + e.amountPaisa, 0n)
      + ledger.filter((e) => e.kind === "REFUND").reduce((s, e) => s + e.amountPaisa, 0n);
    const isCod = row.order.paymentMethod === "CASH_ON_DELIVERY";
    return computeDeliveryMoney({
      paymentMethod: row.order.paymentMethod,
      paymentStatus: row.order.paymentStatus,
      shipmentStatus: row.shipment?.status ?? null,
      productPaisa: row.subtotalPaisa,
      platformFundedDiscountPaisa: row.platformFundedDiscountPaisa,
      deliveryChargedPaisa: row.deliveryFeePaisa,
      deliveryGrossPaisa: row.deliveryGrossFeePaisa,
      codFeePaisa: row.deliveryCodFeePaisa,
      sellerBornePaisa: sellerBorne,
      platformBornePaisa: platformBorne,
      courierActualPaisa: row.shipment?.actualCourierChargePaisa ?? null,
      commissionRateBps: row.commissionRateBps,
      codDueSharePaisa: isCod ? splitCodDue(siblings, row.order.codDuePaisa ?? row.order.totalPaisa, row.id) : null,
      cod: row.codSettlement ? {
        status: row.codSettlement.status,
        expectedPaisa: row.codSettlement.expectedAmountPaisa,
        collectedPaisa: row.codSettlement.collectedAmountPaisa,
        remittedPaisa: row.codSettlement.remittedAmountPaisa,
        adjustmentPaisa: row.codSettlement.adjustmentPaisa,
        sellerPayablePaisa: row.codSettlement.sellerPayablePaisa,
      } : null,
      otherAdjustmentsPaisa: otherAdjustments,
      sellerBorneDebited: ledger.some((e) => e.kind === "ADJUSTMENT" && e.reference === "delivery-subsidy"),
      paidOutManually: paidEntries > 0,
      delivered: row.status === "DELIVERED",
    });
  }

  async adminMoneyList(authorization?: string) {
    await this.delivery.staffActor(authorization);
    const rows = await this.prisma.sellerOrder.findMany({
      where: { status: { in: ["ACCEPTED", "PROCESSING", "SHIPPED", "DELIVERED"] } },
      orderBy: { updatedAt: "desc" }, take: 100,
      select: { id: true, orderId: true, status: true, seller: { select: { storeName: true } }, shipment: { select: { courierName: true, trackingNumber: true, status: true } } },
    });
    const items = [];
    for (const row of rows) {
      items.push({ sellerOrderId: row.id, orderId: row.orderId, storeName: row.seller.storeName, status: row.status, shipment: row.shipment, money: await this.moneyBreakdown(row.id) });
    }
    return { items, mismatches: items.filter((i) => i.money.flags.some((f) => f.severity === "warn")).length };
  }

  // -------------------------------------------------- seller dashboard

  async sellerDashboard(authorization?: string) {
    const { seller } = await this.delivery.sellerContext(authorization);
    const [orders, codPending] = await Promise.all([
      this.prisma.sellerOrder.findMany({
        where: { sellerId: seller.id, status: { in: ["ACCEPTED", "PROCESSING", "SHIPPED", "DELIVERED"] } },
        orderBy: { updatedAt: "desc" }, take: 100,
        select: {
          id: true, orderId: true, status: true, parcelReadyAt: true, deliveryFeePaisa: true, subtotalPaisa: true,
          order: { select: { paymentMethod: true, paymentStatus: true, addressSnapshot: true } },
          shipment: { select: { id: true, courierName: true, provider: true, trackingNumber: true, status: true, partnerId: true, manualPartnerName: true, autoBookingStatus: true, nextAutoRetryAt: true, lastAutoBookingError: true, bookedAt: true, deliveredAt: true } },
          codSettlement: { select: { status: true, expectedAmountPaisa: true, collectedAmountPaisa: true, remittedAmountPaisa: true } },
        },
      }),
      this.prisma.codSettlement.findMany({
        where: { sellerId: seller.id, status: { in: ["EXPECTED", "COLLECTED", "REMITTANCE_PENDING", "RECONCILIATION_REQUIRED"] } },
        select: { expectedAmountPaisa: true, remittedAmountPaisa: true },
      }),
    ]);
    const counts = { pendingPickup: 0, inTransit: 0, delivered: 0, returned: 0, awaitingBooking: 0, autoQueued: 0 };
    const shipments = orders.map((row) => {
      const st = row.shipment?.status;
      if (!row.shipment?.trackingNumber) counts.awaitingBooking += 1;
      if (row.shipment?.autoBookingStatus === "QUEUED") counts.autoQueued += 1;
      if (st === "LABEL_CREATED" || st === "PICKUP_REQUESTED" || (!st && row.status !== "DELIVERED")) counts.pendingPickup += 1;
      if (st === "PICKED_UP" || st === "IN_TRANSIT" || st === "OUT_FOR_DELIVERY") counts.inTransit += 1;
      if (st === "DELIVERED" || row.status === "DELIVERED") counts.delivered += 1;
      if (st === "RETURNED") counts.returned += 1;
      const address = (row.order.addressSnapshot ?? {}) as Record<string, unknown>;
      return {
        sellerOrderId: row.id, orderId: row.orderId, status: row.status,
        parcelReady: Boolean(row.parcelReadyAt),
        paymentMethod: row.order.paymentMethod, paymentStatus: row.order.paymentStatus,
        destinationDistrict: typeof address.district === "string" ? address.district : null,
        productPaisa: row.subtotalPaisa.toString(), deliveryFeePaisa: row.deliveryFeePaisa.toString(),
        shipment: row.shipment ? {
          ...row.shipment,
          nextAutoRetryAt: row.shipment.nextAutoRetryAt?.toISOString() ?? null,
          bookedAt: row.shipment.bookedAt?.toISOString() ?? null,
          deliveredAt: row.shipment.deliveredAt?.toISOString() ?? null,
        } : null,
        cod: row.codSettlement ? {
          status: row.codSettlement.status,
          expectedPaisa: row.codSettlement.expectedAmountPaisa.toString(),
          collectedPaisa: row.codSettlement.collectedAmountPaisa?.toString() ?? null,
          remittedPaisa: row.codSettlement.remittedAmountPaisa?.toString() ?? null,
        } : null,
      };
    });
    return {
      counts: {
        ...counts,
        codPendingCount: codPending.length,
        codPendingPaisa: codPending.reduce((s, r) => s + (r.expectedAmountPaisa - (r.remittedAmountPaisa ?? 0n)), 0n).toString(),
      },
      shipments,
    };
  }

  // ------------------------------------------- shipment detail + label

  private async loadShipmentDetail(sellerOrderId: string) {
    const row = await this.prisma.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      include: {
        seller: { select: { id: true, storeName: true, contactPhone: true, address: true, district: true } },
        items: { select: { productNameEn: true, productNameBn: true, quantity: true, unitPricePaisa: true, lineTotalPaisa: true } },
        shipment: { include: { events: { orderBy: { occurredAt: "asc" } }, partner: true } },
        order: { select: { id: true, status: true, paymentMethod: true, paymentStatus: true, totalPaisa: true, addressSnapshot: true, createdAt: true, user: { select: { name: true, phone: true } } } },
      },
    });
    if (!row) throw new NotFoundException("Shipment not found.");
    return row;
  }

  private detailPayload(row: any, money: Awaited<ReturnType<DeliverySystemService["moneyBreakdown"]>>) {
    const address = (row.order.addressSnapshot ?? {}) as Record<string, unknown>;
    return {
      sellerOrderId: row.id, orderId: row.orderId, status: row.status,
      storeName: row.seller.storeName,
      customer: { name: row.order.user.name, phone: row.order.user.phone },
      address: {
        line: typeof address.addressLine === "string" ? address.addressLine : typeof address.address === "string" ? address.address : "",
        area: address.area ?? null, upazila: address.upazila ?? null,
        district: address.district ?? null, division: address.division ?? null,
        postalCode: address.postalCode ?? null,
      },
      items: row.items.map((i: any) => ({ name: i.productNameEn, nameBn: i.productNameBn, quantity: i.quantity, lineTotalPaisa: i.lineTotalPaisa.toString() })),
      parcel: { ready: Boolean(row.parcelReadyAt), weightGrams: row.parcelWeightGrams, zone: row.deliveryZone, bearer: row.deliveryBearer, reason: row.deliveryReason },
      shipment: row.shipment ? {
        id: row.shipment.id, courierName: row.shipment.courierName, provider: row.shipment.provider,
        partnerId: row.shipment.partnerId, partnerName: row.shipment.partner?.name ?? row.shipment.manualPartnerName ?? row.shipment.courierName,
        partnerPhone: row.shipment.partner?.phone ?? row.shipment.manualPartnerPhone ?? null,
        manual: !row.shipment.provider,
        trackingNumber: row.shipment.trackingNumber || null, trackingUrl: row.shipment.trackingUrl,
        status: row.shipment.status, providerStatus: row.shipment.providerStatus,
        autoBookingStatus: row.shipment.autoBookingStatus,
        autoBookingAttempts: row.shipment.autoBookingAttempts,
        nextAutoRetryAt: row.shipment.nextAutoRetryAt?.toISOString() ?? null,
        lastAutoBookingError: row.shipment.lastAutoBookingError,
        bookedAt: row.shipment.bookedAt?.toISOString() ?? null,
        deliveredAt: row.shipment.deliveredAt?.toISOString() ?? null,
        cancelledAt: row.shipment.cancelledAt?.toISOString() ?? null,
        timeline: row.shipment.events.map((e: any) => ({ status: e.status, description: e.description, source: e.source, occurredAt: e.occurredAt.toISOString() })),
      } : null,
      money,
    };
  }

  async sellerShipmentDetail(authorization: string | undefined, sellerOrderId: string) {
    const { seller } = await this.delivery.sellerContext(authorization);
    const row = await this.loadShipmentDetail(sellerOrderId);
    if (row.sellerId !== seller.id) throw new NotFoundException("Shipment not found.");
    return { shipment: this.detailPayload(row, await this.moneyBreakdown(sellerOrderId)) };
  }

  async adminShipmentDetailFull(authorization: string | undefined, sellerOrderId: string) {
    await this.delivery.staffActor(authorization);
    const row = await this.loadShipmentDetail(sellerOrderId);
    return { shipment: this.detailPayload(row, await this.moneyBreakdown(sellerOrderId)) };
  }

  /** Printable label/invoice data (web renders the print view). */
  async label(authorization: string | undefined, sellerOrderId: string, scope: "seller" | "admin") {
    const detail = scope === "admin"
      ? (await this.adminShipmentDetailFull(authorization, sellerOrderId)).shipment
      : (await this.sellerShipmentDetail(authorization, sellerOrderId)).shipment;
    return {
      label: {
        ...detail,
        cashCollectionAmountPaisa: detail.money.cashCollectionAmountPaisa,
        collectCash: detail.money.isCod,
        printedAt: new Date().toISOString(),
      },
    };
  }

  // ------------------------------------- manual assign / mark / override

  private async resolveActor(authorization: string | undefined, scope: "seller" | "admin", sellerOrderId: string) {
    const row = await this.prisma.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { id: true, sellerId: true, status: true, orderId: true, order: { select: { paymentMethod: true, codDuePaisa: true, totalPaisa: true } }, shipment: true },
    });
    if (!row) throw new NotFoundException("Seller order not found.");
    if (scope === "seller") {
      const actor = await this.delivery.sellerContext(authorization);
      if (row.sellerId !== actor.seller.id) throw new NotFoundException("Seller order not found.");
      return { row, sellerId: actor.seller.id, sessionId: actor.sessionId, userId: actor.userId, admin: null as null | { userId: string; sessionId: string } };
    }
    const admin = await this.delivery.staffActor(authorization);
    return { row, sellerId: row.sellerId, sessionId: null as string | null, userId: admin.userId, admin };
  }

  private async writeAs<T>(ctx: { sessionId: string | null; admin: { userId: string; sessionId: string } | null }, write: (tx: any) => Promise<T>): Promise<T> {
    if (ctx.admin) return adminWriteTx(this.prisma, ctx.admin, write as never);
    return sellerWriteTx(this.prisma, ctx.sessionId!, write as never);
  }

  /** Assign a custom/manual partner (own rider/local courier) to a parcel. */
  async assignManualPartner(authorization: string | undefined, sellerOrderId: string, partnerId: string, reason?: string, scope: "seller" | "admin" = "seller") {
    const ctx = await this.resolveActor(authorization, scope, sellerOrderId);
    const partner = await this.prisma.deliveryPartner.findFirst({
      where: { id: partnerId, kind: "CUSTOM_MANUAL", enabled: true, OR: [{ ownerType: "PLATFORM" }, { ownerType: "SELLER", sellerId: ctx.sellerId }] },
    });
    if (!partner) throw this.fieldError([{ field: "partnerId", messageEn: "Choose an enabled manual delivery partner.", messageBn: "চালু থাকা ম্যানুয়াল ডেলিভারি পার্টনার বেছে নিন।" }]);
    if (scope === "seller" && partner.ownerType === "SELLER") await this.permissions.assertOwnIntegration(ctx.sellerId);
    if (!["ACCEPTED", "PROCESSING", "SHIPPED"].includes(ctx.row.status)) throw new ConflictException("Accept the order before assigning a delivery partner.");
    if (ctx.row.shipment?.trackingNumber?.trim() && !ctx.row.shipment.cancelledAt && ctx.row.shipment.provider) {
      throw new ConflictException("This parcel is already booked with a courier. Cancel that booking first (with a reason), then assign a manual partner.");
    }
    const tracking = ctx.row.shipment?.trackingNumber?.trim() && !ctx.row.shipment.provider
      ? ctx.row.shipment.trackingNumber
      : `ANAN-M-${sellerOrderId.slice(-8).toUpperCase()}`;
    const siblings = await this.prisma.sellerOrder.findMany({ where: { orderId: ctx.row.orderId }, select: { id: true, subtotalPaisa: true, platformFundedDiscountPaisa: true, deliveryFeePaisa: true } });
    const codAmount = ctx.row.order.paymentMethod === "CASH_ON_DELIVERY"
      ? splitCodDue(siblings, ctx.row.order.codDuePaisa ?? ctx.row.order.totalPaisa, sellerOrderId)
      : 0n;
    const zoneRate = partner.baseRateInsidePaisa; // recorded as expected cost only when zone known below
    void zoneRate;
    const shipment = await this.writeAs(ctx, async (tx) => {
      const saved = await tx.courierShipment.upsert({
        where: { sellerOrderId },
        create: {
          sellerOrderId, courierName: partner.name, trackingNumber: tracking, status: "PICKUP_REQUESTED",
          provider: null, partnerId: partner.id, manualPartnerName: partner.name, manualPartnerPhone: partner.phone,
          codAmountPaisa: codAmount, bookedAt: new Date(), autoBookingStatus: "MANUAL",
          events: { create: { status: "PICKUP_REQUESTED", description: `Assigned to ${partner.name} (${partner.phone}). Pickup requested.${reason?.trim() ? ` Reason: ${reason.trim().slice(0, 200)}` : ""}`, source: "SELLER_MANUAL" } },
        },
        update: {
          courierName: partner.name, trackingNumber: tracking, status: "PICKUP_REQUESTED",
          provider: null, partnerId: partner.id, manualPartnerName: partner.name, manualPartnerPhone: partner.phone,
          codAmountPaisa: codAmount, bookedAt: new Date(), cancelledAt: null, autoBookingStatus: "MANUAL",
          events: { create: { status: "PICKUP_REQUESTED", description: `Assigned to ${partner.name} (${partner.phone}). Pickup requested.${reason?.trim() ? ` Reason: ${reason.trim().slice(0, 200)}` : ""}`, source: "SELLER_MANUAL" } },
        },
      });
      const existingCod = await tx.codSettlement.findUnique({ where: { sellerOrderId } });
      if (!existingCod || ["EXPECTED", "NOT_APPLICABLE"].includes(existingCod.status)) {
        await tx.codSettlement.upsert({
          where: { sellerOrderId },
          create: { shipmentId: saved.id, sellerOrderId, sellerId: ctx.sellerId, status: codAmount > 0n ? "EXPECTED" : "NOT_APPLICABLE", accountType: "SELLER", expectedAmountPaisa: codAmount },
          update: { shipmentId: saved.id, expectedAmountPaisa: codAmount, status: codAmount > 0n ? "EXPECTED" : "NOT_APPLICABLE" },
        });
      }
      await tx.orderEvent.create({
        data: {
          orderId: ctx.row.orderId, actorUserId: ctx.userId, actorRole: scope === "admin" ? "ADMIN" : "SELLER",
          eventType: "MANUAL_PARTNER_ASSIGNED",
          note: `Assigned to manual partner ${partner.name}. Tracking ${tracking}.${reason?.trim() ? ` Reason: ${reason.trim().slice(0, 200)}` : ""}`,
          metadata: { sellerOrderId, partnerId: partner.id },
        },
      });
      if (scope === "admin") {
        await tx.adminAuditLog.create({ data: { actorUserId: ctx.userId, action: "DELIVERY_MANUAL_ASSIGN", targetType: "SellerOrder", targetId: sellerOrderId, metadata: { partnerId: partner.id, reason: reason?.trim().slice(0, 300) ?? null } } });
      }
      return saved;
    });
    return { shipment: { id: shipment.id, trackingNumber: shipment.trackingNumber, status: shipment.status, partnerName: partner.name }, message: `Assigned to ${partner.name}. Pickup requested — print the label and hand over the parcel.` };
  }

  /** Manual status marking for manual partners: picked / out / delivered /
   * returned, with optional COD collected amount on delivery. Delivered
   * runs the same finance effects as a courier webhook. */
  async markManualStatus(
    authorization: string | undefined, sellerOrderId: string,
    input: { status: string; codCollectedPaisa?: string; note?: string },
    scope: "seller" | "admin" = "seller",
  ) {
    const ctx = await this.resolveActor(authorization, scope, sellerOrderId);
    const allowed = ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "RETURNED", "DELIVERY_FAILED"];
    if (!allowed.includes(input.status)) throw this.fieldError([{ field: "status", messageEn: "Choose a delivery status.", messageBn: "ডেলিভারির অবস্থা বেছে নিন।" }]);
    const shipment = ctx.row.shipment;
    if (!shipment) throw new ConflictException("Assign a delivery partner or book a courier first.");
    if (shipment.provider && scope === "seller") {
      throw new ConflictException("This parcel is booked with a courier; its status comes from the courier. Use Refresh status, or ask Admin to override with a reason.");
    }
    let codCollected: bigint | null = null;
    if (input.codCollectedPaisa !== undefined && input.codCollectedPaisa !== "") {
      if (!/^\d{1,12}$/.test(input.codCollectedPaisa.trim())) {
        throw this.fieldError([{ field: "codCollectedPaisa", messageEn: "Enter COD collected in paisa as a whole number (৳1,060 = 106000).", messageBn: "তোলা COD টাকা পয়সায় পূর্ণ সংখ্যায় লিখুন (৳১,০৬০ = 106000)।" }]);
      }
      codCollected = BigInt(input.codCollectedPaisa.trim());
    }
    const guard = ctx.sessionId ? { sellerSessionId: ctx.sessionId } : undefined;
    const updated = await this.delivery.applyStatusUpdate(
      shipment.id,
      { providerStatus: `manual:${input.status.toLowerCase()}`, mapping: input.status, description: input.note?.trim().slice(0, 300) || `Marked ${input.status.replaceAll("_", " ").toLowerCase()} by ${scope === "admin" ? "Admin" : "seller"} (manual partner).` },
      "SELLER_MANUAL",
      guard,
    );
    if (codCollected !== null) {
      await this.writeAs(ctx, async (tx) => {
        const cod = await tx.codSettlement.findUnique({ where: { sellerOrderId } });
        if (!cod) return;
        const mismatch = codCollected !== cod.expectedAmountPaisa;
        await tx.codSettlement.updateMany({
          where: { id: cod.id, status: { in: ["EXPECTED", "RECONCILIATION_REQUIRED"] } },
          data: {
            collectedAmountPaisa: codCollected, collectedAt: new Date(),
            status: mismatch ? "RECONCILIATION_REQUIRED" : "COLLECTED",
            ...(mismatch ? { discrepancyNote: `Manual partner collected ${codCollected!.toString()} paisa; expected ${cod.expectedAmountPaisa.toString()} paisa.` } : {}),
          },
        });
        await tx.orderEvent.create({
          data: {
            orderId: ctx.row.orderId, actorUserId: ctx.userId, actorRole: scope === "admin" ? "ADMIN" : "SELLER",
            eventType: "COD_COLLECTED_MANUAL",
            note: `COD collected by manual partner: ${codCollected!.toString()} paisa${mismatch ? " (differs from expected — reconciliation required)" : ""}.`,
            metadata: { sellerOrderId },
          },
        });
      });
    }
    if (scope === "admin") {
      await adminWriteTx(this.prisma, ctx.admin!, (tx) => tx.adminAuditLog.create({
        data: { actorUserId: ctx.userId, action: "DELIVERY_MANUAL_STATUS", targetType: "SellerOrder", targetId: sellerOrderId, metadata: { status: input.status, codCollectedPaisa: codCollected?.toString() ?? null, note: input.note?.trim().slice(0, 300) ?? null } },
      })).catch(() => undefined);
    }
    return { shipment: { id: updated.id, status: updated.status }, message: `Shipment marked ${input.status.replaceAll("_", " ").toLowerCase()}.` };
  }

  /** Override: cancel current booking (reason required) then rebook with a
   * chosen provider, or queue auto-booking again. Audited. */
  async overrideRebook(
    authorization: string | undefined, sellerOrderId: string,
    input: { provider?: string; partnerId?: string; reason?: string },
    scope: "seller" | "admin" = "seller",
  ) {
    const reason = input.reason?.trim() ?? "";
    if (reason.length < 3) throw this.fieldError([{ field: "reason", messageEn: "Write a short reason for changing the delivery partner.", messageBn: "ডেলিভারি পার্টনার বদলানোর সংক্ষিপ্ত কারণ লিখুন।" }]);
    const ctx = await this.resolveActor(authorization, scope, sellerOrderId);
    const shipment = ctx.row.shipment;
    if (shipment?.trackingNumber?.trim() && !shipment.cancelledAt && !["DELIVERED", "RETURNED"].includes(shipment.status)) {
      if (shipment.provider) {
        await this.delivery.cancelBookingForSystem(ctx.sellerId, sellerOrderId, reason);
      } else {
        await this.writeAs(ctx, async (tx) => {
          await tx.courierShipment.update({
            where: { id: shipment.id },
            data: { cancelledAt: new Date(), status: "DELIVERY_FAILED", providerStatus: "cancelled", events: { create: { status: "DELIVERY_FAILED", description: `Manual assignment cancelled. Reason: ${reason.slice(0, 200)}`, source: "SELLER_MANUAL" } } },
          });
        });
      }
    }
    let result: unknown;
    if (input.partnerId) {
      result = await this.assignManualPartner(authorization, sellerOrderId, input.partnerId, reason, scope);
    } else if (input.provider) {
      const provider = parseProvider(input.provider);
      if (!provider) throw this.fieldError([{ field: "provider", messageEn: "Choose a delivery partner.", messageBn: "ডেলিভারি পার্টনার বেছে নিন।" }]);
      result = await this.delivery.bookDeliveryForSystem(ctx.sellerId, sellerOrderId, provider, `Override rebook. Reason: ${reason.slice(0, 200)}`);
    } else {
      result = await this.delivery.queueAutoBooking(sellerOrderId, "override-rebook");
    }
    await this.writeAs(ctx, async (tx) => {
      await tx.orderEvent.create({
        data: {
          orderId: ctx.row.orderId, actorUserId: ctx.userId, actorRole: scope === "admin" ? "ADMIN" : "SELLER",
          eventType: "DELIVERY_PARTNER_CHANGED", note: `Delivery partner changed. Reason: ${reason.slice(0, 300)}`,
          metadata: { sellerOrderId, provider: input.provider ?? null, partnerId: input.partnerId ?? null },
        },
      });
      if (scope === "admin") {
        await tx.adminAuditLog.create({ data: { actorUserId: ctx.userId, action: "DELIVERY_OVERRIDE_REBOOK", targetType: "SellerOrder", targetId: sellerOrderId, metadata: { provider: input.provider ?? null, partnerId: input.partnerId ?? null, reason: reason.slice(0, 300) } } });
      }
    }).catch(() => undefined);
    return { result, message: "Delivery partner changed and recorded with your reason." };
  }


  // ------------------------------------------- delivery-fee determination
  /**
   * Live fee preview through the SAME engine checkout uses
   * (priceShipmentDelivery), so Admin/seller previews cannot drift from
   * what a customer is charged. Determination chain:
   * Admin policy → seller mode within bounds → zone base + weight over
   * included grams → free/promo best-wins → cap → + COD fee (never
   * waived) = final customer fee; shortfall bearer is reported.
   * Draft values preview unsaved edits; nothing is written here.
   */
  async feePreview(
    authorization: string | undefined,
    scope: "admin" | "seller",
    input: {
      zone?: string; weightGrams?: number; orderValuePaisa?: string; paymentMethod?: string;
      draftPolicy?: Record<string, unknown>; draftZoneRate?: Record<string, unknown>;
      draftSellerSetting?: Record<string, unknown>;
    },
  ) {
    let sellerId: string | null = null;
    if (scope === "admin") await this.delivery.staffActor(authorization);
    else sellerId = (await this.delivery.sellerContext(authorization)).seller.id;

    const zone = input.zone === "INSIDE_DHAKA" ? "INSIDE_DHAKA" : input.zone === "OUTSIDE_DHAKA" ? "OUTSIDE_DHAKA" : null;
    if (!zone) throw this.fieldError([{ field: "zone", messageEn: "Choose inside or outside Dhaka.", messageBn: "ঢাকার ভিতরে নাকি বাইরে বেছে নিন।" }]);
    const paisa = (raw: unknown, field: string): bigint | null => {
      if (raw === null || raw === undefined || raw === "") return null;
      if (!/^\d{1,12}$/.test(String(raw).trim())) throw this.fieldError([{ field, messageEn: "Enter a whole amount in paisa (৳60 = 6000).", messageBn: "পয়সায় পূর্ণ অঙ্ক লিখুন (৳৬০ = 6000)।" }]);
      return BigInt(String(raw).trim());
    };
    const orderValue = paisa(input.orderValuePaisa ?? "50000", "orderValuePaisa") ?? 0n;
    const weightGrams = Math.min(1_000_000, Math.max(0, Math.trunc(input.weightGrams ?? 1000)));

    const [policyRow, rateRow, sellerRow] = await Promise.all([
      this.prisma.deliveryChargePolicy.findUnique({ where: { id: "platform" } }).catch(() => null),
      this.prisma.deliveryRate.findFirst({ where: { division: zone } }).catch(() => null),
      sellerId ? this.prisma.sellerDeliverySetting.findUnique({ where: { sellerId } }).catch(() => null) : Promise.resolve(null),
    ]);
    const basePolicy: DeliveryChargePolicy = policyRow ? { ...policyRow, isFallback: false } : DEFAULT_POLICY;
    const draft = (scope === "admin" ? input.draftPolicy : undefined) ?? {};
    const policy: DeliveryChargePolicy = {
      ...basePolicy,
      sellerOverrideAllowed: typeof draft.sellerOverrideAllowed === "boolean" ? draft.sellerOverrideAllowed : basePolicy.sellerOverrideAllowed,
      sellerMinFeePaisa: paisa(draft.sellerMinFeePaisa, "sellerMinFeePaisa") ?? basePolicy.sellerMinFeePaisa,
      sellerMaxFeePaisa: paisa(draft.sellerMaxFeePaisa, "sellerMaxFeePaisa") ?? basePolicy.sellerMaxFeePaisa,
      maxDeliveryFeePaisa: draft.maxDeliveryFeePaisa === null ? null : paisa(draft.maxDeliveryFeePaisa, "maxDeliveryFeePaisa") ?? basePolicy.maxDeliveryFeePaisa,
      codFeePaisa: paisa(draft.codFeePaisa, "codFeePaisa") ?? basePolicy.codFeePaisa,
      freeAboveSubtotalPaisa: draft.freeAboveSubtotalPaisa === null ? null : paisa(draft.freeAboveSubtotalPaisa, "freeAboveSubtotalPaisa") ?? basePolicy.freeAboveSubtotalPaisa,
      includedWeightGrams: typeof draft.includedWeightGrams === "number" ? Math.min(100000, Math.max(0, Math.trunc(draft.includedWeightGrams))) : basePolicy.includedWeightGrams,
    };
    const fallbackRate = DEFAULT_ZONE_RATES[zone];
    const draftRate = (scope === "admin" ? input.draftZoneRate : undefined) ?? {};
    const rate = {
      feePaisa: paisa(draftRate.feePaisa, "feePaisa") ?? rateRow?.feePaisa ?? fallbackRate.feePaisa,
      freeAboveSubtotalPaisa: draftRate.freeAboveSubtotalPaisa === null ? null : paisa(draftRate.freeAboveSubtotalPaisa, "freeAboveSubtotalPaisa") ?? rateRow?.freeAboveSubtotalPaisa ?? fallbackRate.freeAboveSubtotalPaisa,
      weightFeePerStepPaisa: paisa(draftRate.weightFeePerStepPaisa, "weightFeePerStepPaisa") ?? rateRow?.weightFeePerStepPaisa ?? fallbackRate.weightFeePerStepPaisa ?? 0n,
    };
    const draftSetting = input.draftSellerSetting;
    const rawSetting: SellerDeliverySetting = draftSetting ? {
      mode: (["PLATFORM", "OWN_FLAT", "FREE", "FREE_ABOVE"].includes(String(draftSetting.mode)) ? draftSetting.mode : "PLATFORM") as SellerDeliverySetting["mode"],
      insideDhakaFeePaisa: paisa(draftSetting.insideDhakaFeePaisa, "insideDhakaFeePaisa"),
      outsideDhakaFeePaisa: paisa(draftSetting.outsideDhakaFeePaisa, "outsideDhakaFeePaisa"),
      freeAbovePaisa: paisa(draftSetting.freeAbovePaisa, "freeAbovePaisa"),
    } : {
      mode: (sellerRow?.mode ?? "PLATFORM") as SellerDeliverySetting["mode"],
      insideDhakaFeePaisa: sellerRow?.insideDhakaFeePaisa ?? null,
      outsideDhakaFeePaisa: sellerRow?.outsideDhakaFeePaisa ?? null,
      freeAbovePaisa: sellerRow?.freeAbovePaisa ?? null,
    };
    const settingErrors = validateSellerSetting(rawSetting, policy);
    const setting = effectiveSellerSetting(rawSetting, policy);

    const sellerFlat = setting.mode === "OWN_FLAT"
      ? (zone === "INSIDE_DHAKA" ? setting.insideDhakaFeePaisa : setting.outsideDhakaFeePaisa) : null;
    const minOrderRules = [
      ...(rate.freeAboveSubtotalPaisa !== null ? [{ id: `legacy:${zone}`, thresholdPaisa: rate.freeAboveSubtotalPaisa, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "PLATFORM" as const }] : []),
      ...(policy.freeAboveSubtotalPaisa !== null ? [{ id: "policy:free-above", thresholdPaisa: policy.freeAboveSubtotalPaisa, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "PLATFORM" as const }] : []),
      ...(setting.mode === "FREE" ? [{ id: "seller-mode:preview", thresholdPaisa: 0n, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "SELLER" as const }] : []),
      ...(setting.mode === "FREE_ABOVE" && setting.freeAbovePaisa !== null ? [{ id: "seller-mode:preview", thresholdPaisa: setting.freeAbovePaisa, divisions: [], sellerIds: [], categoryIds: [], maxSubsidyPaisa: null, eligibility: [], funding: "SELLER" as const }] : []),
    ];
    const priced = priceShipmentDelivery({
      lines: [{ productId: "preview", variantId: null, categoryId: "", sellerId: sellerId ?? "preview", quantity: 1, netPaisa: orderValue, weightGrams: weightGrams || null, lengthMm: null, widthMm: null, heightMm: null }],
      division: zone,
      feePaisa: sellerFlat ?? rate.feePaisa,
      minOrderRules, productRules: [],
      couponShippingPercent: 0, couponCampaignId: null, couponFunding: "PLATFORM",
      weightFeePerStepPaisa: sellerFlat !== null ? 0n : rate.weightFeePerStepPaisa,
      includedWeightGrams: policy.includedWeightGrams,
      maxGrossFeePaisa: policy.maxDeliveryFeePaisa,
    });
    const billable = priced.billableWeightGrams;
    const platformWeightFee = billable > policy.includedWeightGrams
      ? rate.weightFeePerStepPaisa * BigInt(Math.ceil((billable - policy.includedWeightGrams) / 500)) : 0n;
    const platformGrossRaw = rate.feePaisa + platformWeightFee;
    const platformGross = policy.maxDeliveryFeePaisa !== null && platformGrossRaw > policy.maxDeliveryFeePaisa ? policy.maxDeliveryFeePaisa : platformGrossRaw;
    const sellerFlatShortfall = sellerFlat !== null && platformGross > sellerFlat ? platformGross - sellerFlat : 0n;
    const codFee = input.paymentMethod === "PREPAID" ? 0n : policy.codFeePaisa;
    const customerPays = priced.finalFeePaisa + codFee;
    const sellerBears = (priced.subsidy?.sellerSharePaisa ?? 0n) + sellerFlatShortfall;
    const platformBears = priced.subsidy?.platformSharePaisa ?? 0n;
    const chain = [
      { step: "ADMIN_POLICY", labelEn: "Admin policy", labelBn: "অ্যাডমিন নীতি", detailEn: `Zone base, included ${policy.includedWeightGrams}g, cap ${policy.maxDeliveryFeePaisa === null ? "none" : policy.maxDeliveryFeePaisa.toString() + " paisa"}, COD fee ${policy.codFeePaisa.toString()} paisa, seller override ${policy.sellerOverrideAllowed ? "on" : "off"} (${policy.sellerMinFeePaisa.toString()}–${policy.sellerMaxFeePaisa.toString()} paisa).`, detailBn: "জোনের বেস রেট, অন্তর্ভুক্ত ওজন, ক্যাপ, COD ফি ও সেলার ওভাররাইডের সীমা অ্যাডমিন ঠিক করেন।" },
      { step: "SELLER_MODE", labelEn: "Seller mode within bounds", labelBn: "সীমার মধ্যে সেলারের মোড", detailEn: settingErrors.length ? "Draft setting is outside Admin bounds, so the platform rate prices instead." : `Mode: ${setting.mode}.`, detailBn: settingErrors.length ? "খসড়া সেটিং অ্যাডমিনের সীমার বাইরে, তাই প্ল্যাটফর্ম রেটই প্রযোজ্য।" : `মোড: ${setting.mode}।` },
      { step: "ZONE_WEIGHT", labelEn: "Zone + weight", labelBn: "জোন + ওজন", detailEn: `${zone} base ${rate.feePaisa.toString()} paisa + weight fee ${platformWeightFee.toString()} paisa over included grams.`, detailBn: "জোনের বেস ফি + অন্তর্ভুক্ত ওজনের বেশি অংশের ওজন ফি।" },
      { step: "FREE_PROMO", labelEn: "Free / promo (best wins)", labelBn: "ফ্রি / প্রমো (সেরাটা জেতে)", detailEn: priced.subsidy ? `Waived ${priced.totalSubsidyPaisa.toString()} paisa via ${priced.subsidy.source}.` : "No free-delivery offer applies at this order value.", detailBn: priced.subsidy ? "ফ্রি-ডেলিভারি অফারে ফি মওকুফ হয়েছে।" : "এই অর্ডার মূল্যে কোনো ফ্রি-ডেলিভারি অফার প্রযোজ্য নয়।" },
      { step: "FINAL", labelEn: "Final customer fee + who bears shortfall", labelBn: "চূড়ান্ত ফি + ঘাটতি কে বহন করবে", detailEn: `Customer pays ${customerPays.toString()} paisa (incl. COD fee ${codFee.toString()}); seller bears ${sellerBears.toString()}, platform bears ${platformBears.toString()}.`, detailBn: "কাস্টমার যা দেবে, সেলার ও প্ল্যাটফর্ম যা বহন করবে।" },
    ];
    return {
      preview: {
        zone, weightGrams, billableWeightGrams: billable, orderValuePaisa: orderValue.toString(),
        baseFeePaisa: rate.feePaisa.toString(), weightFeePaisa: platformWeightFee.toString(),
        grossFeePaisa: platformGross.toString(), sellerFlatPaisa: sellerFlat?.toString() ?? null,
        waivedPaisa: priced.totalSubsidyPaisa.toString(), codFeePaisa: codFee.toString(),
        customerPaysPaisa: customerPays.toString(), sellerBearsPaisa: sellerBears.toString(),
        platformBearsPaisa: platformBears.toString(),
        freeApplied: priced.freeShippingApplied,
        settingMode: setting.mode, settingErrors,
        chain,
        noteEn: "Preview only — checkout re-prices with the real cart, promos and coupon. Saved changes apply to new orders only; existing orders keep their snapshot.",
        noteBn: "শুধু প্রিভিউ — চেকআউটে আসল কার্ট, প্রমো ও কুপন দিয়ে আবার হিসাব হবে। পরিবর্তন শুধু নতুন অর্ডারে প্রযোজ্য; পুরনো অর্ডারের স্ন্যাপশট বদলাবে না।",
      },
    };
  }

  /** Admin fee change history from the audit log. */
  async feeHistory(authorization?: string) {
    await this.delivery.staffActor(authorization);
    const rows = await this.prisma.adminAuditLog.findMany({
      where: { action: { in: ["DELIVERY_CHARGE_POLICY_UPDATED", "DELIVERY_RATE_UPDATED"] } },
      orderBy: { createdAt: "desc" }, take: 50,
      include: { actor: { select: { name: true, email: true } } },
    }).catch(() => []);
    return {
      history: rows.map((row: any) => ({
        id: row.id, action: row.action, targetId: row.targetId,
        actor: row.actor?.name ?? row.actor?.email ?? "Admin",
        metadata: row.metadata, createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async adminProcessQueue(authorization?: string) {
    const actor = await this.delivery.staffActor(authorization);
    const result = await this.delivery.processAutoBookingQueue(25);
    await adminWriteTx(this.prisma, actor, (tx) => tx.adminAuditLog.create({
      data: { actorUserId: actor.userId, action: "DELIVERY_AUTO_BOOK_QUEUE_RUN", targetType: "DeliveryPartner", targetId: "queue", metadata: result },
    })).catch(() => undefined);
    return { ...result, message: `Auto-booking queue checked ${result.checked} parcel(s): ${result.booked} booked, ${result.failed} still waiting/failed.` };
  }
}
