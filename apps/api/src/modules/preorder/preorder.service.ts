import { BadRequestException, ConflictException, Injectable, Optional, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { Prisma } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { parsePlatformDateTime } from "../../database/platform-time";
import { PaymentsService } from "../payments/payments.service";
import { ADDRESS_SNAPSHOT_VERSION, buildAddressSnapshot } from "../customers/address-snapshot";
import {
  PreOrderSettingsDto,
  RecordAdvanceDto,
} from "./dto/preorder.dto";
import {
  lockAdminSessionForWrite,
  lockSellerSessionForWrite,
  lockSessionForWrite,
} from "../customers/customer-session";
import {
  acceptsReservations,
  advanceDuePaisa,
  outstandingPaisa,
  preOrderBlocksSale,
  reservationPaymentStatus,
} from "./preorder-policy";

const DATE_NOT_IN_PAST_TOLERANCE_MS = 60_000;

type SellerContext = { sellerId: string; userId: string; sessionId: string; verified: boolean; storeName: string };

@Injectable()
export class PreOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  /* ------------------------------------------------------------------ */
  /* Auth helpers                                                        */
  /* ------------------------------------------------------------------ */

  private async sessionUser(authorization: string | undefined, role: "SELLER" | "CUSTOMER" | "ADMIN") {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("Please sign in to continue.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { role, isActive: true } },
      select: {
        id: true,
        userId: true,
        user: { select: { sellerProfile: { select: { id: true, storeName: true, verifiedAt: true } } } },
      },
    });
    if (!session) throw new UnauthorizedException("Please sign in to continue.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return session;
  }

  private async sellerContext(authorization: string | undefined): Promise<SellerContext> {
    const session = await this.sessionUser(authorization, "SELLER");
    const seller = session.user.sellerProfile;
    if (!seller) throw new UnauthorizedException("An approved seller session is required.");
    return { sellerId: seller.id, userId: session.userId, sessionId: session.id, verified: Boolean(seller.verifiedAt), storeName: seller.storeName };
  }

  private async customerContext(authorization: string | undefined) {
    const session = await this.sessionUser(authorization, "CUSTOMER");
    return { customerId: session.userId, sessionId: session.id };
  }

  private async adminContext(authorization: string | undefined) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    return { adminId: actor.id, sessionId: actor.sessionId };
  }

  /* ------------------------------------------------------------------ */
  /* Serialisation                                                       */
  /* ------------------------------------------------------------------ */

  private serializeCampaign(row: {
    priceSnapshotPaisa: bigint;
    advancePaisa: bigint | null;
    [key: string]: unknown;
  }) {
    return {
      ...row,
      priceSnapshotPaisa: row.priceSnapshotPaisa.toString(),
      advancePaisa: row.advancePaisa?.toString() ?? null,
    };
  }

  private serializeReservation(row: {
    unitPricePaisa: bigint;
    advanceDuePaisa: bigint;
    paidPaisa: bigint;
    [key: string]: unknown;
  }) {
    return {
      ...row,
      unitPricePaisa: row.unitPricePaisa.toString(),
      advanceDuePaisa: row.advanceDuePaisa.toString(),
      paidPaisa: row.paidPaisa.toString(),
      outstandingPaisa: outstandingPaisa(row.unitPricePaisa, Number(row.quantity ?? 0), row.paidPaisa).toString(),
      totalPaisa: (row.unitPricePaisa * BigInt(Number(row.quantity ?? 0))).toString(),
    };
  }

  private reservationCode() {
    return `PO-${randomBytes(4).toString("hex").toUpperCase()}`;
  }

  private reservationStats(
    reservations: Array<{ status: string; quantity: number; unitPricePaisa?: bigint; advanceDuePaisa: bigint; paidPaisa: bigint; paymentStatus: string }>,
  ) {
    const active = reservations.filter((row) => row.status !== "CANCELLED" && row.status !== "EXPIRED");
    const sum = (pick: (row: (typeof reservations)[number]) => bigint) => active.reduce((total, row) => total + pick(row), 0n);
    return {
      reservations: active.length,
      reservedQuantity: active.reduce((total, row) => total + row.quantity, 0),
      paidCount: active.filter((row) => row.paymentStatus === "PAID").length,
      partialCount: active.filter((row) => row.paymentStatus === "PARTIALLY_PAID").length,
      unpaidCount: active.filter((row) => row.paymentStatus === "PENDING").length,
      noPaymentCount: active.filter((row) => row.paymentStatus === "NO_PAYMENT_REQUIRED").length,
      advanceCollectedPaisa: sum((row) => row.paidPaisa).toString(),
      advanceExpectedPaisa: sum((row) => row.advanceDuePaisa).toString(),
      remainingPaisa: active
        .reduce((total, row) => total + outstandingPaisa(row.unitPricePaisa ?? 0n, row.quantity, row.paidPaisa), 0n)
        .toString(),
      cancelled: reservations.filter((row) => row.status === "CANCELLED").length,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Public view used by the product page                                */
  /* ------------------------------------------------------------------ */

  async publicCampaignInfo(productId: string) {
    const campaign = await this.prisma.preOrderCampaign.findUnique({
      where: { productId },
      select: {
        status: true,
        startAt: true,
        endAt: true,
        expectedStockArrival: true,
        expectedDeliveryFrom: true,
        expectedDeliveryTo: true,
        minQuantity: true,
        maxQuantity: true,
        targetQuantity: true,
        advanceType: true,
        advancePercent: true,
        advancePaisa: true,
        balanceDueTiming: true,
        description: true,
        terms: true,
        allocationPolicy: true,
        cancellationPolicy: true,
        priceSnapshotPaisa: true,
        reservations: { where: { status: { notIn: ["CANCELLED", "EXPIRED"] } }, select: { quantity: true } },
      },
    });
    if (!campaign) return null;
    const reservedQuantity = campaign.reservations.reduce((total, row) => total + row.quantity, 0);
    return {
      status: campaign.status,
      acceptingReservations: acceptsReservations(campaign.status, campaign.startAt, campaign.endAt),
      blocksRegularSale: preOrderBlocksSale(campaign.status),
      startAt: campaign.startAt,
      endAt: campaign.endAt,
      expectedStockArrival: campaign.expectedStockArrival,
      expectedDeliveryFrom: campaign.expectedDeliveryFrom,
      expectedDeliveryTo: campaign.expectedDeliveryTo,
      minQuantity: campaign.minQuantity,
      maxQuantity: campaign.maxQuantity,
      targetQuantity: campaign.targetQuantity,
      advanceType: campaign.advanceType,
      advancePercent: campaign.advancePercent,
      advancePaisa: campaign.advancePaisa?.toString() ?? null,
      balanceDueTiming: campaign.balanceDueTiming,
      description: campaign.description,
      terms: campaign.terms,
      allocationPolicy: campaign.allocationPolicy,
      cancellationPolicy: campaign.cancellationPolicy,
      priceSnapshotPaisa: campaign.priceSnapshotPaisa.toString(),
      reservedQuantity,
      reservationCount: campaign.reservations.length,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Seller                                                              */
  /* ------------------------------------------------------------------ */

  async sellerCampaigns(authorization: string | undefined) {
    const { sellerId, verified } = await this.sellerContext(authorization);
    const campaigns = await this.prisma.preOrderCampaign.findMany({
      where: { sellerId },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      select: {
        id: true,
        productId: true,
        status: true,
        startAt: true,
        endAt: true,
        expectedStockArrival: true,
        expectedDeliveryFrom: true,
        expectedDeliveryTo: true,
        minQuantity: true,
        maxQuantity: true,
        targetQuantity: true,
        advanceType: true,
        advancePercent: true,
        advancePaisa: true,
        balanceDueTiming: true,
        description: true,
        terms: true,
        allocationPolicy: true,
        cancellationPolicy: true,
        priceSnapshotPaisa: true,
        stockArrivedQty: true,
        stockArrivedAt: true,
        closedAt: true,
        createdAt: true,
        product: { select: { id: true, nameEn: true, nameBn: true, slug: true, pricePaisa: true, stockOnHand: true, status: true } },
        reservations: {
          select: {
            id: true, quantity: true, unitPricePaisa: true, advanceDuePaisa: true, paidPaisa: true,
            status: true, paymentStatus: true, createdAt: true,
            customer: { select: { id: true, name: true, phone: true } },
          },
          orderBy: { createdAt: "asc" },
          take: 200,
        },
      },
    });
    return {
      sellerVerified: verified,
      campaigns: campaigns.map((campaign) => {
        const { reservations, product, ...rest } = campaign;
        return {
          ...this.serializeCampaign(rest),
          product: { ...product, pricePaisa: product.pricePaisa.toString() },
          stats: this.reservationStats(reservations),
          customers: reservations.map((row) => ({
            ...this.serializeReservation(row),
            customer: { name: row.customer.name ?? "ANAN customer", phone: row.customer.phone ?? null },
          })),
        };
      }),
    };
  }

  async sellerCampaignForProduct(authorization: string | undefined, productId: string) {
    const { sellerId } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, sellerId },
      select: { id: true, status: true, pricePaisa: true, nameEn: true },
    });
    if (!product) throw new NotFoundException("Product not found in your store.");
    const campaign = await this.prisma.preOrderCampaign.findUnique({
      where: { productId },
      select: {
        id: true, status: true, startAt: true, endAt: true, expectedStockArrival: true,
        expectedDeliveryFrom: true, expectedDeliveryTo: true, minQuantity: true, maxQuantity: true,
        targetQuantity: true, advanceType: true, advancePercent: true, advancePaisa: true,
        balanceDueTiming: true, description: true, terms: true, allocationPolicy: true,
        cancellationPolicy: true, priceSnapshotPaisa: true, stockArrivedQty: true, stockArrivedAt: true,
        closedAt: true, reservations: { select: { status: true, quantity: true, advanceDuePaisa: true, paidPaisa: true, paymentStatus: true } },
        events: { orderBy: { createdAt: "desc" }, take: 12, select: { id: true, actorRole: true, action: true, summary: true, createdAt: true } },
      },
    });
    if (!campaign) return { campaign: null, product: { ...product, pricePaisa: product.pricePaisa.toString() } };
    const { reservations, events, ...rest } = campaign;
    return {
      product: { ...product, pricePaisa: product.pricePaisa.toString() },
      campaign: { ...this.serializeCampaign(rest), stats: this.reservationStats(reservations), events },
    };
  }

  async saveSettings(authorization: string | undefined, productId: string, input: PreOrderSettingsDto) {
    const { sellerId, userId, sessionId } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, sellerId },
      select: {
        id: true, status: true, pricePaisa: true,
        preOrderCampaign: { select: { id: true, status: true, advanceType: true, advancePercent: true, advancePaisa: true, _count: { select: { reservations: true } } } },
      },
    });
    if (!product) throw new NotFoundException("Product not found in your store.");
    if (product.status === "ARCHIVED" || product.status === "SUSPENDED") {
      throw new ConflictException("Restore this listing before you can offer pre-order.");
    }
    const existing = product.preOrderCampaign;

    if (!input.enabled) {
      if (!existing) return { campaign: null, message: "Pre-order is already off for this listing." };
      if (existing._count.reservations > 0) {
        throw new ConflictException("This campaign already has customer reservations. Close it instead of deleting it.");
      }
      // No reservation exists yet, so the campaign row goes away completely.
      await this.prisma.$transaction(async (tx) => {
        await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
        await tx.preOrderCampaign.delete({ where: { id: existing.id } });
      });
      return { campaign: null, message: "Pre-order turned off." };
    }

    if (existing && !["PENDING_APPROVAL", "ACTIVE"].includes(existing.status)) {
      throw new ConflictException("This campaign has moved past the planning stage. Dates and advance can no longer change.");
    }

    // Dhaka wall-clock time, not the server zone (KI-073).
    const startAt = input.startAt ? parsePlatformDateTime(input.startAt) : new Date();
    if (!startAt) throw new BadRequestException("The pre-order start date is not valid.");
    const endAt = input.endAt ? parsePlatformDateTime(input.endAt) : null;
    if (input.endAt && !endAt) throw new BadRequestException("The pre-order end date is not valid.");
    if (endAt && endAt.getTime() <= startAt.getTime()) throw new BadRequestException("The pre-order end date must be after the start date.");
    if (startAt.getTime() < Date.now() - DATE_NOT_IN_PAST_TOLERANCE_MS && !existing) {
      // A campaign that should already be running is just started now instead
      // of being rejected over a clock skew of a few seconds.
      startAt.setTime(Date.now());
    }
    const expectedDeliveryFrom = input.expectedDeliveryFrom ? parsePlatformDateTime(input.expectedDeliveryFrom) : null;
    const expectedDeliveryTo = input.expectedDeliveryTo ? parsePlatformDateTime(input.expectedDeliveryTo) : null;
    if (input.expectedDeliveryFrom && !expectedDeliveryFrom) throw new BadRequestException("The expected delivery start date is not valid.");
    if (input.expectedDeliveryTo && !expectedDeliveryTo) throw new BadRequestException("The expected delivery end date is not valid.");
    if (expectedDeliveryFrom && expectedDeliveryTo && expectedDeliveryTo.getTime() < expectedDeliveryFrom.getTime()) {
      throw new BadRequestException("The expected delivery window ends before it starts.");
    }
    if (input.minQuantity && input.maxQuantity && input.minQuantity > input.maxQuantity) {
      throw new BadRequestException("Minimum order quantity cannot be larger than the maximum.");
    }

    const advanceType = input.advanceType;
    if (advanceType === "PERCENT" && (!input.advancePercent || input.advancePercent < 1)) {
      throw new BadRequestException("Choose the advance percentage (1–100).");
    }
    if (advanceType === "FIXED" && (!input.advancePaisa || input.advancePaisa < 100)) {
      throw new BadRequestException("The fixed advance must be at least ৳1.");
    }
    const unitPrice = product.pricePaisa;
    if (advanceType === "PERCENT" && input.advancePercent === 100) {
      // valid: full advance
    }
    if (advanceType === "FIXED" && BigInt(input.advancePaisa ?? 0) > unitPrice) {
      throw new BadRequestException("The fixed advance cannot be more than the product price.");
    }

    // Customers agreed to the terms shown when they reserved. Changing the
    // advance after that needs their consent, so it is refused outright.
    if (existing && existing._count.reservations > 0) {
      const sameAmount =
        existing.advanceType === advanceType &&
        existing.advancePercent === (advanceType === "PERCENT" ? input.advancePercent ?? null : null) &&
        (existing.advancePaisa ?? null) === (advanceType === "FIXED" && input.advancePaisa ? BigInt(input.advancePaisa) : null);
      if (!sameAmount) {
        throw new ConflictException("Customers already reserved under the current advance. It cannot change without their consent.");
      }
    }

    const allocationPolicy = (input.allocationPolicy ?? "").trim() || "First come, first served. When stock is short, the earliest reservation is served first.";
    const cancellationPolicy = (input.cancellationPolicy ?? "").trim() || "A reservation can be cancelled before the stock arrives. ANAN Admin handles any advance refund.";

    const data = {
      startAt,
      endAt,
      expectedStockArrival: input.expectedStockArrival ? parsePlatformDateTime(input.expectedStockArrival) : null,
      expectedDeliveryFrom,
      expectedDeliveryTo,
      minQuantity: input.minQuantity ?? null,
      maxQuantity: input.maxQuantity ?? null,
      targetQuantity: input.targetQuantity ?? null,
      advanceType,
      advancePercent: advanceType === "PERCENT" ? input.advancePercent ?? null : null,
      advancePaisa: advanceType === "FIXED" && input.advancePaisa ? BigInt(input.advancePaisa) : null,
      balanceDueTiming: input.balanceDueTiming ?? "ON_STOCK_ARRIVAL",
      description: input.description?.trim() || null,
      terms: input.terms?.trim() || null,
      allocationPolicy,
      cancellationPolicy,
    };

    const campaign = await this.prisma.$transaction(async (tx) => {
      const freshSeller = await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
      const saved = existing
        ? await tx.preOrderCampaign.update({
            where: { id: existing.id },
            data: { ...data, ...(existing.status === "PENDING_APPROVAL" && freshSeller.verified ? { status: "ACTIVE" as const, approvedAt: new Date() } : {}) },
          })
        : await tx.preOrderCampaign.create({
            data: {
              ...data,
              productId: product.id,
              sellerId,
              priceSnapshotPaisa: unitPrice,
              // Business rule: a verified seller can open the campaign at once.
              // A new or unverified seller waits for Admin approval.
              status: freshSeller.verified ? "ACTIVE" : "PENDING_APPROVAL",
              ...(freshSeller.verified ? { approvedAt: new Date(), approvedByUserId: userId } : {}),
            },
          });
      await tx.preOrderEvent.create({
        data: {
          campaignId: saved.id,
          actorRole: "SELLER",
          action: existing ? "SETTINGS_UPDATED" : "ENABLED",
          summary: existing
            ? `Pre-order settings updated. Advance ${advanceType}.`
            : `Pre-order enabled with advance ${advanceType}${advanceType === "PERCENT" ? ` ${input.advancePercent}%` : ""}.`,
        },
      });
      return saved;
    });

    return {
      campaign: this.serializeCampaign(campaign),
      message: campaign.status === "PENDING_APPROVAL"
        ? "Pre-order saved. ANAN Admin must approve it before customers can reserve."
        : "Pre-order is live on this listing.",
    };
  }

  private async sellerCampaign(authorization: string | undefined, campaignId: string) {
    const { sellerId, userId, sessionId } = await this.sellerContext(authorization);
    const campaign = await this.prisma.preOrderCampaign.findFirst({
      where: { id: campaignId, sellerId },
      select: { id: true, status: true, stockArrivedQty: true, priceSnapshotPaisa: true, product: { select: { id: true, nameEn: true, pricePaisa: true } } },
    });
    if (!campaign) throw new NotFoundException("Campaign not found in your store.");
    return { campaign, sellerId, userId, sessionId };
  }

  async closeCampaign(authorization: string | undefined, campaignId: string) {
    const { campaign, sessionId } = await this.sellerCampaign(authorization, campaignId);
    if (!["ACTIVE", "PENDING_APPROVAL"].includes(campaign.status)) {
      throw new ConflictException("Only a running campaign can be closed.");
    }
    const saved = await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
      const updated = await tx.preOrderCampaign.update({ where: { id: campaign.id }, data: { status: "CLOSED", closedAt: new Date() } });
      await tx.preOrderEvent.create({ data: { campaignId: campaign.id, actorRole: "SELLER", action: "CLOSED", summary: "New pre-orders stopped. Existing reservations stay." } });
      return updated;
    });
    return { campaign: this.serializeCampaign(saved), message: "Pre-order closed. No new reservations can be made." };
  }

  async confirmStockArrival(authorization: string | undefined, campaignId: string, quantity: number) {
    const { campaign, sessionId } = await this.sellerCampaign(authorization, campaignId);
    if (!["ACTIVE", "CLOSED"].includes(campaign.status)) {
      throw new ConflictException("Stock can only be confirmed for a running or closed campaign.");
    }
    const saved = await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
      const updated = await tx.preOrderCampaign.update({
        where: { id: campaign.id },
        data: { status: "STOCK_ARRIVED", stockArrivedQty: quantity, stockArrivedAt: new Date(), closedAt: campaign.status === "ACTIVE" ? new Date() : undefined },
      });
      await tx.preOrderEvent.create({ data: { campaignId: campaign.id, actorRole: "SELLER", action: "STOCK_ARRIVED", summary: `${quantity} unit${quantity === 1 ? "" : "s"} received. Allocation can start.` } });
      return updated;
    });
    return { campaign: this.serializeCampaign(saved), message: `${quantity} units recorded. Allocate them to reservations next.` };
  }

  /**
   * Allocates the arrived stock to reservations in the order they were made.
   * The campaign's own published policy says this out loud; the advance size
   * never silently decides who gets a parcel.
   */
  async allocate(authorization: string | undefined, campaignId: string) {
    const { campaign, sessionId } = await this.sellerCampaign(authorization, campaignId);
    if (campaign.status !== "STOCK_ARRIVED") {
      throw new ConflictException("Confirm the arrived stock before allocating it.");
    }
    const stock = campaign.stockArrivedQty ?? 0;
    const reservations = await this.prisma.preOrderReservation.findMany({
      where: { campaignId: campaign.id, status: "RESERVED" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, quantity: true, reservationCode: true, campaignId: true, paidPaisa: true },
    });
    let remaining = stock;
    let allocated = 0;
    let short = 0;
    for (const reservation of reservations) {
      if (reservation.quantity <= remaining) {
        remaining -= reservation.quantity;
        allocated += 1;
      } else {
        short += 1;
      }
    }
    const result = await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
      let left = stock;
      const updated: { allocated: string[]; cancelled: string[] } = { allocated: [], cancelled: [] };
      for (const reservation of reservations) {
        if (reservation.quantity <= left) {
          left -= reservation.quantity;
          await tx.preOrderReservation.update({ where: { id: reservation.id }, data: { status: "ALLOCATED", allocatedAt: new Date() } });
          await tx.preOrderEvent.create({
            data: { campaignId: campaign.id, reservationId: reservation.id, actorRole: "SELLER", action: "ALLOCATED", summary: `${reservation.quantity} unit${reservation.quantity === 1 ? "" : "s"} reserved for ${reservation.reservationCode}.` },
          });
          updated.allocated.push(reservation.id);
        } else {
          await tx.preOrderReservation.update({
            where: { id: reservation.id },
            data: { status: "CANCELLED", cancelledReason: "Not enough stock arrived. Any advance is refunded through ANAN Admin." },
          });
          await this.openRefund(tx, reservation, "Not enough stock arrived to serve this reservation.");
          await tx.preOrderEvent.create({
            data: { campaignId: campaign.id, reservationId: reservation.id, actorRole: "SYSTEM", action: "CANCELLED_STOCK_SHORTAGE", summary: `${reservation.reservationCode} could not be served with the arrived stock.` },
          });
          updated.cancelled.push(reservation.id);
        }
      }
      await tx.preOrderCampaign.update({ where: { id: campaign.id }, data: { status: "ALLOCATING" } });
      await tx.preOrderEvent.create({ data: { campaignId: campaign.id, actorRole: "SELLER", action: "ALLOCATED", summary: `${allocated} reservation(s) allocated, ${short} short of stock.` } });
      return updated;
    });
    return {
      allocated: result.allocated.length,
      cancelled: result.cancelled.length,
      remainingUnits: remaining,
      message: `${result.allocated.length} allocated${result.cancelled.length ? `, ${result.cancelled.length} cancelled for shortage` : ""}.`,
    };
  }

  async startFulfillment(authorization: string | undefined, campaignId: string) {
    const { campaign, sessionId } = await this.sellerCampaign(authorization, campaignId);
    if (campaign.status !== "ALLOCATING") throw new ConflictException("Allocate the arrived stock first.");
    const saved = await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
      const updated = await tx.preOrderCampaign.update({ where: { id: campaign.id }, data: { status: "FULFILLING" } });
      await tx.preOrderEvent.create({ data: { campaignId: campaign.id, actorRole: "SELLER", action: "FULFILLMENT_STARTED", summary: "Allocated pre-orders moved to fulfillment." } });
      return updated;
    });
    return { campaign: this.serializeCampaign(saved), message: "Fulfillment started for allocated reservations." };
  }

  async recordAdvance(authorization: string | undefined, reservationId: string, input: RecordAdvanceDto) {
    const { sellerId, userId, sessionId } = await this.sellerContext(authorization);
    const reservation = await this.prisma.preOrderReservation.findFirst({
      where: { id: reservationId, campaign: { sellerId } },
      select: { id: true, campaignId: true, unitPricePaisa: true, quantity: true, advanceDuePaisa: true, paidPaisa: true, status: true },
    });
    if (!reservation) throw new NotFoundException("Reservation not found in your store.");
    if (["CANCELLED", "EXPIRED"].includes(reservation.status)) throw new ConflictException("This reservation is cancelled.");
    const amount = BigInt(input.amountPaisa);
    const total = reservation.unitPricePaisa * BigInt(reservation.quantity);
    if (reservation.paidPaisa + amount > total) {
      throw new BadRequestException("That is more than the remaining value of this reservation.");
    }
    const paid = reservation.paidPaisa + amount;
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
      await tx.preOrderPayment.create({
        data: {
          reservationId: reservation.id,
          amountPaisa: amount,
          method: input.method ?? "MANUAL_MFS",
          reference: input.reference?.trim() || null,
          recordedByUserId: userId,
          recordedByRole: "SELLER",
        },
      });
      await tx.preOrderReservation.update({
        where: { id: reservation.id },
        data: { paidPaisa: paid, paymentStatus: reservationPaymentStatus(reservation.advanceDuePaisa, paid) },
      });
      // The delivery order now owes only what is left, and cash is collected
      // for that part at the door.
      const order = await tx.preOrderReservation.findUnique({ where: { id: reservation.id }, select: { orderId: true } });
      if (order?.orderId) {
        const outstanding = total > paid ? total - paid : 0n;
        await tx.order.update({
          where: { id: order.orderId },
          data: { paymentStatus: outstanding === 0n ? "PAID" : "PARTIALLY_PAID", codDuePaisa: outstanding },
        });
      }
      await tx.preOrderEvent.create({
        data: { campaignId: reservation.campaignId, reservationId: reservation.id, actorRole: "SELLER", action: "ADVANCE_RECEIVED", summary: `Advance payment recorded.` },
      });
    });
    return { paidPaisa: paid.toString(), message: "Advance payment recorded." };
  }

  async cancelReservation(authorization: string | undefined, reservationId: string, reason?: string, role: "SELLER" | "ADMIN" = "SELLER") {
    const sellerCtx = role === "SELLER" ? await this.sellerContext(authorization) : null;
    const adminCtx = role === "ADMIN" ? await this.adminContext(authorization) : null;
    const actorId = sellerCtx ? sellerCtx.sellerId : adminCtx!.adminId;
    const sessionId = sellerCtx ? sellerCtx.sessionId : adminCtx!.sessionId;
    const reservation = await this.prisma.preOrderReservation.findFirst({
      where: {
        id: reservationId,
        ...(role === "SELLER" ? { campaign: { sellerId: actorId } } : {}),
      },
      select: { id: true, campaignId: true, status: true, paidPaisa: true, reservationCode: true, customerId: true },
    });
    if (!reservation) throw new NotFoundException("Reservation not found.");
    if (["CANCELLED", "EXPIRED", "FULFILLED"].includes(reservation.status)) throw new ConflictException("This reservation can no longer be cancelled.");
    await this.prisma.$transaction(async (tx) => {
      if (role === "SELLER") await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false }); else await lockAdminSessionForWrite(tx, sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      await tx.preOrderReservation.update({
        where: { id: reservation.id },
        data: { status: "CANCELLED", cancelledReason: reason?.trim() || "Cancelled. Any advance refund is handled by ANAN Admin." },
      });
      const refund = await this.openRefund(tx, reservation, reason?.trim() || "Reservation cancelled after an advance was received.");
      await tx.preOrderEvent.create({
        data: { campaignId: reservation.campaignId, reservationId: reservation.id, actorRole: role, action: "CANCELLED", summary: reason?.trim() || "Reservation cancelled." },
      });
      // A cancelled pre-order must not ship, so its delivery order is closed.
      const reservationOrder = await tx.preOrderReservation.findUnique({ where: { id: reservation.id }, select: { orderId: true } });
      if (reservationOrder?.orderId) {
        await tx.order.updateMany({
          where: { id: reservationOrder.orderId, status: { in: ["PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE"] } },
          data: { status: "CANCELLED" },
        });
        await tx.sellerOrder.updateMany({
          where: { orderId: reservationOrder.orderId, status: { in: ["AWAITING_ADMIN_CONFIRMATION", "PENDING_ACCEPTANCE"] } },
          data: { status: "CANCELLED", rejectionReason: "Pre-order cancelled" },
        });
      }
      return refund;
    }).then(async (refund) => {
      // Online advances go back through the provider right away. If the money
      // came by hand, the refund row simply waits for Admin.
      if (refund) await this.payments.refundPreOrderAdvance(refund.id).catch(() => undefined);
      return refund;
    });
    return { cancelled: true, message: "Reservation cancelled. An online advance is refunded automatically; a hand-paid advance waits for Admin." };
  }

  /* ------------------------------------------------------------------ */
  /* Customer                                                            */
  /* ------------------------------------------------------------------ */

  /**
   * A reservation is a real order: it keeps the shipping address and turns the
   * unpaid part into cash on delivery. The order is created now, and the seller
   * ships it once the stock arrives and the campaign is allocated.
   */
  async createReservation(
    authorization: string | undefined,
    productId: string,
    quantity: number,
    note?: string,
    addressId?: string,
  ) {
    const { customerId, sessionId } = await this.customerContext(authorization);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: "APPROVED", visibility: "PUBLIC", seller: { status: "APPROVED" } },
      select: { id: true, pricePaisa: true, nameEn: true, nameBn: true, sellerId: true },
    });
    if (!product) throw new NotFoundException("This product is not available.");
    const address = addressId
      ? await this.prisma.customerAddress.findFirst({ where: { id: addressId, userId: customerId } })
      : await this.prisma.customerAddress.findFirst({ where: { userId: customerId }, orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] });
    if (!address) throw new BadRequestException("Add a delivery address before you pre-order.");
    const campaign = await this.prisma.preOrderCampaign.findUnique({
      where: { productId },
      select: {
        id: true, status: true, startAt: true, endAt: true, minQuantity: true, maxQuantity: true, targetQuantity: true,
        advanceType: true, advancePercent: true, advancePaisa: true, terms: true, cancellationPolicy: true,
        expectedDeliveryFrom: true, expectedDeliveryTo: true, priceSnapshotPaisa: true,
        reservations: { where: { status: { notIn: ["CANCELLED", "EXPIRED"] } }, select: { quantity: true } },
      },
    });
    if (!campaign) throw new ConflictException("This product is not open for pre-order.");
    if (!acceptsReservations(campaign.status, campaign.startAt, campaign.endAt)) {
      throw new ConflictException("Pre-order is closed for this product right now.");
    }
    const minimum = campaign.minQuantity ?? 1;
    if (quantity < minimum) throw new BadRequestException(`The minimum pre-order quantity is ${minimum}.`);
    if (campaign.maxQuantity && quantity > campaign.maxQuantity) {
      throw new BadRequestException(`The maximum pre-order quantity is ${campaign.maxQuantity}.`);
    }
    const alreadyReserved = campaign.reservations.reduce((total, row) => total + row.quantity, 0);
    if (campaign.targetQuantity && alreadyReserved + quantity > campaign.targetQuantity) {
      throw new ConflictException("This campaign has reached its quantity limit.");
    }
    const existing = await this.prisma.preOrderReservation.findUnique({
      where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
      select: { id: true },
    });
    if (existing) throw new ConflictException("You already have a pre-order for this product. Check Your pre-orders.");
    // The price the customer is quoted is the price the campaign snapshot holds,
    // so a later seller price change cannot silently move the deal.
    const unitPricePaisa = campaign.priceSnapshotPaisa;
    const advanceDue = advanceDuePaisa(campaign, unitPricePaisa, quantity);
    const reservation = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      const lineTotal = unitPricePaisa * BigInt(quantity);
      const addressSnapshot = buildAddressSnapshot(address);
      const code = this.reservationCode();
      const order = await tx.order.create({
        data: {
          userId: customerId,
          idempotencyKey: `preorder-${code}`,
          status: "PENDING_SELLER_ACCEPTANCE",
          paymentMethod: "CASH_ON_DELIVERY",
          paymentStatus: "UNPAID",
          subtotalPaisa: lineTotal,
          deliveryFeePaisa: 0n,
          totalPaisa: lineTotal,
          codDuePaisa: lineTotal,
          addressSnapshot,
          addressSnapshotVersion: ADDRESS_SNAPSHOT_VERSION,
        },
      });
      const sellerOrder = await tx.sellerOrder.create({
        data: {
          orderId: order.id,
          sellerId: product.sellerId,
          status: "PENDING_ACCEPTANCE",
          subtotalPaisa: lineTotal,
          deliveryFeePaisa: 0n,
          acceptanceDeadlineAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      await tx.orderItem.create({
        data: {
          orderId: order.id,
          sellerOrderId: sellerOrder.id,
          productId: product.id,
          productNameEn: product.nameEn,
          productNameBn: product.nameBn,
          quantity,
          unitPricePaisa,
          lineTotalPaisa: lineTotal,
        },
      });
      const created = await tx.preOrderReservation.create({
        data: {
          campaignId: campaign.id,
          customerId,
          reservationCode: code,
          orderId: order.id,
          addressSnapshot,
          quantity,
          unitPricePaisa,
          advanceDuePaisa: advanceDue,
          paidPaisa: 0n,
          status: "RESERVED",
          paymentStatus: reservationPaymentStatus(advanceDue, 0n),
          termsSnapshot: campaign.terms?.trim() || campaign.cancellationPolicy || "Pre-order terms are published on the product page.",
          expectedDeliveryFrom: campaign.expectedDeliveryFrom,
          expectedDeliveryTo: campaign.expectedDeliveryTo,
          note: note?.trim() || null,
        },
      });
      await tx.preOrderEvent.create({
        data: {
          campaignId: campaign.id, reservationId: created.id, actorRole: "CUSTOMER", action: "RESERVED",
          summary: `${quantity} unit${quantity === 1 ? "" : "s"} reserved for ${product.nameEn}. Advance due ${advanceDue.toString()} paisa.${advanceDue === 0n ? " Seller calls before the cash-on-delivery parcel ships." : " The balance is paid at delivery."}`,
        },
      });
      return created;
    });
    return {
      reservation: this.serializeReservation(reservation),
      message: advanceDue > 0n
        ? "Pre-order saved. Pay the advance to your seller to confirm it."
        : "Pre-order saved. No advance is needed for this campaign.",
    };
  }

  async customerReservations(authorization: string | undefined) {
    const { customerId } = await this.customerContext(authorization);
    const rows = await this.prisma.preOrderReservation.findMany({
      where: { customerId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true, reservationCode: true, quantity: true, unitPricePaisa: true, advanceDuePaisa: true, paidPaisa: true,
        status: true, paymentStatus: true, termsSnapshot: true, expectedDeliveryFrom: true, expectedDeliveryTo: true,
        cancelledReason: true, createdAt: true, refund: { select: { id: true, amountPaisa: true, status: true, reference: true, processedAt: true } },
        order: { select: { id: true, status: true, paymentStatus: true, totalPaisa: true, codDuePaisa: true } },
        payments: { orderBy: { createdAt: "desc" }, select: { id: true, amountPaisa: true, method: true, createdAt: true } },
        campaign: {
          select: {
            status: true, startAt: true, endAt: true, balanceDueTiming: true,
            product: { select: { id: true, nameEn: true, nameBn: true, slug: true, images: { where: { status: "APPROVED" }, orderBy: { sortOrder: "asc" }, take: 1, select: { storageKey: true } } } },
            seller: { select: { storeName: true, storeSlug: true } },
          },
        },
      },
    });
    return {
      reservations: rows.map((row) => ({
        ...this.serializeReservation(row),
        payments: row.payments.map((payment) => ({ ...payment, amountPaisa: payment.amountPaisa.toString() })),
        refund: row.refund ? { ...row.refund, amountPaisa: row.refund.amountPaisa.toString() } : null,
        order: row.order
          ? { ...row.order, totalPaisa: row.order.totalPaisa.toString(), codDuePaisa: row.order.codDuePaisa?.toString() ?? null }
          : null,
        campaign: row.campaign,
      })),
    };
  }

  async cancelMyReservation(authorization: string | undefined, reservationId: string, reason?: string) {
    const { customerId, sessionId } = await this.customerContext(authorization);
    const reservation = await this.prisma.preOrderReservation.findFirst({
      where: { id: reservationId, customerId },
      select: { id: true, campaignId: true, status: true, paidPaisa: true },
    });
    if (!reservation) throw new NotFoundException("Reservation not found.");
    if (reservation.status !== "RESERVED") throw new ConflictException("This reservation can no longer be cancelled here.");
    const hasAdvance = reservation.paidPaisa > 0n;
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      await tx.preOrderReservation.update({
        where: { id: reservation.id },
        data: { status: "CANCELLED", cancelledReason: reason?.trim() || "Cancelled by you. Any advance refund is handled by ANAN Admin." },
      });
      const opened = await this.openRefund(tx, { ...reservation, customerId }, "Customer cancelled the reservation.");
      await tx.preOrderEvent.create({
        data: { campaignId: reservation.campaignId, reservationId: reservation.id, actorRole: "CUSTOMER", action: "CANCELLED", summary: "Customer cancelled the reservation." },
      });
      const reservationOrder = await tx.preOrderReservation.findUnique({ where: { id: reservation.id }, select: { orderId: true } });
      if (reservationOrder?.orderId) {
        await tx.order.updateMany({
          where: { id: reservationOrder.orderId, status: { in: ["PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE"] } },
          data: { status: "CANCELLED" },
        });
        await tx.sellerOrder.updateMany({
          where: { orderId: reservationOrder.orderId, status: { in: ["AWAITING_ADMIN_CONFIRMATION", "PENDING_ACCEPTANCE"] } },
          data: { status: "CANCELLED", rejectionReason: "Pre-order cancelled" },
        });
      }
      return opened;
    }).then(async (opened) => {
      if (opened) await this.payments.refundPreOrderAdvance(opened.id).catch(() => undefined);
      return opened;
    });
    return {
      cancelled: true,
      message: hasAdvance ? "Reservation cancelled. Your advance is queued for refund." : "Reservation cancelled.",
    };
  }

  /**
   * Opens the refund row for a cancelled reservation that has real money in
   * it. One row per reservation, so a double cancel cannot pay twice.
   */
  private async openRefund(
    tx: Prisma.TransactionClient,
    reservation: { id: string; campaignId: string; customerId?: string; paidPaisa: bigint },
    reason: string,
  ) {
    if (reservation.paidPaisa <= 0n) return null;
    const customerId =
      reservation.customerId ??
      (await tx.preOrderReservation.findUnique({ where: { id: reservation.id }, select: { customerId: true } }))?.customerId;
    if (!customerId) return null;
    return tx.preOrderRefund.upsert({
      where: { reservationId: reservation.id },
      create: {
        campaignId: reservation.campaignId,
        reservationId: reservation.id,
        customerId,
        amountPaisa: reservation.paidPaisa,
        reason,
      },
      update: {},
    });
  }

  /** Compact numbers for the seller dashboard card. */
  async sellerSummary(authorization: string | undefined) {
    const { sellerId } = await this.sellerContext(authorization);
    const campaigns = await this.prisma.preOrderCampaign.findMany({
      where: { sellerId, status: { notIn: ["REJECTED"] } },
      select: {
        id: true, status: true, targetQuantity: true, expectedStockArrival: true, createdAt: true,
        product: { select: { id: true, nameEn: true } },
        reservations: {
          select: { status: true, quantity: true, unitPricePaisa: true, advanceDuePaisa: true, paidPaisa: true, paymentStatus: true, createdAt: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const all = campaigns.flatMap((campaign) => campaign.reservations);
    const active = all.filter((row) => row.status !== "CANCELLED" && row.status !== "EXPIRED");
    const stats = this.reservationStats(all);
    const target = campaigns.reduce((total, campaign) => total + (campaign.targetQuantity ?? 0), 0);
    const reservedQuantity = active.reduce((total, row) => total + row.quantity, 0);
    const withAdvance = active.filter((row) => row.advanceDuePaisa > 0n).length;
    const paidOrPartial = active.filter((row) => row.paymentStatus === "PAID" || row.paymentStatus === "PARTIALLY_PAID").length;
    const upcoming = campaigns
      .filter((campaign) => ["ACTIVE", "CLOSED", "PENDING_APPROVAL"].includes(campaign.status) && campaign.expectedStockArrival)
      .sort((a, b) => (a.expectedStockArrival?.getTime() ?? 0) - (b.expectedStockArrival?.getTime() ?? 0))[0];
    return {
      campaigns: campaigns.length,
      activeCampaigns: campaigns.filter((campaign) => campaign.status === "ACTIVE").length,
      pendingApproval: campaigns.filter((campaign) => campaign.status === "PENDING_APPROVAL").length,
      totalReservations: stats.reservations,
      reservedQuantity,
      targetQuantity: target,
      paidCount: stats.paidCount,
      partialCount: stats.partialCount,
      unpaidCount: stats.unpaidCount,
      noPaymentCount: stats.noPaymentCount,
      cancelled: stats.cancelled,
      advanceCollectedPaisa: stats.advanceCollectedPaisa,
      remainingPaisa: stats.remainingPaisa,
      advanceExpectedPaisa: stats.advanceExpectedPaisa,
      // Reservation → advance-secured. Shown as a rate, never as a promise.
      conversionPercent: stats.reservations ? Math.round((paidOrPartial / stats.reservations) * 100) : 0,
      advanceReservationCount: withAdvance,
      nextStockArrival: upcoming?.expectedStockArrival ?? null,
      nextStockProduct: upcoming?.product.nameEn ?? null,
      latest: campaigns.slice(0, 5).map((campaign) => ({
        id: campaign.id,
        status: campaign.status,
        product: campaign.product,
        reservedQuantity: campaign.reservations
          .filter((row) => row.status !== "CANCELLED" && row.status !== "EXPIRED")
          .reduce((total, row) => total + row.quantity, 0),
        targetQuantity: campaign.targetQuantity,
      })),
    };
  }

  async sellerChangeRequests(authorization: string | undefined) {
    const { sellerId } = await this.sellerContext(authorization);
    const rows = await this.prisma.preOrderChangeRequest.findMany({
      where: { campaign: { sellerId } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true, status: true, proposedStartAt: true, proposedEndAt: true, reason: true,
        reviewNote: true, reviewedAt: true, createdAt: true,
        campaign: { select: { id: true, status: true, startAt: true, endAt: true, product: { select: { nameEn: true } } } },
      },
    });
    return { requests: rows };
  }

  /**
   * A running campaign cannot move its dates by itself. The seller asks, and
   * Admin decides; customers who already reserved keep their old terms.
   */
  async requestDateChange(
    authorization: string | undefined,
    campaignId: string,
    input: { proposedStartAt: string; proposedEndAt?: string | null; reason: string },
  ) {
    const { sellerId, userId, sessionId } = await this.sellerContext(authorization);
    const campaign = await this.prisma.preOrderCampaign.findFirst({
      where: { id: campaignId, sellerId },
      select: { id: true, status: true, startAt: true, endAt: true },
    });
    if (!campaign) throw new NotFoundException("Campaign not found in your store.");
    if (!["ACTIVE", "CLOSED", "STOCK_ARRIVED"].includes(campaign.status)) {
      throw new ConflictException("Edit the dates directly — this campaign has not reached customers yet, or it already moved past allocation.");
    }
    if (campaign.status === "ACTIVE") {
      throw new ConflictException("Change the dates directly while the campaign is still running.");
    }
    const proposedStartAt = parsePlatformDateTime(input.proposedStartAt);
    if (!proposedStartAt) throw new BadRequestException("The new start date is not valid.");
    const proposedEndAt = input.proposedEndAt ? parsePlatformDateTime(input.proposedEndAt) : null;
    if (input.proposedEndAt && !proposedEndAt) throw new BadRequestException("The new end date is not valid.");
    if (proposedEndAt && proposedEndAt.getTime() <= proposedStartAt.getTime()) {
      throw new BadRequestException("The new end date must be after the new start date.");
    }
    if (!input.reason?.trim()) throw new BadRequestException("Say why the dates must change.");
    const pending = await this.prisma.preOrderChangeRequest.findFirst({ where: { campaignId, status: "PENDING" }, select: { id: true } });
    if (pending) throw new ConflictException("A date change request is already waiting for Admin review.");
    const created = await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
      const request = await tx.preOrderChangeRequest.create({
        data: { campaignId, requestedByUserId: userId, proposedStartAt, proposedEndAt, reason: input.reason.trim().slice(0, 500) },
      });
      await tx.preOrderEvent.create({
        data: { campaignId, actorRole: "SELLER", action: "DATE_CHANGE_REQUESTED", summary: `Date change requested: ${input.reason.trim().slice(0, 300)}` },
      });
      return request;
    });
    return { request: created, message: "Date change sent to ANAN Admin for review." };
  }

  async fulfillReservation(authorization: string | undefined, reservationId: string) {
    const { sellerId, sessionId } = await this.sellerContext(authorization);
    const reservation = await this.prisma.preOrderReservation.findFirst({
      where: { id: reservationId, campaign: { sellerId } },
      select: { id: true, campaignId: true, status: true, reservationCode: true },
    });
    if (!reservation) throw new NotFoundException("Reservation not found in your store.");
    if (reservation.status !== "ALLOCATED") throw new ConflictException("Only an allocated reservation can be marked as fulfilled.");
    await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
      await tx.preOrderReservation.update({ where: { id: reservation.id }, data: { status: "FULFILLED", fulfilledAt: new Date() } });
      await tx.preOrderEvent.create({
        data: { campaignId: reservation.campaignId, reservationId: reservation.id, actorRole: "SELLER", action: "FULFILLED", summary: `${reservation.reservationCode} fulfilled.` },
      });
    });
    return { fulfilled: true, message: "Reservation marked as fulfilled." };
  }

  /** Ends the campaign and hands the remaining stock back to regular sale. */
  async completeCampaign(authorization: string | undefined, campaignId: string) {
    const { campaign, sessionId } = await this.sellerCampaign(authorization, campaignId);
    if (campaign.status !== "FULFILLING") throw new ConflictException("Start fulfillment before completing the campaign.");
    const open = await this.prisma.preOrderReservation.count({
      where: { campaignId: campaign.id, status: { in: ["RESERVED", "ALLOCATED"] } },
    });
    if (open > 0) throw new ConflictException(`${open} reservation(s) are still waiting. Fulfil or cancel them first.`);
    const saved = await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId, { requireApproved: false });
      const updated = await tx.preOrderCampaign.update({ where: { id: campaign.id }, data: { status: "COMPLETED", completedAt: new Date() } });
      await tx.preOrderEvent.create({
        data: { campaignId: campaign.id, actorRole: "SELLER", action: "COMPLETED", summary: "Pre-order finished. The listing is back on regular sale." },
      });
      return updated;
    });
    return { campaign: this.serializeCampaign(saved), message: "Campaign completed. Regular sale is open again." };
  }

  /** Send one advance back through the provider. Admin only. */
  async refundThroughGateway(authorization: string | undefined, refundId: string) {
    const admin = await this.adminContext(authorization);
    const result = await this.payments.refundPreOrderAdvance(refundId, admin.adminId, { sessionId: admin.sessionId, permissions: [ADMIN_PERMISSIONS.CATALOG_MANAGE] });
    if (!result.gateway) throw new ConflictException(result.message);
    const refund = await this.prisma.preOrderRefund.findUnique({ where: { id: refundId } });
    return {
      refund: refund ? { ...refund, amountPaisa: refund.amountPaisa.toString() } : null,
      message: result.message,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Admin                                                               */
  /* ------------------------------------------------------------------ */

  async adminChangeRequests(authorization: string | undefined) {
    await this.adminContext(authorization);
    const rows = await this.prisma.preOrderChangeRequest.findMany({
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 100,
      select: {
        id: true, status: true, proposedStartAt: true, proposedEndAt: true, reason: true,
        reviewNote: true, reviewedAt: true, createdAt: true,
        campaign: {
          select: {
            id: true, status: true, startAt: true, endAt: true,
            product: { select: { id: true, nameEn: true, slug: true } },
            seller: { select: { storeName: true } },
          },
        },
      },
    });
    return { requests: rows, pending: rows.filter((row) => row.status === "PENDING").length };
  }

  async reviewChangeRequest(
    authorization: string | undefined,
    requestId: string,
    input: { action: "APPROVE" | "REJECT"; note?: string },
  ) {
    const { adminId, sessionId } = await this.adminContext(authorization);
    const request = await this.prisma.preOrderChangeRequest.findUnique({
      where: { id: requestId },
      select: { id: true, campaignId: true, status: true, proposedStartAt: true, proposedEndAt: true, reason: true },
    });
    if (!request) throw new NotFoundException("Change request not found.");
    if (request.status !== "PENDING") throw new ConflictException("This request was already reviewed.");
    const saved = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const reviewed = await tx.preOrderChangeRequest.update({
        where: { id: request.id },
        data: { status: input.action === "APPROVE" ? "APPROVED" : "REJECTED", reviewedByUserId: adminId, reviewedAt: new Date(), reviewNote: input.note?.trim() || null },
      });
      if (input.action === "APPROVE") {
        await tx.preOrderCampaign.update({
          where: { id: request.campaignId },
          data: { startAt: request.proposedStartAt, endAt: request.proposedEndAt },
        });
      }
      await tx.preOrderEvent.create({
        data: {
          campaignId: request.campaignId, actorRole: "ADMIN", action: `DATE_CHANGE_${input.action === "APPROVE" ? "APPROVED" : "REJECTED"}`,
          summary: input.action === "APPROVE" ? "Admin approved the new campaign dates." : `Admin rejected the date change${input.note?.trim() ? `: ${input.note.trim().slice(0, 200)}` : "."}`,
        },
      });
      return reviewed;
    });
    return { request: saved, message: input.action === "APPROVE" ? "New dates applied." : "Date change rejected." };
  }

  async adminRefunds(authorization: string | undefined) {
    await this.adminContext(authorization);
    const rows = await this.prisma.preOrderRefund.findMany({
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 200,
      select: {
        id: true, amountPaisa: true, status: true, reason: true, reference: true, processedAt: true, createdAt: true,
        customer: { select: { id: true, name: true, phone: true } },
        reservation: {
          select: {
            id: true, reservationCode: true, quantity: true, paidPaisa: true,
            payments: { select: { method: true, gatewayBankTranId: true } },
          },
        },
        campaign: { select: { id: true, product: { select: { nameEn: true, slug: true } }, seller: { select: { storeName: true } } } },
      },
    });
    return {
      refunds: rows.map(({ reservation, ...row }) => ({
        ...row,
        amountPaisa: row.amountPaisa.toString(),
        gatewayEligible: reservation.payments.some((payment) => payment.method === "GATEWAY" && Boolean(payment.gatewayBankTranId)),
        reservation: { id: reservation.id, reservationCode: reservation.reservationCode, quantity: reservation.quantity, paidPaisa: reservation.paidPaisa.toString() },
      })),
      totals: {
        requested: rows.filter((row) => row.status === "REQUESTED").length,
        requestedPaisa: rows.filter((row) => row.status === "REQUESTED" || row.status === "APPROVED").reduce((sum, row) => sum + row.amountPaisa, 0n).toString(),
        paidPaisa: rows.filter((row) => row.status === "PAID").reduce((sum, row) => sum + row.amountPaisa, 0n).toString(),
      },
    };
  }

  async reviewRefund(
    authorization: string | undefined,
    refundId: string,
    input: { action: "APPROVE" | "PAID" | "REJECT"; reference?: string; note?: string },
  ) {
    const { adminId, sessionId } = await this.adminContext(authorization);
    const refund = await this.prisma.preOrderRefund.findUnique({
      where: { id: refundId },
      select: { id: true, campaignId: true, reservationId: true, status: true, amountPaisa: true },
    });
    if (!refund) throw new NotFoundException("Refund not found.");
    if (refund.status === "PAID" || refund.status === "REJECTED") throw new ConflictException("This refund is already closed.");
    const nextStatus = input.action === "APPROVE" ? "APPROVED" : input.action === "PAID" ? "PAID" : "REJECTED";
    const saved = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const updated = await tx.preOrderRefund.update({
        where: { id: refund.id },
        data: {
          status: nextStatus,
          reference: input.reference?.trim() || undefined,
          processedByUserId: adminId,
          ...(nextStatus === "PAID" || nextStatus === "REJECTED" ? { processedAt: new Date() } : {}),
        },
      });
      await tx.preOrderEvent.create({
        data: {
          campaignId: refund.campaignId, reservationId: refund.reservationId, actorRole: "ADMIN", action: `REFUND_${nextStatus}`,
          summary: input.note?.trim() || `Advance refund ${nextStatus.toLowerCase()} for ${refund.amountPaisa.toString()} paisa.`,
        },
      });
      return updated;
    });
    return { refund: { ...saved, amountPaisa: saved.amountPaisa.toString() }, message: `Refund ${nextStatus.toLowerCase()}.` };
  }

  async adminCampaigns(authorization: string | undefined) {
    await this.adminContext(authorization);
    const campaigns = await this.prisma.preOrderCampaign.findMany({
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 300,
      select: {
        id: true, status: true, startAt: true, endAt: true, expectedStockArrival: true,
        advanceType: true, advancePercent: true, advancePaisa: true, targetQuantity: true,
        allocationPolicy: true, cancellationPolicy: true, priceSnapshotPaisa: true, stockArrivedQty: true, createdAt: true,
        product: { select: { id: true, nameEn: true, slug: true, status: true, stockOnHand: true } },
        seller: { select: { storeName: true, verifiedAt: true } },
        reservations: { select: { status: true, quantity: true, advanceDuePaisa: true, paidPaisa: true, paymentStatus: true } },
      },
    });
    return {
      campaigns: campaigns.map(({ reservations, ...campaign }) => ({
        ...this.serializeCampaign(campaign),
        seller: { storeName: campaign.seller.storeName, verified: Boolean(campaign.seller.verifiedAt) },
        stats: this.reservationStats(reservations),
      })),
      totals: (() => {
        const active = campaigns.filter((row) => row.status === "ACTIVE").length;
        const pending = campaigns.filter((row) => row.status === "PENDING_APPROVAL").length;
        const collected = campaigns.reduce(
          (total, row) => total + row.reservations.reduce((sum, item) => sum + item.paidPaisa, 0n),
          0n,
        );
        const reserved = campaigns.reduce((total, row) => total + row.reservations.reduce((sum, item) => sum + item.quantity, 0), 0);
        return { active, pending, collectedPaisa: collected.toString(), reservedQuantity: reserved };
      })(),
      refundsPending: await this.prisma.preOrderRefund.count({ where: { status: { in: ["REQUESTED", "APPROVED"] } } }),
      changeRequestsPending: await this.prisma.preOrderChangeRequest.count({ where: { status: "PENDING" } }),
    };
  }

  async adminReview(authorization: string | undefined, campaignId: string, action: "APPROVE" | "SUSPEND" | "REJECT") {
    const { adminId, sessionId } = await this.adminContext(authorization);
    const campaign = await this.prisma.preOrderCampaign.findUnique({
      where: { id: campaignId },
      select: { id: true, status: true },
    });
    if (!campaign) throw new NotFoundException("Campaign not found.");
    const nextStatus = action === "APPROVE" ? "ACTIVE" : action === "SUSPEND" ? "SUSPENDED" : "REJECTED";
    if (action === "APPROVE" && campaign.status !== "PENDING_APPROVAL") {
      throw new ConflictException("Only a campaign waiting for approval can be approved.");
    }
    if (action !== "APPROVE" && campaign.status === "COMPLETED") {
      throw new ConflictException("A completed campaign cannot change.");
    }
    const saved = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const updated = await tx.preOrderCampaign.update({
        where: { id: campaign.id },
        data: { status: nextStatus, ...(action === "APPROVE" ? { approvedAt: new Date(), approvedByUserId: adminId } : {}) },
      });
      await tx.preOrderEvent.create({
        data: {
          campaignId: campaign.id,
          actorRole: "ADMIN",
          action: `ADMIN_${action}`,
          summary:
            action === "APPROVE"
              ? "ANAN Admin approved the campaign."
              : action === "SUSPEND"
                ? "ANAN Admin suspended the campaign. Existing reservations are kept and reviewed."
                : "ANAN Admin rejected the campaign.",
        },
      });
      return updated;
    });
    return { campaign: this.serializeCampaign(saved), message: `Campaign ${nextStatus.toLowerCase().replaceAll("_", " ")}.` };
  }
}

export type { SellerContext };
export type PreOrderCampaignRow = Prisma.PreOrderCampaignGetPayload<Record<string, never>>;
