import { ConflictException, Injectable, NotFoundException, Optional, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { withSerializableRetry } from "../../database/serializable-retry";
import { restoreOrderItemStock } from "../../database/stock-restore";
import { LoyaltyService } from "../customers/loyalty.service";
import { SellerFinanceService } from "../finance/seller-finance.service";
import { DeliveryService } from "../delivery/delivery.service";
import { aggregateParentOrderStatus } from "../../common/parent-order-status";
import { validateCancellationItems } from "../../common/cancellation-rules";
import { lockSellerSessionForWrite } from "../customers/customer-session";

@Injectable()
export class SellerOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: SellerFinanceService,
    private readonly delivery: DeliveryService,
    @Optional() private readonly loyalty: LoyaltyService = new LoyaltyService(),
  ) {}

  private async sellerContext(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("A valid seller session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash, revokedAt: null, expiresAt: { gt: new Date() },
        user: { role: "SELLER", isActive: true, sellerProfile: { is: { status: "APPROVED" } } },
      },
      select: { id: true, userId: true, user: { select: { sellerProfile: { select: { id: true, storeName: true, storeSlug: true } } } } },
    });
    if (!session?.user.sellerProfile) throw new UnauthorizedException("An approved seller session is required.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { userId: session.userId, sessionId: session.id, seller: session.user.sellerProfile };
  }

  async dashboard(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const [pending, active, completed, recent] = await Promise.all([
      this.prisma.sellerOrder.count({ where: { sellerId: seller.id, status: "PENDING_ACCEPTANCE" } }),
      this.prisma.sellerOrder.count({ where: { sellerId: seller.id, status: { in: ["ACCEPTED", "PROCESSING", "SHIPPED"] } } }),
      this.prisma.sellerOrder.count({ where: { sellerId: seller.id, status: "DELIVERED" } }),
      this.prisma.sellerOrder.findMany({
        where: { sellerId: seller.id },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { order: { select: { id: true, createdAt: true, addressSnapshot: true, user: { select: { name: true, phone: true } } } }, items: true },
      }),
    ]);
    return {
      seller,
      stats: { pending, active, completed },
      orders: recent.map((item) => ({
        id: item.id, status: item.status, subtotalPaisa: item.subtotalPaisa.toString(),
        parcelReadyAt: (item as { parcelReadyAt?: Date | null }).parcelReadyAt?.toISOString() ?? null,
        rejectionReason: (item as { rejectionReason?: string | null }).rejectionReason ?? null,
        acceptanceDeadlineAt: item.acceptanceDeadlineAt?.toISOString() ?? null,
        createdAt: item.createdAt.toISOString(),
        order: item.order,
        items: item.items.map((line) => ({
          id: line.id,
          productNameEn: line.productNameEn,
          productNameBn: line.productNameBn,
          quantity: line.quantity,
          unitPricePaisa: line.unitPricePaisa.toString(),
          lineTotalPaisa: line.lineTotalPaisa.toString(),
          // Colour/size are snapshotted on the order line, so fulfilment keeps
          // identifying the exact SKU even if the variant row is later edited.
          variantId: line.variantId,
          variantColorName: line.variantColorName,
          variantSize: line.variantSize,
          variantSku: line.variantSku,
        })),
      })),
    };
  }

  /**
   * Order queue for the seller. Status filters and a search over the seller
   * order id, the parent order id and the product names keep one page usable
   * for a busy store.
   */
  async listOrders(authorization: string | undefined, query: { status?: string; search?: string; page?: string }) {
    const { seller } = await this.sellerContext(authorization);
    const statuses = ["PENDING_ACCEPTANCE", "ACCEPTED", "PROCESSING", "SHIPPED", "DELIVERED", "REJECTED", "CANCELLED"] as const;
    const status = (query.status ?? "ALL").toUpperCase();
    const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
    const limit = 20;
    const search = query.search?.trim();
    const where = {
      sellerId: seller.id,
      ...(statuses.includes(status as (typeof statuses)[number]) ? { status: status as (typeof statuses)[number] } : {}),
      ...(search
        ? {
            OR: [
              { id: { contains: search } },
              { order: { id: { contains: search } } },
              { items: { some: { productNameEn: { contains: search, mode: "insensitive" as const } } } },
              { items: { some: { variantSku: { contains: search, mode: "insensitive" as const } } } },
            ],
          }
        : {}),
    };
    const [items, total, grouped] = await Promise.all([
      this.prisma.sellerOrder.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          items: { orderBy: { id: "asc" } },
          shipment: { select: { id: true, courierName: true, trackingNumber: true, trackingUrl: true, status: true, providerStatus: true } },
          order: { select: { id: true, createdAt: true, status: true, addressSnapshot: true, user: { select: { name: true, phone: true } } } },
        },
      }),
      this.prisma.sellerOrder.count({ where }),
      this.prisma.sellerOrder.groupBy({ by: ["status"], where: { sellerId: seller.id }, _count: { _all: true } }),
    ]);
    const counts: Record<string, number> = { ALL: 0 };
    for (const row of grouped) {
      counts[row.status] = row._count._all;
      counts.ALL += row._count._all;
    }
    return {
      seller,
      orders: items.map((item) => ({
        id: item.id,
        status: item.status,
        subtotalPaisa: item.subtotalPaisa.toString(),
        createdAt: item.createdAt.toISOString(),
        acceptanceDeadlineAt: item.acceptanceDeadlineAt?.toISOString() ?? null,
        parcelReadyAt: item.parcelReadyAt?.toISOString() ?? null,
        rejectionReason: item.rejectionReason ?? null,
        order: {
          id: item.order.id,
          createdAt: item.order.createdAt.toISOString(),
          status: item.order.status,
          addressSnapshot: item.order.addressSnapshot,
          customerPhone: item.order.user.phone ?? null,
        },
        shipment: item.shipment,
        items: item.items.map((line) => ({
          id: line.id,
          productNameEn: line.productNameEn,
          productNameBn: line.productNameBn,
          quantity: line.quantity,
          unitPricePaisa: line.unitPricePaisa.toString(),
          lineTotalPaisa: line.lineTotalPaisa.toString(),
          variantId: line.variantId,
          variantColorName: line.variantColorName,
          variantSize: line.variantSize,
          variantSku: line.variantSku,
        })),
      })),
      counts,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  /**
   * Seller-initiated cancellation. Allowed until the parcel is shipped, and
   * always restores the reserved stock so a cancelled line can be sold again.
   */
  async cancelOrder(authorization: string | undefined, sellerOrderId: string, reasonInput?: string, itemsInput?: { orderItemId: string; quantity: number }[]) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const reason = (reasonInput ?? "").trim().slice(0, 500);
    if (!reason) throw new ConflictException("Write a reason for cancelling this order.");
    const result = await withSerializableRetry(this.prisma, async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const item = await tx.sellerOrder.findFirst({
        where: { id: sellerOrderId, sellerId: seller.id },
        include: { items: true, order: { select: { id: true, paymentStatus: true } }, shipment: { select: { id: true } } },
      });
      if (!item) throw new NotFoundException("Seller order not found.");
      if (!["PENDING_ACCEPTANCE", "ACCEPTED", "PROCESSING"].includes(item.status)) {
        throw new ConflictException("This order can no longer be cancelled. It is already shipped or closed.");
      }
      if (item.shipment) {
        throw new ConflictException("Cancel the courier booking before you cancel this order.");
      }
      if (item.order.paymentStatus === "PAID") {
        throw new ConflictException("This order is already paid. Use the refund workflow instead of cancelling it.");
      }

      const available = item.items.map((line) => ({ id: line.id, quantity: line.quantity }));
      const alreadyCancelled: Record<string, number> = {};
      for (const line of item.items) alreadyCancelled[line.id] = line.cancelledQuantity ?? 0;
      let validatedItems: { orderItemId: string; quantity: number }[] = [];
      if (available.length > 0 || (itemsInput && itemsInput.length > 0)) {
        const validation = validateCancellationItems(available, itemsInput, alreadyCancelled);
        if (!validation.ok) throw new ConflictException(validation.message);
        validatedItems = validation.items;
      }

      const itemById = new Map(item.items.map((line) => [line.id, line]));
      for (const line of validatedItems) {
        const orderItem = itemById.get(line.orderItemId);
        if (!orderItem) continue;
        await restoreOrderItemStock(tx, { productId: orderItem.productId, variantId: orderItem.variantId, quantity: line.quantity });
        await tx.orderItem?.update?.({
          where: { id: orderItem.id },
          data: { cancelledQuantity: { increment: line.quantity } },
        });
      }

      const fullyCancelled =
        item.items.length === 0 ||
        item.items.every((line) => (line.cancelledQuantity ?? 0) + (validatedItems.find((v) => v.orderItemId === line.id)?.quantity ?? 0) >= line.quantity);

      if (!fullyCancelled) {
        await tx.orderEvent.create({
          data: {
            orderId: item.order.id,
            actorUserId: userId,
            actorRole: "SELLER",
            eventType: "SELLER_ORDER_PARTIAL_CANCELLED",
            note: `Seller cancelled part of the order: ${reason}`,
            metadata: { sellerOrderId: item.id, sellerId: seller.id, reason, cancelledItems: validatedItems },
          },
        });
        return { id: item.id, status: item.status, partial: true, cancelledItems: validatedItems };
      }

      const claimedSellerOrder = await tx.sellerOrder.updateMany({
        where: { id: item.id, status: { in: ["PENDING_ACCEPTANCE", "ACCEPTED", "PROCESSING"] } },
        data: { status: "CANCELLED", rejectionReason: reason },
      });
      if (claimedSellerOrder.count !== 1) throw new ConflictException("Seller order state changed while cancelling.");
      await tx.orderEvent.create({
        data: {
          orderId: item.order.id,
          actorUserId: userId,
          actorRole: "SELLER",
          eventType: "SELLER_ORDER_CANCELLED",
          note: `Seller cancelled the order: ${reason}`,
          metadata: { sellerOrderId: item.id, sellerId: seller.id, reason },
        },
      });
      const siblings = await tx.sellerOrder.findMany({ where: { orderId: item.order.id }, select: { status: true } });
      if (siblings.every((row) => row.status !== "PENDING_ACCEPTANCE")) {
        await tx.order.update({
          where: { id: item.order.id },
          data: { status: aggregateParentOrderStatus(siblings.map((row) => row.status)) as any },
        });
      }
      return { id: item.id, status: "CANCELLED" as const };
    });
    return { sellerOrder: result, message: result && (result as { partial?: boolean }).partial ? "Selected quantities cancelled and stock restored." : "Order cancelled and stock restored." };
  }

  async changeOrderStatus(authorization: string | undefined, sellerOrderId: string, action: "accept" | "reject", rejectReasonInput?: string) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const rejectReason = action === "reject" ? (rejectReasonInput ?? "").trim().slice(0, 500) : "";
    if (action === "reject" && !rejectReason) throw new ConflictException("Write a reason for rejecting this order.");
    const now = new Date();
    const result = await withSerializableRetry(this.prisma, async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const item = await tx.sellerOrder.findFirst({
        where: { id: sellerOrderId, sellerId: seller.id },
        include: { items: true, order: { select: { id: true, paymentStatus: true } } },
      });
      if (!item) throw new NotFoundException("Seller order not found.");
      if (item.status !== "PENDING_ACCEPTANCE") throw new ConflictException("This order is no longer awaiting acceptance.");
      if (action === "reject" && item.order.paymentStatus === "PAID") throw new ConflictException("This order is already paid. Use the refund workflow instead of rejecting it.");

      const expired = action === "accept" && item.acceptanceDeadlineAt !== null && item.acceptanceDeadlineAt <= now;
      const nextStatus = expired ? "CANCELLED" : action === "accept" ? "ACCEPTED" : "REJECTED";
      if (action === "reject" || expired) {
        for (const line of item.items) {
          await restoreOrderItemStock(tx, line);
        }
      }
      const claimedSellerOrder = await tx.sellerOrder.updateMany({
        where: { id: item.id, status: "PENDING_ACCEPTANCE" },
        data: { status: nextStatus, ...(action === "reject" && rejectReason ? { rejectionReason: rejectReason } : {}) },
      });
      if (claimedSellerOrder.count !== 1) throw new ConflictException("Seller order state changed while cancelling.");
      await tx.orderEvent.create({
        data: {
          orderId: item.order.id, actorUserId: userId, actorRole: "SELLER",
          eventType: expired ? "SELLER_ORDER_ACCEPTANCE_TIMEOUT" : action === "accept" ? "SELLER_ORDER_ACCEPTED" : "SELLER_ORDER_REJECTED",
          note: expired ? "The seller acceptance window expired; stock was restored." : action === "accept" ? "Seller accepted the order." : (rejectReason ? `Seller rejected the order: ${rejectReason}` : "Seller rejected the order; stock was restored."),
          metadata: { sellerOrderId: item.id, sellerId: seller.id, ...(rejectReason ? { rejectionReason: rejectReason } : {}) },
        },
      });
      const siblings = await tx.sellerOrder.findMany({ where: { orderId: item.order.id }, select: { status: true } });
      if (siblings.every((row) => row.status !== "PENDING_ACCEPTANCE")) {
        await tx.order.update({ where: { id: item.order.id }, data: { status: aggregateParentOrderStatus(siblings.map((row) => row.status)) as any } });
      }
      return { id: item.id, status: nextStatus, expired };
    });
    // Automatic delivery: accepting confirms the parcel. Queue auto-booking
    // now (booking itself waits for parcel-ready); failures never block
    // acceptance and surface in the seller delivery dashboard.
    let autoBooking: unknown = null;
    if (action === "accept" && !result.expired) {
      autoBooking = await this.delivery.queueAutoBooking(sellerOrderId, "order-accepted").catch((error) => ({
        queued: false, message: error instanceof Error ? error.message : "Automatic booking could not be queued.",
      }));
    }
    return {
      sellerOrder: result,
      autoBooking,
      message: result.expired ? "The 24-hour acceptance window expired. The order was cancelled and stock restored." : action === "accept" ? "Order accepted." : "Order rejected and stock restored.",
    };
  }
  async upsertShipment(authorization: string | undefined, sellerOrderId: string, input: { courierName: string; trackingNumber: string; trackingUrl?: string; estimatedDeliveryAt?: string }) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const order = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, sellerId: seller.id },
      select: { id: true, status: true },
    });
    if (!order) throw new NotFoundException("Seller order not found.");
    if (!["ACCEPTED", "PROCESSING", "SHIPPED"].includes(order.status)) {
      throw new ConflictException("Shipment details can only be added after the seller accepts the order.");
    }
    const courierName = input.courierName.trim();
    const trackingNumber = input.trackingNumber.trim();
    if (!courierName || !trackingNumber) throw new ConflictException("Courier name and tracking number are required.");
    if (input.trackingUrl) {
      if (input.trackingUrl.length > 500) throw new ConflictException("Tracking URL must be 500 characters or fewer.");
      let parsed: URL;
      try {
        parsed = new URL(input.trackingUrl);
      } catch {
        throw new ConflictException("Tracking URL is not a valid URL.");
      }
      if (parsed.protocol !== "https:") throw new ConflictException("Tracking URL must use HTTPS.");
    }
    const estimatedDeliveryAt = input.estimatedDeliveryAt ? new Date(input.estimatedDeliveryAt) : undefined;
    if (estimatedDeliveryAt && Number.isNaN(estimatedDeliveryAt.getTime())) throw new ConflictException("Estimated delivery date is invalid.");
    return withSerializableRetry(this.prisma, async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const existing = await tx.courierShipment.findUnique({ where: { sellerOrderId } });
      const shipment = await tx.courierShipment.upsert({
        where: { sellerOrderId },
        create: {
          sellerOrderId, courierName, trackingNumber, trackingUrl: input.trackingUrl || null,
          estimatedDeliveryAt, status: "LABEL_CREATED",
          events: { create: { status: "LABEL_CREATED", description: "Shipment tracking created by seller." } },
        },
        update: { courierName, trackingNumber, trackingUrl: input.trackingUrl || null, estimatedDeliveryAt },
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      if (existing) {
        await tx.shipmentEvent.create({ data: { shipmentId: shipment.id, status: shipment.status, description: "Shipment details updated by seller." } });
      }
      await tx.orderEvent.create({
        data: { orderId: (await tx.sellerOrder.findUniqueOrThrow({ where: { id: sellerOrderId }, select: { orderId: true } })).orderId,
          actorUserId: userId, actorRole: "SELLER", eventType: "COURIER_TRACKING_UPDATED",
          note: "Seller created or updated courier tracking details.", metadata: { sellerOrderId, courierName } },
      });
      return { shipment, message: "Courier tracking details saved." };
    });
  }

  async updateShipmentStatus(authorization: string | undefined, sellerOrderId: string, input: { status: "PICKED_UP" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "DELIVERED" | "DELIVERY_FAILED" | "RETURNED"; description?: string }) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const order = await this.prisma.sellerOrder.findFirst({ where: { id: sellerOrderId, sellerId: seller.id }, select: { id: true, orderId: true, order: { select: { paymentMethod: true } } } });
    if (!order) throw new NotFoundException("Seller order not found.");
    const shipment = await this.prisma.courierShipment.findUnique({ where: { sellerOrderId } });
    if (!shipment) throw new NotFoundException("Create courier tracking details before updating shipment status.");
    // The seller must mark the parcel ready before any courier hand-over
    // status. Without this, accept -> shipment -> DELIVERED skips packing.
    const readyOrder = await this.prisma.sellerOrder.findUnique({ where: { id: sellerOrderId }, select: { parcelReadyAt: true } });
    if (!readyOrder?.parcelReadyAt) throw new ConflictException("Mark the parcel ready for pickup before updating courier status.");
    const result = await withSerializableRetry(this.prisma, async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const now = new Date();
      const updated = await tx.courierShipment.update({
        where: { id: shipment.id },
        data: {
          status: input.status,
          ...(input.status === "PICKED_UP" && !shipment.shippedAt ? { shippedAt: now } : {}),
          ...(input.status === "DELIVERED" ? { deliveredAt: now } : {}),
          events: { create: { status: input.status, description: input.description?.trim() || null, occurredAt: now, source: "SELLER_MANUAL" } },
        },
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      if (input.status === "PICKED_UP" || input.status === "IN_TRANSIT" || input.status === "OUT_FOR_DELIVERY") {
        await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { status: "SHIPPED" } });
      } else if (input.status === "DELIVERED") {
        await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { status: "DELIVERED" } });
        await this.finance.recordDelivered(tx, sellerOrderId);
        const deliveredOrder = await tx.sellerOrder.findUniqueOrThrow({
          where: { id: sellerOrderId },
          select: { subtotalPaisa: true, order: { select: { userId: true } } },
        });
        await this.loyalty.creditDelivered(tx, sellerOrderId, deliveredOrder.order.userId, deliveredOrder.subtotalPaisa);
      }
      await tx.orderEvent.create({
        data: { orderId: order.orderId, actorUserId: userId, actorRole: "SELLER", eventType: "COURIER_SHIPMENT_STATUS_UPDATED",
          note: input.description?.trim() || `Courier shipment status changed to ${input.status}.`,
          metadata: { sellerOrderId, shipmentId: shipment.id, status: input.status } },
      });
      const siblingStatuses = await tx.sellerOrder.findMany({ where: { orderId: order.orderId }, select: { status: true } });
      if (siblingStatuses.length && siblingStatuses.every((item) => item.status === "DELIVERED")) {
        // Cash on delivery is collected at the door. Once every parcel of this
        // order is delivered the buyer has paid in full, so the order must not
        // stay "unpaid": refunds, receipts and the payment proof read this.
        await tx.order.update({
          where: { id: order.orderId },
          data: { status: "DELIVERED", ...(order.order.paymentMethod === "CASH_ON_DELIVERY" ? { paymentStatus: "PAID" as const } : {}) },
        });
      } else if (siblingStatuses.some((item) => item.status === "SHIPPED" || item.status === "DELIVERED")) {
        await tx.order.update({ where: { id: order.orderId }, data: { status: "SHIPPED" } });
      }
      return updated;
    });
    return { shipment: result };
  }

  /** Printable invoice for one seller order. Shows only this seller's goods. */
  /**
   * Mark a parcel packed and ready for pickup. Booking a courier is
   * refused until this is done. Weight and dimensions are optional here
   * but are saved for the courier and the volumetric charge check.
   */
  async markReadyForPickup(authorization: string | undefined, sellerOrderId: string, input: { weightGrams?: number; lengthCm?: number; widthCm?: number; heightCm?: number; note?: string }) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const num = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.trunc(v) : undefined);
    const weightGrams = num(input.weightGrams);
    const lengthCm = num(input.lengthCm);
    const widthCm = num(input.widthCm);
    const heightCm = num(input.heightCm);
    if (input.weightGrams !== undefined && weightGrams === undefined) throw new ConflictException("Parcel weight must be a positive number of grams.");
    if (input.lengthCm !== undefined && lengthCm === undefined) throw new ConflictException("Parcel length must be a positive number of centimetres.");
    if (input.widthCm !== undefined && widthCm === undefined) throw new ConflictException("Parcel width must be a positive number of centimetres.");
    if (input.heightCm !== undefined && heightCm === undefined) throw new ConflictException("Parcel height must be a positive number of centimetres.");

    const result = await withSerializableRetry(this.prisma, async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const item = await tx.sellerOrder.findFirst({
        where: { id: sellerOrderId, sellerId: seller.id },
        select: { id: true, status: true, parcelReadyAt: true, orderId: true, shipment: { select: { id: true, provider: true } } },
      });
      if (!item) throw new NotFoundException("Seller order not found.");
      if (!["ACCEPTED", "PROCESSING"].includes(item.status)) {
        throw new ConflictException("Accept the order and pack the parcel before marking it ready for pickup.");
      }
      const now = new Date();
      const alreadyReady = Boolean(item.parcelReadyAt);
      const updated = await tx.sellerOrder.update({
        where: { id: item.id },
        data: {
          parcelReadyAt: item.parcelReadyAt ?? now,
          ...(weightGrams !== undefined ? { parcelWeightGrams: weightGrams } : {}),
          ...(lengthCm !== undefined ? { parcelLengthCm: lengthCm } : {}),
          ...(widthCm !== undefined ? { parcelWidthCm: widthCm } : {}),
          ...(heightCm !== undefined ? { parcelHeightCm: heightCm } : {}),
        },
        select: { id: true, status: true, parcelReadyAt: true, parcelWeightGrams: true, parcelLengthCm: true, parcelWidthCm: true, parcelHeightCm: true },
      });
      if (item.shipment) {
        await tx.courierShipment.update({
          where: { id: item.shipment.id },
          data: {
            readyAt: item.parcelReadyAt ?? now,
            ...(weightGrams !== undefined ? { parcelWeightGrams: weightGrams } : {}),
            ...(lengthCm !== undefined ? { parcelLengthCm: lengthCm } : {}),
            ...(widthCm !== undefined ? { parcelWidthCm: widthCm } : {}),
            ...(heightCm !== undefined ? { parcelHeightCm: heightCm } : {}),
          },
        });
      }
      await tx.orderEvent.create({
        data: {
          orderId: item.orderId, actorUserId: userId, actorRole: "SELLER",
          eventType: "PARCEL_READY_FOR_PICKUP",
          note: input.note?.trim().slice(0, 500) || (alreadyReady ? "Parcel dimensions updated." : "Parcel packed and marked ready for pickup."),
          metadata: { sellerOrderId: item.id, sellerId: seller.id, weightGrams: weightGrams ?? null, lengthCm: lengthCm ?? null, widthCm: widthCm ?? null, heightCm: heightCm ?? null },
        },
      });
      return {
        sellerOrder: {
          id: updated.id, status: updated.status,
          parcelReadyAt: updated.parcelReadyAt?.toISOString() ?? null,
          parcelWeightGrams: updated.parcelWeightGrams, parcelLengthCm: updated.parcelLengthCm,
          parcelWidthCm: updated.parcelWidthCm, parcelHeightCm: updated.parcelHeightCm,
        },
        message: alreadyReady ? "Parcel details updated." : "Parcel is ready for pickup.",
      };
    });

    // Automatic delivery: parcel-ready is the booking moment. Partner
    // order = seller preference/own account first, then Admin priority
    // with zone coverage and fallback; failure waits in the retry queue.
    // A seller who explicitly chose MANUAL mode is respected inside
    // queueAutoBooking. Failures are reported, never block parcel-ready.
    let autoBooking: { ok: boolean; message: string } | null = null;
    try {
      const queued = await this.delivery.queueAutoBooking(sellerOrderId, "parcel-ready");
      if ("booked" in queued && queued.booked) {
        autoBooking = { ok: true, message: queued.message ?? "Booked automatically." };
      } else if (queued.queued) {
        autoBooking = { ok: false, message: "message" in queued && queued.message ? String(queued.message) : "Automatic booking is queued and will retry. You can also book manually." };
      } else if (queued.reason === "seller-manual-mode") {
        autoBooking = null;
      } else if (queued.reason === "already-booked") {
        autoBooking = { ok: true, message: "This parcel is already booked." };
      }
    } catch (cause) {
      autoBooking = { ok: false, message: cause instanceof Error ? cause.message : "Automatic booking failed." };
    }
    return { ...result, autoBooking };
  }

  async invoice(authorization: string | undefined, sellerOrderId: string) {
    const { seller } = await this.sellerContext(authorization);
    const sellerOrder = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, sellerId: seller.id },
      include: {
        seller: { select: { storeName: true, storeSlug: true, contactPhone: true, contactEmail: true } },
        shipment: { select: { courierName: true, trackingNumber: true } },
        items: { orderBy: { id: "asc" } },
        order: {
          select: {
            id: true, createdAt: true, status: true, paymentMethod: true, paymentStatus: true,
            addressSnapshot: true, user: { select: { name: true, phone: true, email: true } },
          },
        },
      },
    });
    if (!sellerOrder) throw new NotFoundException("Seller order not found.");
    const linesTotal = sellerOrder.items.reduce((sum, line) => sum + line.lineTotalPaisa, 0n);
    return {
      invoice: {
        number: `ANAN-${sellerOrder.id.slice(-8).toUpperCase()}`,
        issuedAt: new Date().toISOString(),
        seller: sellerOrder.seller,
        order: {
          id: sellerOrder.order.id,
          createdAt: sellerOrder.order.createdAt.toISOString(),
          status: sellerOrder.order.status,
          paymentMethod: sellerOrder.order.paymentMethod,
          paymentStatus: sellerOrder.order.paymentStatus,
        },
        sellerOrder: { id: sellerOrder.id, status: sellerOrder.status },
        customer: sellerOrder.order.user,
        address: sellerOrder.order.addressSnapshot,
        shipment: sellerOrder.shipment,
        items: sellerOrder.items.map((line) => ({
          id: line.id,
          productNameEn: line.productNameEn,
          productNameBn: line.productNameBn,
          variantColorName: line.variantColorName,
          variantSize: line.variantSize,
          variantSku: line.variantSku,
          quantity: line.quantity,
          unitPricePaisa: line.unitPricePaisa.toString(),
          lineTotalPaisa: line.lineTotalPaisa.toString(),
        })),
        linesTotalPaisa: linesTotal.toString(),
        deliveryFeePaisa: sellerOrder.deliveryFeePaisa.toString(),
        platformFundedDiscountPaisa: (sellerOrder.platformFundedDiscountPaisa ?? 0n).toString(),
        subtotalPaisa: sellerOrder.subtotalPaisa.toString(),
        // Buyer paid for this parcel = net item value + ANAN-funded item
        // discount + the delivery fee the buyer paid. This is the same rule
        // as the customer receipt, seller ledger and payment journal, so
        // every screen shows one and the same customer total.
        totalPaisa: (sellerOrder.subtotalPaisa + (sellerOrder.platformFundedDiscountPaisa ?? 0n) + sellerOrder.deliveryFeePaisa).toString(),
      },
    };
  }

  async listReturnRequests(authorization?: string) {
    const { seller } = await this.sellerContext(authorization);
    const requests = await this.prisma.returnRequest.findMany({
      where: { sellerOrder: { sellerId: seller.id } },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        customer: { select: { name: true, phone: true } },
        items: true,
        sellerOrder: {
          select: {
            id: true, status: true, orderId: true,
            items: { select: { id: true, productNameEn: true, productNameBn: true, quantity: true } },
            order: { select: { createdAt: true } },
          },
        },
      },
    });
    return {
      requests: requests.map((request) => ({
        ...request,
        refundAmountPaisa: request.refundAmountPaisa?.toString() ?? null,
      })),
    };
  }

  async reviewReturnRequest(
    authorization: string | undefined,
    returnRequestId: string,
    input: { decision: "APPROVED" | "REJECTED"; notes?: string },
  ) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const notes = typeof input.notes === "string" ? input.notes.trim() : "";
    if (notes.length > 1000) throw new ConflictException("Seller notes must be 1,000 characters or fewer.");
    if (input.decision !== "APPROVED" && input.decision !== "REJECTED") {
      throw new ConflictException("Choose approve or reject for this return request.");
    }
    return withSerializableRetry(this.prisma, async (tx) => {
      await lockSellerSessionForWrite(tx, sessionId);
      const request = await tx.returnRequest.findFirst({
        where: { id: returnRequestId, sellerOrder: { sellerId: seller.id } },
        include: { sellerOrder: { select: { orderId: true, status: true } } },
      });
      if (!request) throw new NotFoundException("Return request not found.");
      if (request.status !== "REQUESTED") throw new ConflictException("This return request has already been reviewed.");
      if (request.sellerOrder.status !== "DELIVERED") {
        throw new ConflictException("Only delivered seller orders can be reviewed for return.");
      }
      const reviewedAt = new Date();
      const updated = await tx.returnRequest.update({
        where: { id: request.id },
        data: { status: input.decision, sellerNotes: notes || null, reviewedAt },
      });
      await tx.orderEvent.create({
        data: {
          orderId: request.sellerOrder.orderId,
          actorUserId: userId,
          actorRole: "SELLER",
          eventType: input.decision === "APPROVED" ? "SELLER_RETURN_APPROVED" : "SELLER_RETURN_REJECTED",
          note: notes || (input.decision === "APPROVED" ? "Seller approved the return request." : "Seller rejected the return request."),
          metadata: { returnRequestId: request.id, sellerOrderId: request.sellerOrderId, decision: input.decision },
        },
      });
      if (input.decision === "REJECTED") {
        await tx.adminNotification.create({
          data: {
            type: "RETURN_REJECTED",
            title: "Seller rejected a return request",
            message: `Seller ${seller.storeName} rejected return request ${request.id}. Admin review may be required.`,
            targetType: "RETURN_REQUEST",
            targetId: request.id,
            dedupeKey: `return-rejected:${request.id}`,
          },
        });
      }
      return {
        returnRequest: { ...updated, refundAmountPaisa: updated.refundAmountPaisa?.toString() ?? null },
        message: input.decision === "APPROVED" ? "Return request approved. Refund and pickup are not initiated." : "Return request rejected and flagged for admin oversight.",
      };
    });
  }
}
