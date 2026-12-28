import { AdminAccessService } from "../../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../../auth/admin-permissions";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../../../database/prisma.service";
import { OutboxService } from "../../../database/outbox.service";
import { restoreOrderItemStock } from "../../../database/stock-restore";
import { claimOrderPaymentPaid } from "../../../database/order-payment";
import { withSerializableRetry } from "../../../database/serializable-retry";
import { PromotionsService } from "../../promotions/promotions.service";
import {
  lockAdminSessionForWrite,
  lockSessionForWrite,
  resolveCustomerId,
  resolveCustomerSession,
  type AdminSessionGuard,
} from "../../customers/customer-session";

/**
 * Personal-number mobile money payments (bKash, Nagad, Rocket, uPay).
 *
 * The shop does not hold a merchant API for these wallets. The buyer sends the
 * money to the number the Admin publishes for the platform and then submits the
 * sender number plus the transaction reference. Two independent sources can
 * confirm that payment:
 *
 * 1. The Android SMS forwarder (PayTrace SxR / bKash Sync compatible) posts the
 *    parsed incoming-payment SMS to `POST /payments/mfs/webhook`.
 * 2. An Admin reviews the claim and approves it by hand.
 *
 * A claim is only ever accepted when the order belongs to the buyer, the amount
 * equals the server-side order total, and the reference is not already used.
 */

export const MFS_PLATFORMS = ["BKASH", "NAGAD", "ROCKET", "UPAY"] as const;
export type MfsPlatform = (typeof MFS_PLATFORMS)[number];

export const MFS_LABELS: Record<MfsPlatform, string> = {
  BKASH: "bKash",
  NAGAD: "Nagad",
  ROCKET: "Rocket",
  UPAY: "uPay",
};

// Shared normalizer (handles +880, 880 and 00880 forms).
export { normalizeBdPhone } from "../../../common/bd-phone";
import { normalizeBdPhone } from "../../../common/bd-phone";

/** A reference is compared case-insensitively and without spaces or dashes. */
export function normalizeTrxId(value: unknown): string {
  return String(value ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function parsePlatform(value: unknown): MfsPlatform | null {
  const text = String(value ?? "").trim().toUpperCase();
  return (MFS_PLATFORMS as readonly string[]).includes(text) ? (text as MfsPlatform) : null;
}

/** bKash amounts arrive as "1,250.50" or 1250.5; money is stored in paisa. */
export function takaToPaisa(value: unknown): bigint | null {
  const text = String(value ?? "").replace(/[,\s৳Tk]/gi, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

type WebhookBody = Record<string, unknown>;

type NormalizedForward = {
  platform: MfsPlatform;
  trxId: string;
  amountPaisa: bigint;
  sender: string;
  rawMessage: string | null;
};

/**
 * Accepts both the PayTrace SxR shape (`platform`, `trx_id`, `amount`,
 * `sender`, `raw_message`) and the bKash Sync shape (`trxId`, `amount`,
 * `senderNumber`).
 */
export function normalizeForward(body: WebhookBody): NormalizedForward {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new BadRequestException("Invalid payment forward.");
  }
  const platform = parsePlatform(body.platform ?? body.provider ?? body.method);
  if (!platform) throw new BadRequestException("Unknown mobile money platform.");
  const trxId = normalizeTrxId(body.trx_id ?? body.trxId ?? body.transactionId ?? body.txnId);
  if (trxId.length < 6 || trxId.length > 40) throw new BadRequestException("Invalid transaction reference.");
  const amountPaisa = takaToPaisa(body.amount ?? body.amountBdt);
  if (amountPaisa === null || amountPaisa <= 0n) throw new BadRequestException("Invalid amount.");
  const sender = normalizeBdPhone(body.sender ?? body.senderNumber ?? body.from ?? body.msisdn);
  if (sender.length < 4) throw new BadRequestException("Invalid sender number.");
  const raw = body.raw_message ?? body.rawMessage ?? body.raw ?? null;
  return {
    platform,
    trxId,
    amountPaisa,
    sender,
    rawMessage: typeof raw === "string" ? raw.slice(0, 1000) : null,
  };
}

@Injectable()
export class MfsPaymentsService {
  private readonly logger = new Logger(MfsPaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly promotions: PromotionsService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  /** Ensure the four platform rows exist, then read them. */
  private async settings() {
    const existing = await this.prisma.mfsPaymentSetting.findMany();
    const missing = MFS_PLATFORMS.filter((platform) => !existing.some((row) => row.platform === platform));
    if (missing.length) {
      await this.prisma.mfsPaymentSetting.createMany({
        data: missing.map((platform) => ({ platform })),
        skipDuplicates: true,
      });
      return this.prisma.mfsPaymentSetting.findMany({ orderBy: { platform: "asc" } });
    }
    return existing.sort((a, b) => a.platform.localeCompare(b.platform));
  }

  /** Checkout probe: only enabled platforms, with the number to pay. */
  async publicMethods() {
    const rows = await this.settings();
    return {
      methods: rows
        .filter((row) => row.enabled && row.accountNumber.trim())
        .map((row) => ({
          platform: row.platform,
          label: MFS_LABELS[row.platform],
          accountNumber: row.accountNumber,
          accountName: row.accountName,
          instructions: row.instructions,
        })),
      webhookConfigured: Boolean(this.webhookSecret()),
    };
  }

  async paymentForOrder(authorization: string | undefined, orderId: string) {
    const userId = await resolveCustomerId(this.prisma, authorization);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      select: { id: true, paymentMethod: true, paymentStatus: true, status: true, totalPaisa: true },
    });
    if (!order) throw new NotFoundException("Order not found.");
    const platform = parsePlatform(order.paymentMethod);
    const rows = await this.settings();
    const setting = platform ? rows.find((row) => row.platform === platform) ?? null : null;
    const payment = await this.prisma.mfsPayment.findFirst({
      where: { orderId },
      orderBy: { createdAt: "desc" },
    });
    return {
      order: { ...order, totalPaisa: order.totalPaisa.toString() },
      platform,
      label: platform ? MFS_LABELS[platform] : null,
      accountNumber: setting?.accountNumber ?? null,
      accountName: setting?.accountName ?? null,
      instructions: setting?.instructions ?? null,
      enabled: setting?.enabled ?? false,
      payment: payment
        ? {
            id: payment.id,
            status: payment.status,
            senderNumber: payment.senderNumber,
            trxId: payment.trxId,
            amountPaisa: payment.amountPaisa.toString(),
            note: payment.note,
            createdAt: payment.createdAt,
            verifiedAt: payment.verifiedAt,
          }
        : null,
    };
  }

  /** Buyer submits the sender number and the wallet transaction reference. */
  async submitPayment(
    authorization: string | undefined,
    input: { orderId: string; platform: string; senderNumber: string; trxId: string },
  ) {
    const { sessionId, userId } = await resolveCustomerSession(this.prisma, authorization);
    const platform = parsePlatform(input.platform);
    if (!platform) throw new BadRequestException("Choose a mobile money platform.");
    const order = await this.prisma.order.findFirst({
      where: { id: input.orderId, userId },
      select: { id: true, paymentMethod: true, paymentStatus: true, status: true, totalPaisa: true },
    });
    if (!order) throw new NotFoundException("Order not found.");
    if (order.paymentMethod !== platform) throw new BadRequestException("This order uses a different payment method.");
    if (order.paymentStatus === "PAID") throw new BadRequestException("This order is already paid.");
    if (order.status === "CANCELLED") throw new BadRequestException("This order was cancelled.");
    const rows = await this.settings();
    const setting = rows.find((row) => row.platform === platform);
    if (!setting?.enabled) throw new BadRequestException("This payment method is switched off.");
    if (order.totalPaisa <= 0n) throw new BadRequestException("This order has nothing to pay.");

    const senderNumber = normalizeBdPhone(input.senderNumber);
    if (senderNumber.length !== 11 || !senderNumber.startsWith("01")) {
      throw new BadRequestException("Enter the 11-digit number that sent the money.");
    }
    const trxId = normalizeTrxId(input.trxId);
    if (trxId.length < 6 || trxId.length > 40) {
      throw new BadRequestException("Enter the transaction ID from your payment SMS.");
    }

    const clash = await this.prisma.mfsPayment.findUnique({
      where: { platform_trxId: { platform, trxId } },
      select: { id: true, orderId: true },
    });
    if (clash && clash.orderId !== order.id) {
      throw new ConflictException("This transaction ID is already linked to another order.");
    }
    const existing = clash ?? (await this.prisma.mfsPayment.findFirst({ where: { orderId: order.id }, orderBy: { createdAt: "desc" } }));
    const payment = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      return existing
        ? tx.mfsPayment.update({
            where: { id: existing.id },
            data: { senderNumber, trxId, amountPaisa: order.totalPaisa, status: "PENDING", note: null, source: "MANUAL" },
          })
        : tx.mfsPayment.create({
            data: {
              orderId: order.id,
              userId,
              platform,
              senderNumber,
              trxId,
              amountPaisa: order.totalPaisa,
              source: "MANUAL",
            },
          });
    });

    // The forwarder may have delivered this SMS before the buyer typed it.
    const incoming = await this.prisma.mfsIncomingSms.findUnique({
      where: { platform_trxId: { platform, trxId } },
    });
    if (incoming) {
      const outcome = await this.matchIncoming(incoming, payment.id, sessionId);
      return { payment: await this.serializePayment(payment.id), matched: outcome.matched, message: outcome.message };
    }
    return {
      payment: await this.serializePayment(payment.id),
      matched: false,
      message: "Payment submitted. It will be verified as soon as the payment SMS arrives.",
    };
  }

  /**
   * Incoming-payment webhook for the Android forwarder. The shared secret is
   * compared in constant time; without a configured secret the route is closed.
   */
  async handleWebhook(authorization: string | undefined, body: WebhookBody) {
    const secret = this.webhookSecret();
    if (!secret) {
      throw new ServiceUnavailableException(
        "The payment webhook is not configured. Set MFS_WEBHOOK_SECRET to enable automatic verification.",
      );
    }
    if (!this.secretMatches(authorization, secret)) {
      throw new UnauthorizedException("Invalid webhook key.");
    }
    const forward = normalizeForward(body);
    let incoming;
    try {
      incoming = await this.prisma.mfsIncomingSms.upsert({
        where: { platform_trxId: { platform: forward.platform, trxId: forward.trxId } },
        create: {
          platform: forward.platform,
          trxId: forward.trxId,
          amountPaisa: forward.amountPaisa,
          sender: forward.sender,
          rawMessage: forward.rawMessage,
        },
        // A forwarder retry can carry a corrected parse (for example after the
        // buyer corrected the claim). The secret is trusted, so refresh the
        // stored facts instead of keeping the first, possibly wrong, amount.
        update: {
          amountPaisa: forward.amountPaisa,
          sender: forward.sender,
          rawMessage: forward.rawMessage,
        },
      });
    } catch {
      throw new ServiceUnavailableException("The payment could not be stored. Please retry.");
    }

    const claim = await this.prisma.mfsPayment.findUnique({
      where: { platform_trxId: { platform: forward.platform, trxId: forward.trxId } },
      select: { id: true },
    });
    if (!claim) {
      this.logger.log(`Forwarded ${forward.platform} payment ${forward.trxId} has no claim yet.`);
      return { success: true, matched: false, message: "Payment received. Waiting for the buyer to submit it." };
    }
    const outcome = await this.matchIncoming(incoming, claim.id);
    return { success: true, matched: outcome.matched, message: outcome.message };
  }

  private async matchIncoming(
    incoming: { id: string; platform: MfsPlatform; trxId: string; amountPaisa: bigint; sender: string },
    paymentId: string,
    customerSessionId?: string,
  ): Promise<{ matched: boolean; message: string }> {
    const payment = await this.prisma.mfsPayment.findUnique({ where: { id: paymentId } });
    if (!payment) return { matched: false, message: "Payment claim not found." };
    if (payment.status === "VERIFIED") return { matched: true, message: "This payment is already verified." };
    if (payment.status === "REJECTED") return { matched: false, message: "This payment claim was rejected by an Admin." };
    if (payment.amountPaisa !== incoming.amountPaisa) {
      await this.noteClaim(payment.id, `Received ${incoming.amountPaisa} paisa but the order needs ${payment.amountPaisa} paisa.`, customerSessionId);
      return { matched: false, message: "The paid amount does not match the order total." };
    }
    if (!phoneMatches(payment.senderNumber, incoming.sender)) {
      await this.noteClaim(payment.id, "The sender number does not match the submitted number.", customerSessionId);
      return { matched: false, message: "The sender number does not match." };
    }
    await this.verify(payment.id, "SMS", customerSessionId ? { customerSessionId } : undefined);
    await this.prisma.mfsIncomingSms.updateMany({ where: { id: incoming.id }, data: { matchedPaymentId: payment.id } });
    return { matched: true, message: "Payment verified." };
  }

  private async noteClaim(paymentId: string, note: string, customerSessionId?: string) {
    if (!customerSessionId) {
      await this.prisma.mfsPayment.update({ where: { id: paymentId }, data: { note } });
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, customerSessionId, { role: "CUSTOMER" });
      await tx.mfsPayment.update({ where: { id: paymentId }, data: { note } });
    });
  }

  /** Mark the claim and the order paid exactly once. */
  private async verify(
    paymentId: string,
    source: "SMS" | "ADMIN",
    guard?: { customerSessionId?: string; admin?: AdminSessionGuard },
  ) {
    const changed = await withSerializableRetry(this.prisma, async (tx) => {
      if (guard?.customerSessionId) await lockSessionForWrite(tx, guard.customerSessionId, { role: "CUSTOMER" });
      if (guard?.admin) await lockAdminSessionForWrite(tx, guard.admin.sessionId, ...(guard.admin.permissions ?? []));
      const payment = await tx.mfsPayment.findUnique({ where: { id: paymentId } });
      if (!payment) throw new NotFoundException("Payment claim not found.");
      if (payment.status !== "PENDING") return false;
      const marked = await tx.mfsPayment.updateMany({
        where: { id: payment.id, status: "PENDING" },
        data: { status: "VERIFIED", verifiedAt: new Date(), source },
      });
      if (marked.count !== 1) return false;
      await claimOrderPaymentPaid(tx, payment.orderId);
      // Promo capacity stayed RESERVED until the money was confirmed.
      await this.promotions.commit(tx, `PHYSICAL:${payment.orderId}`);
      await tx.orderEvent.create({
        data: {
          orderId: payment.orderId,
          actorRole: "SYSTEM",
          eventType: "PAYMENT_CONFIRMED",
          note:
            source === "SMS"
              ? "Mobile money payment matched against the forwarded payment SMS."
              : "Mobile money payment confirmed by an Admin.",
          metadata: {
            platform: payment.platform,
            trxId: payment.trxId,
            amountPaisa: payment.amountPaisa.toString(),
            source,
          },
        },
      });
      await this.outbox.enqueue(
        {
          eventType: "PAYMENT_CONFIRMED",
          aggregateType: "ORDER",
          aggregateId: payment.orderId,
          dedupeKey: `mfs-payment-confirmed:${payment.id}`,
          payload: {
            orderId: payment.orderId,
            paymentId: payment.id,
            platform: payment.platform,
            trxId: payment.trxId,
            amountPaisa: payment.amountPaisa.toString(),
            source,
          },
        },
        tx,
      );
      return true;
    });
    this.logger.log(`MFS payment ${paymentId} ${changed ? "verified" : "was already resolved"} (${source}).`);
    return changed;
  }

  private async serializePayment(id: string) {
    const payment = await this.prisma.mfsPayment.findUniqueOrThrow({ where: { id } });
    return {
      id: payment.id,
      platform: payment.platform,
      status: payment.status,
      senderNumber: payment.senderNumber,
      trxId: payment.trxId,
      amountPaisa: payment.amountPaisa.toString(),
      note: payment.note,
      verifiedAt: payment.verifiedAt,
    };
  }

  // ---------------------------------------------------------------- Admin side

  private async staffContext(authorization: string | undefined) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return { userId: actor.id, sessionId: actor.sessionId };
  }

  async adminOverview(authorization: string | undefined) {
    await this.staffContext(authorization);
    const [rows, payments, incoming, pendingCount, verifiedCount] = await Promise.all([
      this.settings(),
      this.prisma.mfsPayment.findMany({ orderBy: { createdAt: "desc" }, take: 25 }),
      this.prisma.mfsIncomingSms.findMany({ orderBy: { receivedAt: "desc" }, take: 15 }),
      this.prisma.mfsPayment.count({ where: { status: "PENDING" } }),
      this.prisma.mfsPayment.count({ where: { status: "VERIFIED" } }),
    ]);
    return {
      settings: rows.map((row) => ({
        platform: row.platform,
        label: MFS_LABELS[row.platform],
        enabled: row.enabled,
        accountNumber: row.accountNumber,
        accountName: row.accountName,
        instructions: row.instructions,
        updatedAt: row.updatedAt,
      })),
      payments: payments.map((row) => ({
        id: row.id,
        orderId: row.orderId,
        platform: row.platform,
        label: MFS_LABELS[row.platform],
        senderNumber: row.senderNumber,
        trxId: row.trxId,
        amountPaisa: row.amountPaisa.toString(),
        status: row.status,
        source: row.source,
        note: row.note,
        createdAt: row.createdAt,
        verifiedAt: row.verifiedAt,
      })),
      incoming: incoming.map((row) => ({
        id: row.id,
        platform: row.platform,
        trxId: row.trxId,
        amountPaisa: row.amountPaisa.toString(),
        sender: row.sender,
        matchedPaymentId: row.matchedPaymentId,
        receivedAt: row.receivedAt,
      })),
      counts: { pending: pendingCount, verified: verifiedCount },
      webhookConfigured: Boolean(this.webhookSecret()),
    };
  }

  async updateSetting(
    authorization: string | undefined,
    platformInput: string,
    input: { enabled?: boolean; accountNumber?: string; accountName?: string; instructions?: string },
  ) {
    const actor = await this.staffContext(authorization);
    const platform = parsePlatform(platformInput);
    if (!platform) throw new NotFoundException("Unknown mobile money platform.");
    const accountNumber = typeof input.accountNumber === "string" ? normalizeBdPhone(input.accountNumber) : undefined;
    if (accountNumber !== undefined && accountNumber && !/^01\d{9}$/.test(accountNumber)) {
      throw new BadRequestException("Enter an 11-digit number that starts with 01.");
    }
    const accountName = typeof input.accountName === "string" ? input.accountName.trim().slice(0, 80) : undefined;
    const instructions = typeof input.instructions === "string" ? input.instructions.trim().slice(0, 400) : undefined;
    const enabled = typeof input.enabled === "boolean" ? input.enabled : undefined;
    await this.settings();
    if (enabled === true) {
      const current = await this.prisma.mfsPaymentSetting.findUnique({ where: { platform } });
      const number = accountNumber ?? current?.accountNumber ?? "";
      if (!/^01\d{9}$/.test(number)) {
        throw new BadRequestException("Add the receiving number before you switch this method on.");
      }
    }
    const setting = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
      const saved = await tx.mfsPaymentSetting.update({
        where: { platform },
        data: {
          ...(enabled !== undefined ? { enabled } : {}),
          ...(accountNumber !== undefined ? { accountNumber } : {}),
          ...(accountName !== undefined ? { accountName } : {}),
          ...(instructions !== undefined ? { instructions } : {}),
          updatedByUserId: actor.userId,
        },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "MFS_PAYMENT_SETTING_UPDATED",
          targetType: "MFS_PAYMENT_SETTING",
          targetId: saved.id,
          metadata: { platform, enabled: saved.enabled },
        },
      });
      return saved;
    });
    return {
      setting: {
        platform: setting.platform,
        label: MFS_LABELS[setting.platform],
        enabled: setting.enabled,
        accountNumber: setting.accountNumber,
        accountName: setting.accountName,
        instructions: setting.instructions,
      },
      message: `${MFS_LABELS[platform]} is now ${setting.enabled ? "on" : "off"}.`,
    };
  }

  async decide(
    authorization: string | undefined,
    paymentId: string,
    action: "approve" | "reject",
    note?: string,
  ) {
    const actor = await this.staffContext(authorization);
    const payment = await this.prisma.mfsPayment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException("Payment claim not found.");
    if (action === "approve") {
      if (payment.status === "VERIFIED") return { status: "VERIFIED", message: "This payment is already verified." };
      if (payment.status === "REJECTED") throw new BadRequestException("A rejected claim cannot be approved.");
      const order = await this.prisma.order.findUnique({ where: { id: payment.orderId }, select: { totalPaisa: true } });
      if (!order) throw new NotFoundException("Order not found.");
      if (order.totalPaisa !== payment.amountPaisa) {
        throw new BadRequestException("The claim amount does not match the current order total.");
      }
      await this.verify(payment.id, "ADMIN", { admin: { sessionId: actor.sessionId, permissions: [ADMIN_PERMISSIONS.PLATFORM_MANAGE] } });
      await this.prisma.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "MFS_PAYMENT_APPROVED",
          targetType: "MFS_PAYMENT",
          targetId: payment.id,
          metadata: { platform: payment.platform, trxId: payment.trxId, orderId: payment.orderId },
        },
      });
      return { status: "VERIFIED", message: "Payment verified and the order is marked paid." };
    }
    if (payment.status === "VERIFIED") throw new BadRequestException("A verified payment cannot be rejected.");
    const reason = typeof note === "string" ? note.trim().slice(0, 300) : "";
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
      await tx.mfsPayment.update({
        where: { id: payment.id },
        data: { status: "REJECTED", note: reason || "Rejected by an Admin." },
      });
      await tx.orderEvent.create({
        data: {
          orderId: payment.orderId,
          actorRole: "ADMIN",
          eventType: "MFS_PAYMENT_REJECTED",
          note: reason || "The payment claim was rejected.",
          metadata: { platform: payment.platform, trxId: payment.trxId },
        },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "MFS_PAYMENT_REJECTED",
          targetType: "MFS_PAYMENT",
          targetId: payment.id,
          metadata: { platform: payment.platform, trxId: payment.trxId, orderId: payment.orderId, reason },
        },
      });
    });
    return { status: "REJECTED", message: "Payment claim rejected." };
  }

  /**
   * Cancel mobile money orders that were never paid inside the payment window
   * and put their reserved stock back. A payment that lands at the same moment
   * wins: the order is re-read inside the transaction and a PAID order is never
   * touched.
   */
  async expireUnpaidOrders(windowMinutes: number, limit = 50): Promise<number> {
    const cutoff = new Date(Date.now() - windowMinutes * 60 * 1000);
    const due = await this.prisma.order.findMany({
      where: {
        paymentMethod: { in: [...MFS_PLATFORMS] }, // BKASH_MERCHANT is not a personal-number method and is never swept here.
        paymentStatus: "UNPAID",
        status: "PENDING_SELLER_ACCEPTANCE",
        createdAt: { lte: cutoff },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
      take: limit,
    });
    let expired = 0;
    for (const row of due) {
      if (await this.cancelUnpaid(row.id, windowMinutes)) expired += 1;
    }
    return expired;
  }

  private async cancelUnpaid(orderId: string, windowMinutes: number): Promise<boolean> {
    try {
      return await withSerializableRetry(this.prisma, async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: orderId },
          include: { sellerOrders: { include: { items: true } } },
        });
        if (!order || order.paymentStatus === "PAID" || order.status !== "PENDING_SELLER_ACCEPTANCE") return false;
        if (!(MFS_PLATFORMS as readonly string[]).includes(order.paymentMethod)) return false;

        for (const sellerOrder of order.sellerOrders) {
          for (const item of sellerOrder.items) await restoreOrderItemStock(tx, item);
        }
        const claimedSellerOrders = await tx.sellerOrder.updateMany({
          where: { orderId, status: "PENDING_ACCEPTANCE" },
          data: { status: "CANCELLED" },
        });
        if (claimedSellerOrders.count !== order.sellerOrders.length) {
          throw new ConflictException("Seller order state changed while cancelling.");
        }
        const claimedOrder = await tx.order.updateMany({
          where: { id: orderId, status: "PENDING_SELLER_ACCEPTANCE" },
          data: { status: "CANCELLED" },
        });
        if (claimedOrder.count !== 1) throw new ConflictException("Order state changed while cancelling.");
        await tx.mfsPayment.updateMany({
          where: { orderId, status: "PENDING" },
          data: { status: "REJECTED", note: "The payment window expired before the money arrived." },
        });
        await this.promotions.release(tx, `PHYSICAL:${orderId}`, { reason: "MOBILE_MONEY_PAYMENT_EXPIRED" });
        await tx.orderEvent.create({
          data: {
            orderId,
            actorRole: "SYSTEM",
            eventType: "ORDER_CANCELLED_PAYMENT_EXPIRED",
            note: `No mobile money payment arrived within ${windowMinutes} minutes. The order was cancelled and its stock restored.`,
            metadata: { paymentMethod: order.paymentMethod, paymentWindowMinutes: windowMinutes },
          },
        });
        return true;
      });
    } catch (error) {
      this.logger.error(`Failed to expire unpaid order ${orderId}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  private webhookSecret(): string | null {
    const value = (process.env.MFS_WEBHOOK_SECRET ?? "").trim();
    return value.length >= 16 ? value : null;
  }

  private secretMatches(authorization: string | undefined, secret: string): boolean {
    const presented = (authorization ?? "").replace(/^Bearer\s+/i, "").trim();
    const a = Buffer.from(presented);
    const b = Buffer.from(secret);
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}

/**
 * Exact match, or a suffix match when the wallet SMS masked the middle digits.
 * A masked number keeps its first and last digits, so normalization leaves a
 * shorter string; comparing only the last three digits would let short numbers
 * match too easily, so the caller only forwards a masked value here.
 */
export function phoneMatches(claimed: string, incoming: string): boolean {
  const a = normalizeBdPhone(claimed);
  const b = normalizeBdPhone(incoming);
  if (!a || !b) return false;
  if (a === b) return true;
  if (b.length >= 11) return false;
  const tail = b.slice(-3);
  return tail.length === 3 && a.endsWith(tail) && a.startsWith(b.slice(0, 3));
}
