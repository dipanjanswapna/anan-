import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { WorkerRunner } from "../../database/background-worker";
import { SellerFinanceService } from "../finance/seller-finance.service";
import { LoyaltyService } from "../customers/loyalty.service";
import { DeliveryService } from "./delivery.service";
import { autoConfirmDue, checkPin, generatePin, hashPin, isConfirmed, PIN_TTL_HOURS } from "./delivery-confirmation-rules";

/**
 * Delivery confirmation: PIN issued at out-for-delivery (shown in-app to the
 * customer; SMS/email only when a provider is configured — never faked),
 * own-rider/seller PIN verify, customer confirm/dispute, courier-delivered
 * state, auto-confirm sweep, admin queue/manual confirm with audit.
 * Payable + points release only on a confirmed state; dispute freezes both.
 */
@Injectable()
export class DeliveryConfirmationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeliveryConfirmationService.name);
  private readonly runner = new WorkerRunner(DeliveryConfirmationService.name, this.logger);
  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: DeliveryService,
    private readonly finance: SellerFinanceService,
    private readonly loyalty: LoyaltyService,
  ) {}
  onModuleInit() { this.runner.start(() => this.sweepAutoConfirm(), 3600_000, { runNow: false }); }
  onModuleDestroy() { return this.runner.stop(); }

  private async customerId(authorization?: string): Promise<string> {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("A valid session is required. / সাইন ইন করুন।");
    const session = await this.prisma.customerSession.findFirst({
      where: { tokenHash: createHash("sha256").update(match[1]).digest("hex"), revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
      select: { userId: true },
    });
    if (!session) throw new UnauthorizedException("Session expired. Sign in again — your place is kept. / সেশন শেষ, আবার সাইন ইন করুন।");
    return session.userId;
  }

  private async orderRow(sellerOrderId: string) {
    const row = await this.prisma.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { id: true, sellerId: true, status: true, subtotalPaisa: true, orderId: true,
        order: { select: { userId: true, paymentMethod: true } },
        deliveryConfirmation: true },
    }).catch(() => null);
    if (!row) throw new NotFoundException("Order not found. / অর্ডার পাওয়া যায়নি।");
    return row;
  }

  /** Issue (or re-issue) the customer PIN. Returns the PIN once to the customer channel only via notification body. */
  async issuePin(sellerOrderId: string): Promise<{ issued: boolean }> {
    const row = await this.orderRow(sellerOrderId);
    if (row.deliveryConfirmation && isConfirmed(row.deliveryConfirmation.status)) return { issued: false };
    const pin = generatePin();
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.deliveryConfirmation.upsert({
        where: { sellerOrderId },
        create: { sellerOrderId, status: "PENDING", pinHash: hashPin(sellerOrderId, pin), customerPin: pin,
          pinExpiresAt: new Date(now.getTime() + PIN_TTL_HOURS * 3600_000), pinIssuedAt: now, pinAttempts: 0 },
        update: { pinHash: hashPin(sellerOrderId, pin), customerPin: pin, pinExpiresAt: new Date(now.getTime() + PIN_TTL_HOURS * 3600_000), pinIssuedAt: now, pinAttempts: 0 },
      });
      const phone = await tx.user.findUnique({ where: { id: row.order.userId }, select: { phone: true } }).catch(() => null);
      if (phone?.phone) {
        await tx.customerNotification.createMany({
          data: [{ userId: row.order.userId, orderId: row.orderId, channel: "SMS", status: "PENDING",
            dedupeKey: `delivery-pin:${sellerOrderId}:${now.getTime()}`, recipient: phone.phone,
            subject: "ডেলিভারি PIN", body: `ANAN: পণ্য হাতে পেলে রাইডারকে PIN বলুন: ${pin}। আগে বলবেন না।` }],
          skipDuplicates: true,
        }).catch(() => undefined);
      }
    });
    return { issued: true };
  }

  async resendPin(authorization: string | undefined, sellerOrderId: string) {
    const userId = await this.customerId(authorization).catch(async () => {
      const seller = await this.delivery.sellerContext(authorization); return seller.userId;
    });
    const row = await this.orderRow(sellerOrderId);
    if (row.order.userId !== userId && row.sellerId !== (await this.prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } }).catch(() => null))?.id)
      throw new ForbiddenException("This order is not yours. / এই অর্ডার আপনার নয়।");
    await this.issuePin(sellerOrderId);
    return { resent: true, messageBn: "নতুন PIN আপনার নোটিফিকেশনে পাঠানো হয়েছে।", messageEn: "A new PIN was sent to your notifications." };
  }

  private async releaseMoney(tx: never, sellerOrderId: string, userId: string, subtotalPaisa: bigint) {
    await this.finance.recordDelivered(tx, sellerOrderId);
    await this.loyalty.creditDelivered(tx, sellerOrderId, userId, subtotalPaisa);
  }

  private async confirm(sellerOrderId: string, status: string, confirmedBy: string, extra: Record<string, unknown> = {}) {
    const row = await this.orderRow(sellerOrderId);
    return this.prisma.$transaction(async (tx) => {
      await tx.deliveryConfirmation.upsert({
        where: { sellerOrderId },
        create: { sellerOrderId, status: status as never, confirmedAt: new Date(), confirmedBy, ...extra },
        update: { status: status as never, confirmedAt: new Date(), confirmedBy, customerPin: null, ...extra },
      });
      if (row.status !== "DELIVERED" && row.status !== "CANCELLED")
        await tx.sellerOrder.update({ where: { id: sellerOrderId }, data: { status: "DELIVERED" } });
      await this.releaseMoney(tx as never, sellerOrderId, row.order.userId, row.subtotalPaisa);
      return { status, confirmed: true, messageBn: "ডেলিভারি নিশ্চিত হয়েছে। ধন্যবাদ!", messageEn: "Delivery confirmed. Thank you!" };
    });
  }

  /** Seller / own rider confirms with the customer's PIN (+ optional photo proof, COD collected). */
  async verifyPin(authorization: string | undefined, sellerOrderId: string, input: { pin: string; photoUrl?: string; codCollectedPaisa?: string }) {
    const { seller } = await this.delivery.sellerContext(authorization);
    const row = await this.orderRow(sellerOrderId);
    if (row.sellerId !== seller.id) throw new ForbiddenException("This order belongs to another seller.");
    const conf = row.deliveryConfirmation;
    if (!conf) throw new BadRequestException({ message: "No PIN was issued for this delivery yet.", field: "pin",
      fieldErrors: [{ field: "pin", messageEn: "Issue a PIN first (out for delivery).", messageBn: "আগে PIN পাঠান (ডেলিভারির জন্য বের হলে)।" }] });
    const check = checkPin({ status: conf.status, pinHash: conf.pinHash, pinExpiresAt: conf.pinExpiresAt,
      pinAttempts: conf.pinAttempts, sellerOrderId, pin: input.pin ?? "", now: new Date() });
    if (!check.ok) {
      if (check.code === "WRONG_PIN")
        await this.prisma.deliveryConfirmation.update({ where: { sellerOrderId }, data: { pinAttempts: { increment: 1 } } }).catch(() => undefined);
      throw new BadRequestException({ message: check.messageEn, code: check.code, field: "pin",
        fieldErrors: [{ field: "pin", messageEn: check.messageEn, messageBn: check.messageBn }] });
    }
    return this.confirm(sellerOrderId, "PIN_CONFIRMED", `seller:${seller.id}`, {
      photoUrl: input.photoUrl ?? null,
      codCollectedPaisa: input.codCollectedPaisa ? BigInt(input.codCollectedPaisa) : null,
    });
  }

  async customerConfirm(authorization: string | undefined, sellerOrderId: string) {
    const userId = await this.customerId(authorization);
    const row = await this.orderRow(sellerOrderId);
    if (row.order.userId !== userId) throw new ForbiddenException("This order is not yours. / এই অর্ডার আপনার নয়।");
    if (row.deliveryConfirmation?.status === "DISPUTED")
      throw new BadRequestException("বিরোধ চলছে — Admin সিদ্ধান্ত দেবেন। / A dispute is open; Admin will decide.");
    return this.confirm(sellerOrderId, "CUSTOMER_CONFIRMED", `customer:${userId}`);
  }

  async customerDispute(authorization: string | undefined, sellerOrderId: string, input: { reason: string }) {
    const userId = await this.customerId(authorization);
    const row = await this.orderRow(sellerOrderId);
    if (row.order.userId !== userId) throw new ForbiddenException("This order is not yours. / এই অর্ডার আপনার নয়।");
    if (!input.reason?.trim()) throw new BadRequestException({ message: "Tell us the problem.", field: "reason",
      fieldErrors: [{ field: "reason", messageEn: "Describe the problem.", messageBn: "সমস্যাটা লিখুন।" }] });
    await this.prisma.deliveryConfirmation.upsert({
      where: { sellerOrderId },
      create: { sellerOrderId, status: "DISPUTED", disputeReason: input.reason.trim(), disputedAt: new Date() },
      update: { status: "DISPUTED", disputeReason: input.reason.trim(), disputedAt: new Date(), customerPin: null },
    });
    await this.prisma.adminNotification.createMany({
      data: [{ type: "DELIVERY_DISPUTE", title: "ডেলিভারি বিরোধ / Delivery dispute",
        message: `Seller order ${sellerOrderId}: ${input.reason.trim()}`, targetType: "SellerOrder",
        targetId: sellerOrderId, dedupeKey: `delivery-dispute:${sellerOrderId}` }],
      skipDuplicates: true,
    }).catch(() => undefined);
    return { status: "DISPUTED", messageBn: "আপনার অভিযোগ নেওয়া হয়েছে। টাকা ও পয়েন্ট আটকে রাখা হয়েছে, Admin দেখবেন।",
      messageEn: "Your dispute is recorded. Payout and points are frozen while Admin reviews." };
  }

  /** Courier webhook path: mark courier-delivered (not yet customer-confirmed). */
  async markCourierDelivered(sellerOrderId: string) {
    const row = await this.orderRow(sellerOrderId).catch(() => null);
    if (!row || (row.deliveryConfirmation && isConfirmed(row.deliveryConfirmation.status))) return { marked: false };
    await this.prisma.deliveryConfirmation.upsert({
      where: { sellerOrderId },
      create: { sellerOrderId, status: "COURIER_DELIVERED", courierDeliveredAt: new Date() },
      update: row.deliveryConfirmation?.status === "DISPUTED" ? {} : { status: "COURIER_DELIVERED", courierDeliveredAt: new Date() },
    });
    return { marked: true };
  }

  async sweepAutoConfirm(): Promise<number> {
    // Backfill confirmation rows for shipped/delivered parcels (courier
    // webhook = courier-confirmed; shipped = PIN issued to customer).
    const shipped = await this.prisma.sellerOrder.findMany({
      where: { status: "SHIPPED", deliveryConfirmation: null }, take: 100, select: { id: true },
    }).catch(() => []);
    for (const row of shipped) await this.issuePin(row.id).catch(() => undefined);
    const delivered = await this.prisma.sellerOrder.findMany({
      where: { status: "DELIVERED", deliveryConfirmation: null }, take: 100, select: { id: true },
    }).catch(() => []);
    for (const row of delivered) await this.markCourierDelivered(row.id).catch(() => undefined);
    const rows = await this.prisma.deliveryConfirmation.findMany({
      where: { status: "COURIER_DELIVERED" }, take: 200,
      select: { sellerOrderId: true, status: true, courierDeliveredAt: true },
    }).catch(() => []);
    let done = 0;
    for (const row of rows) {
      if (!autoConfirmDue({ status: row.status, courierDeliveredAt: row.courierDeliveredAt, now: new Date() })) continue;
      await this.confirm(row.sellerOrderId, "AUTO_CONFIRMED", "system:auto-confirm").catch(() => undefined);
      done += 1;
    }
    return done;
  }

  async adminQueue(authorization?: string) {
    await this.delivery.staffActor(authorization);
    const rows = await this.prisma.deliveryConfirmation.findMany({
      where: { status: { in: ["PENDING", "COURIER_DELIVERED", "DISPUTED"] } },
      orderBy: { updatedAt: "desc" }, take: 200,
      include: { sellerOrder: { select: { id: true, sellerId: true, status: true, subtotalPaisa: true, orderId: true } } },
    }).catch(() => []);
    return { queue: rows.map((r) => ({ sellerOrderId: r.sellerOrderId, status: r.status,
      disputeReason: r.disputeReason, courierDeliveredAt: r.courierDeliveredAt?.toISOString() ?? null,
      pinAttempts: r.pinAttempts, subtotalPaisa: r.sellerOrder.subtotalPaisa.toString(), orderId: r.sellerOrder.orderId })) };
  }

  async adminManualConfirm(authorization: string | undefined, sellerOrderId: string, input: { reason: string }) {
    const actor = await this.delivery.staffActor(authorization);
    if (!input.reason?.trim()) throw new BadRequestException({ message: "A reason is required.", field: "reason",
      fieldErrors: [{ field: "reason", messageEn: "Write why you are confirming manually.", messageBn: "কেন ম্যানুয়ালি নিশ্চিত করছেন লিখুন।" }] });
    const result = await this.confirm(sellerOrderId, "ADMIN_CONFIRMED", `admin:${actor.userId}`, { adminReason: input.reason.trim() });
    await this.prisma.adminAuditLog.create({ data: { actorUserId: actor.userId, action: "DELIVERY_MANUAL_CONFIRM",
      targetType: "SellerOrder", targetId: sellerOrderId, metadata: { reason: input.reason.trim() } } }).catch(() => undefined);
    return result;
  }

  async statusFor(authorization: string | undefined, sellerOrderId: string) {
    const userId = await this.customerId(authorization).catch(async () => (await this.delivery.sellerContext(authorization)).userId);
    const row = await this.orderRow(sellerOrderId);
    const seller = await this.prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } }).catch(() => null);
    if (row.order.userId !== userId && row.sellerId !== seller?.id) throw new ForbiddenException("This order is not yours.");
    const c = row.deliveryConfirmation;
    return { sellerOrderId, status: c?.status ?? null, confirmed: c ? isConfirmed(c.status) : false,
      customerPin: row.order.userId === userId ? c?.customerPin ?? null : null,
      disputeReason: c?.disputeReason ?? null, confirmedAt: c?.confirmedAt?.toISOString() ?? null };
  }
}
