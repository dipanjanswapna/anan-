import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { ORDER_INCLUDE, orderView } from "./digital-shared";

type Actor = { userId: string | null; role: string };

/** Server-side fulfilment engine. Every attempt is idempotent per item, and
 * code allocation uses SKIP LOCKED so two paid orders can never receive the
 * same gift-card or licence code. */
@Injectable()
export class DigitalFulfillmentService {
  constructor(private readonly prisma: PrismaService) {}

  async processOrder(orderId: string, actor: Actor) {
    const order = await this.prisma.digitalOrder.findUnique({ where: { id: orderId }, select: { status: true } });
    if (!order) throw new NotFoundException("Digital order not found.");
    if (order.status === "PENDING_PAYMENT") throw new ConflictException("Record the payment before fulfilling this order.");
    if (order.status === "CANCELLED" || order.status === "REFUNDED" || order.status === "REFUND_PENDING") {
      throw new ConflictException("This order can no longer be fulfilled.");
    }
    const items = await this.prisma.digitalOrderItem.findMany({
      where: { orderId, fulfillmentStatus: { in: ["QUEUED", "PROCESSING"] } },
      select: { id: true },
    });
    for (const item of items) {
      await this.attemptItem(orderId, item.id, actor);
    }
    return this.load(orderId, "admin");
  }

  private codesAvailableFilter(item: { productId: string; planId: string | null }) {
    return Prisma.sql`
      SELECT id FROM "DigitalCode"
      WHERE "productId" = ${item.productId}
        AND status = 'AVAILABLE'::"DigitalCodeStatus"
        ${item.planId ? Prisma.sql`AND "planId" = ${item.planId}` : Prisma.empty}
      ORDER BY "createdAt" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED`;
  }

  private async attemptItem(orderId: string, itemId: string, actor: Actor) {
    await this.prisma.$transaction(
      async (tx) => {
        const item = await tx.digitalOrderItem.findFirst({
          where: { id: itemId, orderId },
          include: {
            product: { select: { deliveryMode: true, downloadUrl: true, supplierKey: true, nameEn: true } },
            order: { select: { status: true } },
          },
        });
        if (!item) throw new NotFoundException("Order item not found.");
        if (item.fulfillmentStatus === "SUCCEEDED" || item.fulfillmentStatus === "CANCELLED") return;
        if (item.order.status === "PENDING_PAYMENT" || item.order.status === "CANCELLED" || item.order.status === "REFUNDED") {
          throw new ConflictException("This item is not ready for fulfilment.");
        }

        await tx.digitalOrderItem.update({ where: { id: item.id }, data: { fulfillmentStatus: "PROCESSING", attempts: { increment: 1 }, lastError: null } });

        if (item.product.deliveryMode === "CODE_POOL") {
          if (item.quantity !== 1) {
            await this.needsReview(tx, item.id, orderId, actor, "Code-pool items must be bought one code per line. Ask the customer to order again.");
            return;
          }
          const claimed = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
            UPDATE "DigitalCode"
            SET status = 'RESERVED'::"DigitalCodeStatus", "orderItemId" = ${item.id}, "reservedAt" = now()
            WHERE id IN (${this.codesAvailableFilter(item)})
            RETURNING id`);
          if (!claimed.length) {
            await this.needsReview(tx, item.id, orderId, actor, "No codes are in stock for this plan. Add codes, then retry fulfilment.");
            return;
          }
          const now = new Date();
          await tx.digitalCode.update({ where: { id: claimed[0].id }, data: { status: "DELIVERED", deliveredAt: now } });
          await tx.digitalDelivery.create({ data: { orderId, itemId: item.id, type: "CODE", codeId: claimed[0].id } });
          await tx.digitalOrderItem.update({ where: { id: item.id }, data: { fulfillmentStatus: "SUCCEEDED", deliveredAt: now, providerRef: "ANAN_CODE_STOCK" } });
          await this.event(tx, orderId, actor, "FULFILLED", `Code issued for ${item.product.nameEn}.`);
          return;
        }

        if (item.product.deliveryMode === "INSTANT_DOWNLOAD") {
          if (!item.product.downloadUrl) {
            await this.needsReview(tx, item.id, orderId, actor, "Download link is not configured for this product.");
            return;
          }
          const now = new Date();
          await tx.digitalDelivery.create({ data: { orderId, itemId: item.id, type: "DOWNLOAD", note: item.product.downloadUrl } });
          await tx.digitalOrderItem.update({ where: { id: item.id }, data: { fulfillmentStatus: "SUCCEEDED", deliveredAt: now, providerRef: "ANAN_DOWNLOAD" } });
          await this.event(tx, orderId, actor, "FULFILLED", `Download link released for ${item.product.nameEn}.`);
          return;
        }

        const reason =
          item.product.deliveryMode === "PROVIDER_API"
            ? `No provider adapter is enabled for ${item.product.supplierKey ?? "this supplier"}. Fulfil with the supplier, then record the delivery.`
            : "Manual fulfilment required. Complete the order with the supplier, then record the delivery.";
        await this.needsReview(tx, item.id, orderId, actor, reason);
      },
      { isolationLevel: "Serializable", timeout: 15000 },
    );
    await this.recompute(orderId, actor);
  }

  private async needsReview(tx: Prisma.TransactionClient, itemId: string, orderId: string, actor: Actor, message: string) {
    await tx.digitalOrderItem.update({ where: { id: itemId }, data: { fulfillmentStatus: "MANUAL_REVIEW", lastError: message } });
    await this.event(tx, orderId, actor, "NEEDS_REVIEW", message);
  }

  private async event(tx: Prisma.TransactionClient, orderId: string, actor: Actor, eventType: string, note: string | null) {
    await tx.digitalOrderEvent.create({ data: { orderId, actorUserId: actor.userId, actorRole: actor.role, eventType, note } });
  }

  private async recompute(orderId: string, actor: Actor) {
    await this.prisma.$transaction(
      async (tx) => {
        const order = await tx.digitalOrder.findUnique({ where: { id: orderId }, select: { status: true } });
        if (!order) return;
        if (["PENDING_PAYMENT", "REFUND_PENDING", "REFUNDED", "CANCELLED"].includes(order.status)) return;
        const items = await tx.digitalOrderItem.findMany({ where: { orderId }, select: { fulfillmentStatus: true } });
        if (!items.length) return;
        const all = (status: string) => items.every((item) => item.fulfillmentStatus === status);
        const any = (status: string) => items.some((item) => item.fulfillmentStatus === status);
        const next = all("SUCCEEDED")
          ? "DELIVERED"
          : any("SUCCEEDED")
            ? "PARTIALLY_DELIVERED"
            : any("MANUAL_REVIEW")
              ? "REQUIRES_REVIEW"
              : any("QUEUED") || any("PROCESSING")
                ? "QUEUED"
                : "FAILED";
        if (next === order.status) return;
        await tx.digitalOrder.update({ where: { id: orderId }, data: { status: next } });
        await this.event(tx, orderId, actor, `ORDER_${next}`, null);
      },
      { isolationLevel: "Serializable" },
    );
  }

  async markPaid(orderId: string, actor: Actor, reference?: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await tx.digitalOrder.findUnique({ where: { id: orderId }, select: { status: true } });
      if (!order) throw new NotFoundException("Digital order not found.");
      if (order.status !== "PENDING_PAYMENT") throw new ConflictException("Only an unpaid digital order can be marked paid.");
      await tx.digitalOrder.update({
        where: { id: orderId },
        data: { status: "QUEUED", paidAt: new Date(), paidByUserId: actor.userId, paymentReference: reference?.trim() || null },
      });
      await this.event(tx, orderId, actor, "PAYMENT_VERIFIED", reference ? `Reference: ${reference}` : "Payment verified by ANAN.");
    });
    return this.processOrder(orderId, actor);
  }

  async retry(orderId: string, actor: Actor) {
    const reset = await this.prisma.digitalOrderItem.updateMany({
      where: { orderId, fulfillmentStatus: { in: ["MANUAL_REVIEW", "FAILED"] } },
      data: { fulfillmentStatus: "QUEUED", lastError: null },
    });
    if (!reset.count) throw new ConflictException("No failed or review items to retry.");
    await this.prisma.digitalOrderEvent.create({
      data: { orderId, actorUserId: actor.userId, actorRole: actor.role, eventType: "RETRY_REQUESTED", note: `${reset.count} item(s) re-queued.` },
    });
    return this.processOrder(orderId, actor);
  }

  async deliverManually(orderId: string, itemId: string, actor: Actor, note: string) {
    await this.prisma.$transaction(
      async (tx) => {
        const item = await tx.digitalOrderItem.findFirst({
          where: { id: itemId, orderId },
          include: { order: { select: { status: true } }, product: { select: { deliveryMode: true } } },
        });
        if (!item) throw new NotFoundException("Order item not found.");
        if (item.fulfillmentStatus === "SUCCEEDED") throw new ConflictException("This item is already delivered.");
        if (item.order.status === "PENDING_PAYMENT") throw new ConflictException("Record the payment first.");
        if (item.product.deliveryMode === "CODE_POOL") throw new ConflictException("Add codes to stock and use Retry for a code-pool item.");
        const now = new Date();
        await tx.digitalDelivery.create({ data: { orderId, itemId, type: "MANUAL", note: note.trim() } });
        await tx.digitalOrderItem.update({
          where: { id: itemId },
          data: { fulfillmentStatus: "SUCCEEDED", deliveredAt: now, lastError: null, providerRef: actor.userId },
        });
        await tx.digitalOrderEvent.create({
          data: { orderId, actorUserId: actor.userId, actorRole: actor.role, eventType: "MANUAL_DELIVERY", note: note.trim().slice(0, 300) },
        });
      },
      { isolationLevel: "Serializable" },
    );
    await this.recompute(orderId, actor);
    return this.load(orderId, "admin");
  }

  async refund(orderId: string, actor: Actor, note?: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await tx.digitalOrder.findUnique({ where: { id: orderId }, include: { items: { select: { id: true, fulfillmentStatus: true } } } });
      if (!order) throw new NotFoundException("Digital order not found.");
      if (!["PAID", "QUEUED", "REQUIRES_REVIEW", "FAILED", "PARTIALLY_DELIVERED", "DELIVERED"].includes(order.status)) {
        throw new ConflictException("This order cannot be refunded from its current status.");
      }
      const ids = order.items.map((item) => item.id);
      await tx.digitalCode.updateMany({
        where: { orderItemId: { in: ids }, status: "RESERVED" },
        data: { status: "AVAILABLE", orderItemId: null, reservedAt: null },
      });
      await tx.digitalOrderItem.updateMany({ where: { orderId, fulfillmentStatus: { not: "SUCCEEDED" } }, data: { fulfillmentStatus: "CANCELLED" } });
      await tx.digitalOrder.update({ where: { id: orderId }, data: { status: "REFUNDED", notes: note?.trim() || order.notes } });
      await tx.digitalOrderEvent.create({
        data: { orderId, actorUserId: actor.userId, actorRole: actor.role, eventType: "REFUNDED", note: note?.trim() || "Refund recorded by ANAN. No payment gateway is connected, so money movement is manual." },
      });
    });
    return this.load(orderId, "admin");
  }

  async load(orderId: string, viewer: "customer" | "admin") {
    const order = await this.prisma.digitalOrder.findFirst({ where: { id: orderId }, include: ORDER_INCLUDE });
    if (!order) throw new NotFoundException("Digital order not found.");
    return orderView(order, viewer);
  }
}
