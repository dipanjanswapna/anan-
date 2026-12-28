import { AdminAccessService } from "../auth/admin-access.service";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { OutboxService } from "../../database/outbox.service";
import { IncidentService } from "../incidents/incident.service";
import { FailureCategory, FailureSeverity, RecoveryPolicy } from "../../common/failure-classification";
import { restoreOrderItemStock } from "../../database/stock-restore";
import { claimOrderPaymentPaid } from "../../database/order-payment";
import { withSerializableRetry } from "../../database/serializable-retry";
import { PromotionsService } from "../promotions/promotions.service";
import {
  assertPhoneVerified,
  lockAdminSessionForWrite,
  lockSessionForWrite,
  resolveCustomerId,
  resolveCustomerSession,
  type AdminSessionGuard,
} from "../customers/customer-session";
import { SslCommerzClient, SslCommerzError, paisaToBdt } from "./sslcommerz.client";
import { BkashClient, BkashError, bkashGatewayUrl } from "./bkash.client";
import { GatewayRefundService } from "./gateway-refund.service";
import { LoyaltyService } from "../customers/loyalty.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";

/**
 * Online payment lifecycle for hosted checkout.
 *
 * Trust model:
 * - The browser is never asked for an amount, a currency or a status.
 * - A return to success_url proves nothing; only an IPN that has been validated
 *   against the provider's order-validation API can move an order to PAID.
 * - Initiation and callback handling are idempotent at the database level
 *   (unique `tranId`, unique notification `fingerprint`, guarded updateMany).
 * - Unpaid online orders that fail, cancel or expire are cancelled and their
 *   reserved stock is put back exactly once.
 */

const TERMINAL_FAILURES: Record<string, "FAILED" | "CANCELLED" | "EXPIRED"> = {
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
  EXPIRED: "EXPIRED",
  UNATTEMPTED: "EXPIRED",
};

/** How long an initiated session may be reused before a fresh one is created. */
const ATTEMPT_REUSE_WINDOW_MS = 30 * 60 * 1000;

const IPN_MAX_FIELDS = 60;
const IPN_MAX_BYTES = 16_000;

export type NormalizedIpn = Record<string, string>;

/**
 * IPN bodies are provider-controlled form data. Keep only scalar fields of a
 * bounded total size, so a hostile payload cannot bloat the inbox row.
 */
export function normalizeIpnPayload(raw: unknown): NormalizedIpn {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new BadRequestException("Invalid payment notification.");
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > IPN_MAX_FIELDS) throw new BadRequestException("Payment notification has too many fields.");
  const payload: NormalizedIpn = {};
  let bytes = 0;
  for (const [key, value] of entries) {
    if (!/^[A-Za-z0-9_]{1,64}$/.test(key)) continue;
    if (typeof value !== "string" && typeof value !== "number") continue;
    const text = String(value).slice(0, 512);
    bytes += key.length + text.length;
    if (bytes > IPN_MAX_BYTES) throw new BadRequestException("Payment notification is too large.");
    payload[key] = text;
  }
  if (!payload.tran_id || !payload.status) {
    throw new BadRequestException("Payment notification is missing its transaction reference or status.");
  }
  return payload;
}

/**
 * Stable fingerprint of the identifying callback fields. A provider retry
 * produces the same fingerprint and therefore a no-op; a different transaction
 * or validation id produces a new one and is processed on its own merits.
 */
export function ipnFingerprint(payload: NormalizedIpn): string {
  const parts = ["tran_id", "val_id", "status", "amount", "currency", "bank_tran_id"].map((key) => payload[key] ?? "");
  return createHash("sha256").update(parts.join("|")).digest("hex");
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly promotions: PromotionsService,
    private readonly client: SslCommerzClient,
    @Optional() private readonly bkash: BkashClient = new BkashClient(),
    @Optional() private readonly gatewayRefunds?: GatewayRefundService,
    @Optional() private readonly loyalty: LoyaltyService = new LoyaltyService(),
    @Optional() private readonly access?: AdminAccessService,
    @Optional() private readonly incidents?: IncidentService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private newTranId(): string {
    // <= 30 chars, alphanumeric: ANAN + base36 time + 8 random hex characters.
    return `ANAN${Date.now().toString(36).toUpperCase()}${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  }

  private unavailable(error: unknown): never {
    if (error instanceof SslCommerzError || error instanceof BkashError) {
      if (error.configuration) throw new ServiceUnavailableException(error.message);
      throw new ServiceUnavailableException("Online payment is temporarily unavailable. Please try again.");
    }
    throw error;
  }

  private async recordIncidentBestEffort(input: Parameters<IncidentService["record"]>[0]): Promise<void> {
    if (!this.incidents) return;
    try {
      await this.incidents.record(input);
    } catch (error) {
      this.logger.error(
        `Could not record payment incident: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Public capability probe used by checkout to avoid offering a dead method. */
  availability() {
    try {
      const config = this.client.publicConfig();
      return { available: true, environment: config.isLive ? "live" : "sandbox" };
    } catch {
      return { available: false, environment: null };
    }
  }

  async initiate(authorization: string | undefined, orderId: string) {
    const { sessionId, userId } = await resolveCustomerSession(this.prisma, authorization);
    // A payment may not start for an unverified number, even if a stale order
    // already exists (for example after the number was changed).
    await assertPhoneVerified(this.prisma, userId);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: { user: { select: { name: true, email: true, phone: true } } },
    });
    if (!order) throw new NotFoundException("Order not found.");
    if (order.paymentMethod !== "SSLCOMMERZ") {
      throw new BadRequestException("This order is not set up for online payment.");
    }
    if (order.paymentStatus === "PAID") throw new BadRequestException("This order is already paid.");
    if (order.status === "CANCELLED") throw new BadRequestException("This order was cancelled.");

    let config: ReturnType<SslCommerzClient["publicConfig"]>;
    try {
      config = this.client.publicConfig();
    } catch (error) {
      this.unavailable(error);
    }

    // A double click or a page refresh must not create a second live session.
    const active = await this.prisma.paymentAttempt.findFirst({
      where: {
        orderId: order.id,
        status: "INITIATED",
        gatewayUrl: { not: null },
        createdAt: { gt: new Date(Date.now() - ATTEMPT_REUSE_WINDOW_MS) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (active?.gatewayUrl) {
      // Handing back a live gateway URL is a money step: re-check the
      // session behind its lock first.
      await this.prisma.$transaction((tx) => lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" }));
      return {
        attemptId: active.id,
        gatewayUrl: active.gatewayUrl,
        amountPaisa: active.amountPaisa.toString(),
        currency: active.currency,
        replayed: true,
      };
    }

    const amountPaisa = order.totalPaisa;
    if (amountPaisa <= 0n) throw new BadRequestException("This order has nothing to pay.");
    const address = (order.addressSnapshot ?? {}) as Record<string, unknown>;
    const customerName =
      (typeof address.recipientName === "string" && address.recipientName.trim()) || order.user.name || "ANAN customer";
    const phone = (typeof address.phone === "string" && address.phone.trim()) || order.user.phone || "";
    const email = order.user.email || "customer@anan.example";

    const attempt = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      return tx.paymentAttempt.create({
        data: {
          orderId: order.id,
          userId,
          amountPaisa,
          currency: "BDT",
          tranId: this.newTranId(),
        },
      });
    });
    const reference = encodeURIComponent(order.id);

    try {
      const session = await this.client.init({
        tranId: attempt.tranId,
        amountPaisa,
        successUrl: `${config.webPublicUrl}/checkout/success?order=${reference}`,
        failUrl: `${config.webPublicUrl}/checkout/fail?order=${reference}`,
        cancelUrl: `${config.webPublicUrl}/checkout/cancel?order=${reference}`,
        ipnUrl: `${config.apiPublicUrl}/api/v1/payments/sslcommerz/ipn`,
        customer: {
          name: customerName.slice(0, 50),
          email: email.slice(0, 50),
          phone: phone.slice(0, 20),
          address1: [address.addressLine, address.area].filter((part) => typeof part === "string" && part).join(", ").slice(0, 50) || "Dhaka",
          city: (typeof address.district === "string" && address.district) || "Dhaka",
          postcode: (typeof address.postalCode === "string" && address.postalCode) || "1000",
          country: "Bangladesh",
        },
        productName: "ANAN marketplace order",
        productCategory: "marketplace",
      });
      const updated = await this.prisma.$transaction(async (tx) => {
        await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
        return tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: { sessionKey: session.sessionKey, gatewayUrl: session.gatewayUrl },
        });
      });
      this.logger.log(`Initiated SSLCommerz attempt ${updated.id} for order ${order.id} (${paisaToBdt(amountPaisa)} BDT).`);
      return {
        attemptId: updated.id,
        gatewayUrl: session.gatewayUrl,
        amountPaisa: amountPaisa.toString(),
        currency: "BDT",
        replayed: false,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "The payment gateway did not accept the request.";
      await this.prisma.paymentAttempt
        .updateMany({ where: { id: attempt.id, status: "INITIATED" }, data: { status: "FAILED", failureReason: message.slice(0, 300) } })
        .catch(() => undefined);
      if (error instanceof UnauthorizedException) throw error;
      await this.recordIncidentBestEffort({
        code: "GATEWAY_UNAVAILABLE",
        title: "Payment initiation failed",
        message,
        category: FailureCategory.EXTERNAL_PROVIDER,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "PAYMENT_ATTEMPT",
        relatedEntityId: attempt.id,
        orderId: attempt.orderId,
        paymentId: attempt.id,
        provider: attempt.provider === "BKASH" ? "BKASH" : "SSLCOMMERZ",
        financialExposure: false,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      this.unavailable(error);
    }
  }

  /**
   * Start a hosted checkout that collects only the pre-order advance. The
   * amount is read from the reservation, so the browser can never set it.
   */
  async initiatePreOrderAdvance(authorization: string | undefined, reservationId: string) {
    const { sessionId, userId } = await resolveCustomerSession(this.prisma, authorization);
    await assertPhoneVerified(this.prisma, userId);
    const reservation = await this.prisma.preOrderReservation.findFirst({
      where: { id: reservationId, customerId: userId },
      include: {
        order: true,
        campaign: { select: { product: { select: { nameEn: true } } } },
      },
    });
    if (!reservation) throw new NotFoundException("Reservation not found.");
    if (["CANCELLED", "EXPIRED", "FULFILLED"].includes(reservation.status)) {
      throw new BadRequestException("This reservation is closed.");
    }
    if (!reservation.order) throw new BadRequestException("This reservation has no delivery order yet.");
    const orderId = reservation.order.id;
    const amountPaisa = reservation.advanceDuePaisa - reservation.paidPaisa;
    if (amountPaisa <= 0n) throw new BadRequestException("No advance is due on this reservation.");

    let config: ReturnType<SslCommerzClient["publicConfig"]>;
    try {
      config = this.client.publicConfig();
    } catch (error) {
      this.unavailable(error);
    }

    const active = await this.prisma.paymentAttempt.findFirst({
      where: {
        orderId,
        preOrderAdvance: true,
        status: "INITIATED",
        gatewayUrl: { not: null },
        amountPaisa,
        createdAt: { gt: new Date(Date.now() - ATTEMPT_REUSE_WINDOW_MS) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (active?.gatewayUrl) {
      await this.prisma.$transaction((tx) => lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" }));
      return { attemptId: active.id, gatewayUrl: active.gatewayUrl, amountPaisa: amountPaisa.toString(), currency: "BDT", replayed: true };
    }

    const address = (reservation.addressSnapshot ?? reservation.order.addressSnapshot ?? {}) as Record<string, unknown>;
    const customer = await this.prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true, phone: true } });
    const customerName =
      (typeof address.recipientName === "string" && address.recipientName.trim()) || customer?.name || "ANAN customer";
    const phone = (typeof address.phone === "string" && address.phone.trim()) || customer?.phone || "";
    const attempt = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      return tx.paymentAttempt.create({
        data: {
          orderId,
          userId,
          amountPaisa,
          currency: "BDT",
          tranId: this.newTranId(),
          preOrderAdvance: true,
        },
      });
    });
    const reference = encodeURIComponent(reservation.id);
    try {
      const session = await this.client.init({
        tranId: attempt.tranId,
        amountPaisa,
        successUrl: `${config.webPublicUrl}/account/preorders?paid=${reference}`,
        failUrl: `${config.webPublicUrl}/account/preorders?failed=${reference}`,
        cancelUrl: `${config.webPublicUrl}/account/preorders?cancelled=${reference}`,
        ipnUrl: `${config.apiPublicUrl}/api/v1/payments/sslcommerz/ipn`,
        customer: {
          name: customerName.slice(0, 50),
          email: (customer?.email || "customer@anan.example").slice(0, 50),
          phone: phone.slice(0, 20),
          address1: [address.addressLine, address.area].filter((part) => typeof part === "string" && part).join(", ").slice(0, 50) || "Dhaka",
          city: (typeof address.district === "string" && address.district) || "Dhaka",
          postcode: (typeof address.postalCode === "string" && address.postalCode) || "1000",
          country: "Bangladesh",
        },
        productName: `Pre-order advance — ${reservation.campaign.product.nameEn}`.slice(0, 100),
        productCategory: "preorder",
      });
      const updated = await this.prisma.$transaction(async (tx) => {
        await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
        return tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: { sessionKey: session.sessionKey, gatewayUrl: session.gatewayUrl },
        });
      });
      return { attemptId: updated.id, gatewayUrl: session.gatewayUrl, amountPaisa: amountPaisa.toString(), currency: "BDT", replayed: false };
    } catch (error) {
      const message = error instanceof Error ? error.message : "The payment gateway did not accept the request.";
      await this.prisma.paymentAttempt
        .updateMany({ where: { id: attempt.id, status: "INITIATED" }, data: { status: "FAILED", failureReason: message.slice(0, 300) } })
        .catch(() => undefined);
      if (error instanceof UnauthorizedException) throw error;
      await this.recordIncidentBestEffort({
        code: "GATEWAY_UNAVAILABLE",
        title: "Payment initiation failed",
        message,
        category: FailureCategory.EXTERNAL_PROVIDER,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "PAYMENT_ATTEMPT",
        relatedEntityId: attempt.id,
        orderId: attempt.orderId,
        paymentId: attempt.id,
        provider: attempt.provider === "BKASH" ? "BKASH" : "SSLCOMMERZ",
        financialExposure: false,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      this.unavailable(error);
    }
  }

  /**
   * Return an online pre-order advance through the provider. Returns
   * `{ gateway: false }` when the money was not collected online, so the
   * Admin keeps the manual refund path.
   */
  async refundPreOrderAdvance(refundId: string, requestedByUserId?: string, guard?: AdminSessionGuard) {
    const refund = await this.prisma.preOrderRefund.findUnique({
      where: { id: refundId },
      include: { reservation: { select: { id: true, reservationCode: true, payments: true, orderId: true } } },
    });
    if (!refund) throw new NotFoundException("Refund not found.");
    if (refund.status === "PAID") return { gateway: true, message: "This refund is already paid." };
    const payment = refund.reservation.payments.find((row) => row.method === "GATEWAY" && row.gatewayBankTranId);
    if (!payment?.gatewayBankTranId) {
      return { gateway: false, message: "This advance was not paid online. Return the money by hand and mark the refund paid." };
    }
    let gatewayRefundId: string | null = null;
    let providerReference: string | null = (refund as { gatewayRefundRef?: string | null }).gatewayRefundRef ?? null;
    if (this.gatewayRefunds) {
      // The ledger owns the attempt row, the stable reference and the
      // verify-after-send rule. bKash advances (if any) refund via bKash,
      // SSLCommerz advances via SSLCommerz — never mixed.
      const attempt = refund.reservation.orderId
        ? await this.prisma.paymentAttempt.findFirst({
            where: { orderId: refund.reservation.orderId, preOrderAdvance: true, status: "PAID" },
            orderBy: { paidAt: "desc" },
            select: { id: true },
          })
        : null;
      const outcome = await this.gatewayRefunds.refundPreOrder({
        refundId: refund.id,
        reservationId: refund.reservationId,
        reservationCode: refund.reservation.reservationCode,
        amountPaisa: refund.amountPaisa,
        bankTranId: payment.gatewayBankTranId,
        attemptId: attempt?.id ?? null,
        requestedByUserId: requestedByUserId ?? refund.reservationId,
        guard,
      });
      if (outcome.status === "FAILED" || outcome.status === "REVIEW_REQUIRED" || outcome.status === "NOT_ELIGIBLE") {
        const message = outcome.status === "NOT_ELIGIBLE" ? outcome.reason : outcome.message;
        return { gateway: false, message: `The gateway did not accept the refund: ${message}` };
      }
      gatewayRefundId = outcome.refund.id || null;
      providerReference = outcome.providerRefundId ?? providerReference;
    } else {
      if (guard) {
        await this.prisma.$transaction((tx) =>
          lockAdminSessionForWrite(tx, guard.sessionId, ...(guard.permissions ?? [])),
        );
      }
      const result = await this.client.refund({
        bankTranId: payment.gatewayBankTranId,
        amountPaisa: refund.amountPaisa,
        remarks: `Pre-order ${refund.reservation.reservationCode}`,
        // Stable per refund row: retrying this refund reuses one provider reference.
        reference: refund.gatewayRefundRef ?? `RADVAN${refund.id.slice(-10).toUpperCase()}`,
      });
      if (!result.ok) return { gateway: false, message: `The gateway did not accept the refund: ${result.message}` };
      providerReference = result.reference;
    }
    await this.prisma.$transaction(async (tx) => {
      if (guard) await lockAdminSessionForWrite(tx, guard.sessionId, ...(guard.permissions ?? []));
      await tx.preOrderRefund.update({
        where: { id: refund.id },
        data: { status: "PAID", reference: providerReference, gatewayRefundRef: providerReference, processedAt: new Date() },
      });
      await tx.preOrderPayment.updateMany({
        where: { reservationId: refund.reservationId, method: "GATEWAY" },
        data: { refundedPaisa: refund.amountPaisa },
      });
      await tx.preOrderEvent.create({
        data: {
          campaignId: refund.campaignId,
          reservationId: refund.reservationId,
          actorRole: "GATEWAY",
          action: "REFUND_PAID",
          summary: `Advance refunded through the gateway (${providerReference ?? "no reference"}).`,
        },
      });
    });
    return { gateway: true, message: "The gateway accepted the refund." };
  }

  /** Which refund path a normal order may use. Admin screens read this. */
  async gatewayRefundEligibilityForOrder(orderId: string) {
    if (!this.gatewayRefunds) return { eligible: false, reason: "NOT_PAID_ONLINE" as const, provider: null };
    return this.gatewayRefunds.eligibilityForOrder(orderId);
  }

  /** Send one normal-order return refund through the order's own provider. */
  async gatewayRefundForReturn(input: { orderId: string; returnRequestId: string; amountPaisa: bigint; requestedByUserId: string; guard?: AdminSessionGuard }) {
    if (!this.gatewayRefunds) throw new ServiceUnavailableException("Gateway refunds are not available.");
    return this.gatewayRefunds.refundOrder(input);
  }

  /** Ledger rows waiting for human review (timeouts, verify failures). */
  async listGatewayRefundReview(authorization: string | undefined) {
    await this.paymentAdminContext(authorization);
    if (!this.gatewayRefunds) return { refunds: [] };
    return { refunds: await this.gatewayRefunds.listReviewQueue() };
  }

  /** Customer refund step for one order. Only the buyer of that order. */
  async customerRefundStatus(authorization: string | undefined, orderId: string) {
    const userId = await resolveCustomerId(this.prisma, authorization);
    if (!this.gatewayRefunds) return { refund: null };
    const refund = await this.gatewayRefunds.customerRefundStatusForOrder(orderId, userId);
    return { refund };
  }

  /** Ask provider about one stuck gateway refund; never sends money again. */
  async verifyGatewayRefund(authorization: string | undefined, refundId: string) {
    const ctx = await this.paymentAdminContext(authorization);
    if (!this.gatewayRefunds) throw new ServiceUnavailableException("Gateway refunds are not available.");
    const outcome = await this.gatewayRefunds.verifyStuckRefundForAdmin(refundId, { sessionId: ctx.sessionId, permissions: [ADMIN_PERMISSIONS.PAYMENTS_MANAGE] });
    const status = outcome.status;
    const refundRow = "refund" in outcome ? outcome.refund : null;
    return { status, providerRefundId: refundRow?.providerRefundId ?? null, refund: refundRow, message: status === "COMPLETED" ? "Provider confirmed this refund is completed." : status === "ACCEPTED" ? "Provider accepted this refund." : status === "FAILED" ? "Provider says this refund failed." : "Provider has not confirmed this refund yet." };
  }

  /** Mark completed only after provider proof. Admin note is audited. */
  async completeGatewayRefund(authorization: string | undefined, refundId: string, input: { note?: string }) {
    const ctx = await this.paymentAdminContext(authorization);
    if (!this.gatewayRefunds) throw new ServiceUnavailableException("Gateway refunds are not available.");
    const note = String(input?.note ?? "").trim();
    const refund = await this.gatewayRefunds.markVerifiedCompletedForAdmin(refundId, note, { sessionId: ctx.sessionId, permissions: [ADMIN_PERMISSIONS.PAYMENTS_MANAGE] });
    await this.prisma.adminAuditLog.create({
      data: { actorUserId: ctx.userId, action: "GATEWAY_REFUND_COMPLETED", targetType: "GatewayRefund", targetId: refundId, metadata: { note: note.slice(0, 500) } },
    }).catch(() => undefined);
    return { refund, message: "Refund marked completed after provider check." };
  }

  /**
   * Handle an SSLCommerz IPN. Returns normally (HTTP 200) for anything the
   * provider must not retry — duplicates, ignored notifications and rejected
   * mismatches — and throws 503 only for transient provider failures, so a
   * legitimate payment is retried rather than lost.
   */
  async handleIpn(raw: unknown) {
    const payload = normalizeIpnPayload(raw);
    const status = payload.status.trim().toUpperCase();
    const fingerprint = ipnFingerprint(payload);

    const existing = await this.prisma.paymentNotification.findUnique({ where: { fingerprint } });
    if (existing && existing.state !== "FAILED") {
      return { received: true, duplicate: true };
    }

    let notification = existing;
    if (!notification) {
      try {
        notification = await this.prisma.paymentNotification.create({
          data: {
            fingerprint,
            tranId: payload.tran_id,
            status,
            valId: payload.val_id ?? null,
            payload,
          },
        });
      } catch (error) {
        // Concurrent delivery of the same callback: the other request owns it.
        if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
          return { received: true, duplicate: true };
        }
        throw error;
      }
    }

    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { tranId: payload.tran_id } });
    if (!attempt) {
      await this.markNotification(notification.id, "IGNORED", "No payment attempt matches this transaction reference.");
      return { received: true, ignored: true };
    }
    if (attempt.currency !== "BDT") {
      await this.markNotification(notification.id, "IGNORED", "Unsupported attempt currency.", attempt.id);
      return { received: true, ignored: true };
    }

    if (TERMINAL_FAILURES[status]) {
      const terminal = TERMINAL_FAILURES[status];
      const changed = await this.prisma.paymentAttempt.updateMany({
        where: { id: attempt.id, status: "INITIATED" },
        data: { status: terminal, failureReason: payload.status.slice(0, 300) },
      });
      // A failed advance must never cancel the pre-order itself; the customer
      // simply owes the advance and can try again.
      if (changed.count === 1 && !attempt.preOrderAdvance) await this.releaseUnpaidOrder(attempt.orderId, `PAYMENT_${terminal}`);
      await this.markNotification(notification.id, "PROCESSED", null, attempt.id);
      return { received: true, status: terminal };
    }

    if (status !== "VALID") {
      await this.markNotification(notification.id, "IGNORED", `Unhandled provider status ${status}.`, attempt.id);
      return { received: true, ignored: true };
    }

    const valId = payload.val_id;
    if (!valId) {
      await this.markNotification(notification.id, "FAILED", "A VALID notification had no validation id.", attempt.id);
      return { received: true, rejected: true };
    }

    let storeId: string;
    let validation: Awaited<ReturnType<SslCommerzClient["validate"]>>;
    try {
      storeId = this.client.storeId();
      if (payload.store_id && payload.store_id !== storeId) {
        await this.markNotification(notification.id, "FAILED", "Notification store id does not match this merchant.", attempt.id);
        return { received: true, rejected: true };
      }
      validation = await this.client.validate(valId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Validation failed.";
      await this.markNotification(notification.id, "FAILED", message.slice(0, 300), attempt.id);
      if (error instanceof UnauthorizedException) throw error;
      await this.recordIncidentBestEffort({
        code: "GATEWAY_UNAVAILABLE",
        title: "Payment validation failed",
        message,
        category: FailureCategory.EXTERNAL_PROVIDER,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "PAYMENT_ATTEMPT",
        relatedEntityId: attempt.id,
        orderId: attempt.orderId,
        paymentId: attempt.id,
        provider: "SSLCOMMERZ",
        financialExposure: true,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      // Transient provider trouble: let SSLCommerz retry this IPN.
      if (!(error instanceof SslCommerzError) || error.retryable) {
        throw new ServiceUnavailableException("Payment validation is temporarily unavailable.");
      }
      return { received: true, rejected: true };
    }

    const validated = ["VALID", "VALIDATED"].includes(validation.status);
    const amountMatches = validation.amountPaisa !== null && validation.amountPaisa === attempt.amountPaisa;
    const currencyMatches = validation.currency === "BDT";
    const tranMatches = validation.tranId === attempt.tranId;
    if (!validated || !amountMatches || !currencyMatches || !tranMatches) {
      const reason = !validated
        ? `Provider validation returned ${validation.status || "an unknown status"}.`
        : !tranMatches
          ? "Provider transaction id did not match the stored attempt."
          : !currencyMatches
            ? "Provider currency was not BDT."
            : `Provider amount ${validation.amountPaisa === null ? "was unreadable" : paisaToBdt(validation.amountPaisa) + " BDT"} did not match the order amount ${paisaToBdt(attempt.amountPaisa)} BDT.`;
      // A mismatch on a transaction the provider calls VALID is never auto-paid:
      // it needs a human, and the order stays UNPAID.
      await this.prisma.paymentAttempt.updateMany({
        where: { id: attempt.id, status: { notIn: ["PAID"] } },
        data: { status: "REVIEW_REQUIRED", failureReason: reason.slice(0, 300) },
      });
      await this.markNotification(notification.id, "FAILED", reason.slice(0, 300), attempt.id);
      await this.orderEvent(attempt.orderId, "PAYMENT_REVIEW_REQUIRED", "System", reason, {
        tranId: attempt.tranId,
        valId,
      });
      await this.recordIncidentBestEffort({
        code: "PAYMENT_VERIFICATION_FAILED",
        title: "Payment requires review",
        message: reason,
        category: FailureCategory.FINANCIAL,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "PAYMENT_ATTEMPT",
        relatedEntityId: attempt.id,
        orderId: attempt.orderId,
        paymentId: attempt.id,
        provider: "SSLCOMMERZ",
        financialExposure: true,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      this.logger.warn(`Payment attempt ${attempt.id} requires review: ${reason}`);
      return { received: true, rejected: true };
    }

    // Either source may flag risk; a "safe" validation never downgrades a
    // risky notification. Anything risky waits for a human.
    const validatedRisk = validation.riskLevel;
    const notifiedRisk = Number.parseInt(payload.risk_level ?? "", 10);
    const risk = validatedRisk === 1 || notifiedRisk === 1 ? 1 : validatedRisk ?? (Number.isFinite(notifiedRisk) ? notifiedRisk : 0);
    if (risk === 1) {
      await this.prisma.paymentAttempt.updateMany({
        where: { id: attempt.id, status: { notIn: ["PAID"] } },
        data: { status: "REVIEW_REQUIRED", riskLevel: 1, valId, bankTranId: validation.bankTranId, failureReason: "Provider flagged the transaction as risky." },
      });
      await this.markNotification(notification.id, "PROCESSED", "Risk review required; order not paid.", attempt.id);
      await this.orderEvent(attempt.orderId, "PAYMENT_REVIEW_REQUIRED", "System", "The gateway flagged this payment as risky. It was not marked paid.", {
        tranId: attempt.tranId,
        valId,
        riskLevel: 1,
      });
      await this.recordIncidentBestEffort({
        code: "PAYMENT_VERIFICATION_FAILED",
        title: "Payment flagged as risky",
        message: "The gateway flagged this payment as risky. The order was not marked paid.",
        category: FailureCategory.FINANCIAL,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "PAYMENT_ATTEMPT",
        relatedEntityId: attempt.id,
        orderId: attempt.orderId,
        paymentId: attempt.id,
        provider: "SSLCOMMERZ",
        financialExposure: true,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      return { received: true, review: true };
    }

    const outcome = await withSerializableRetry(this.prisma, async (tx) => {
      // Guarded update is the idempotency gate: only the first validated callback
      // for this attempt can flip it to PAID and therefore fulfil anything.
      const marked = await tx.paymentAttempt.updateMany({
        where: { id: attempt.id, status: { in: ["INITIATED", "FAILED"] } },
        data: {
          status: "PAID",
          valId,
          bankTranId: validation.bankTranId,
          cardBrand: validation.cardBrand,
          riskLevel: risk,
          paidAt: new Date(),
          validatedAt: new Date(),
          failureReason: null,
        },
      });
      if (marked.count !== 1) return { alreadyPaid: true };
      if (attempt.preOrderAdvance) {
        await this.applyPreOrderAdvance(tx, attempt, validation.bankTranId);
        return { alreadyPaid: false, preOrder: true };
      }
      await claimOrderPaymentPaid(tx, attempt.orderId);
      // Promo capacity was reserved at checkout for an online order; the
      // validated payment is what commits it.
      await this.promotions.commit(tx, `PHYSICAL:${attempt.orderId}`);
      await tx.orderEvent.create({
        data: {
          orderId: attempt.orderId,
          actorRole: "SYSTEM",
          eventType: "PAYMENT_CONFIRMED",
          note: "Online payment validated by the gateway.",
          metadata: { tranId: attempt.tranId, valId, bankTranId: validation.bankTranId, amountPaisa: attempt.amountPaisa.toString() },
        },
      });
      await this.outbox.enqueue(
        {
          eventType: "PAYMENT_CONFIRMED",
          aggregateType: "ORDER",
          aggregateId: attempt.orderId,
          dedupeKey: `payment-confirmed:${attempt.orderId}`,
          payload: {
            orderId: attempt.orderId,
            attemptId: attempt.id,
            tranId: attempt.tranId,
            amountPaisa: attempt.amountPaisa.toString(),
            currency: "BDT",
          },
        },
        tx,
      );
      return { alreadyPaid: false };
    });

    await this.markNotification(notification.id, "PROCESSED", null, attempt.id);
    if (outcome.alreadyPaid) return { received: true, duplicate: true };
    this.logger.log(`Payment attempt ${attempt.id} validated and order ${attempt.orderId} marked PAID.`);
    return { received: true, paid: true };
  }

  /**
   * bKash merchant payment lifecycle. The buyer pays on bKash's hosted page
   * and returns with a paymentID; that return proves nothing by itself. The
   * server executes the payment and requires Completed + matching amount +
   * matching tranId + BDT before the order is paid, exactly once. Any
   * mismatch on a completed payment goes to REVIEW_REQUIRED.
   */
  bkashAvailability() {
    try {
      const config = this.bkash.publicConfig();
      return { available: true, environment: config.isLive ? "live" : "sandbox" };
    } catch {
      return { available: false, environment: null };
    }
  }

  async initiateBkash(authorization: string | undefined, orderId: string) {
    const { sessionId, userId } = await resolveCustomerSession(this.prisma, authorization);
    await assertPhoneVerified(this.prisma, userId);
    const order = await this.prisma.order.findFirst({ where: { id: orderId, userId } });
    if (!order) throw new NotFoundException("Order not found.");
    if (order.paymentMethod !== "BKASH_MERCHANT") throw new BadRequestException("This order is not set up for bKash payment.");
    if (order.paymentStatus === "PAID") throw new BadRequestException("This order is already paid.");
    if (order.status === "CANCELLED") throw new BadRequestException("This order was cancelled.");
    if (order.totalPaisa <= 0n) throw new BadRequestException("This order has nothing to pay.");
    try {
      this.bkash.publicConfig();
    } catch (error) {
      this.unavailable(error);
    }
    const active = await this.prisma.paymentAttempt.findFirst({
      where: {
        orderId: order.id,
        provider: "BKASH",
        status: "INITIATED",
        bkashPaymentId: { not: null },
        amountPaisa: order.totalPaisa,
        createdAt: { gt: new Date(Date.now() - ATTEMPT_REUSE_WINDOW_MS) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (active?.bkashPaymentId) {
      await this.prisma.$transaction((tx) => lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" }));
      try {
        const config = this.bkash.publicConfig();
        return { attemptId: active.id, gatewayUrl: bkashGatewayUrl(config.baseURL, active.bkashPaymentId), paymentId: active.bkashPaymentId, amountPaisa: active.amountPaisa.toString(), currency: "BDT", replayed: true };
      } catch { /* fall through and open a fresh session */ }
    }
    const attempt = await this.prisma.$transaction(async (tx) => {
      await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
      return tx.paymentAttempt.create({
        data: { orderId: order.id, userId, provider: "BKASH", amountPaisa: order.totalPaisa, currency: "BDT", tranId: this.newTranId() },
      });
    });
    try {
      const created = await this.bkash.createPayment({ tranId: attempt.tranId, amountPaisa: attempt.amountPaisa });
      const updated = await this.prisma.$transaction(async (tx) => {
        await lockSessionForWrite(tx, sessionId, { role: "CUSTOMER" });
        return tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: { bkashPaymentId: created.paymentId, gatewayUrl: created.gatewayUrl },
        });
      });
      this.logger.log(`Initiated bKash attempt ${updated.id} for order ${order.id} (${paisaToBdt(attempt.amountPaisa)} BDT).`);
      return { attemptId: updated.id, gatewayUrl: created.gatewayUrl, paymentId: created.paymentId, amountPaisa: attempt.amountPaisa.toString(), currency: "BDT", replayed: false };
    } catch (error) {
      const message = error instanceof Error ? error.message : "bKash did not accept the payment.";
      await this.prisma.paymentAttempt
        .updateMany({ where: { id: attempt.id, status: "INITIATED" }, data: { status: "FAILED", failureReason: message.slice(0, 300) } })
        .catch(() => undefined);
      if (error instanceof UnauthorizedException) throw error;
      await this.recordIncidentBestEffort({
        code: "GATEWAY_UNAVAILABLE",
        title: "Payment initiation failed",
        message,
        category: FailureCategory.EXTERNAL_PROVIDER,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "PAYMENT_ATTEMPT",
        relatedEntityId: attempt.id,
        orderId: attempt.orderId,
        paymentId: attempt.id,
        provider: attempt.provider === "BKASH" ? "BKASH" : "SSLCOMMERZ",
        financialExposure: false,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      this.unavailable(error);
    }
  }

  async handleBkashCallback(paymentId: string, statusParam: string | undefined) {
    const pid = String(paymentId ?? "").trim();
    if (!pid) throw new BadRequestException("A bKash payment reference is required.");
    const attempt = await this.prisma.paymentAttempt.findFirst({ where: { bkashPaymentId: pid, provider: "BKASH" }, orderBy: { createdAt: "desc" } });
    if (!attempt) throw new NotFoundException("bKash payment not found.");
    const outcome = String(statusParam ?? "").trim().toLowerCase();
    if (attempt.status === "PAID") return { received: true, paid: true, duplicate: true, orderId: attempt.orderId, status: "PAID" as const };
    if (outcome === "failure" || outcome === "cancel") {
      const changed = await this.prisma.paymentAttempt.updateMany({
        where: { id: attempt.id, status: "INITIATED" },
        data: { status: outcome === "cancel" ? "CANCELLED" : "FAILED", failureReason: `bKash returned ${outcome}.` },
      });
      if (changed.count === 1 && !attempt.preOrderAdvance) await this.releaseUnpaidOrder(attempt.orderId, `BKASH_${outcome.toUpperCase()}`);
      return { received: true, orderId: attempt.orderId, status: outcome === "cancel" ? "CANCELLED" as const : "FAILED" as const };
    }
    let executed: Awaited<ReturnType<BkashClient["executePayment"]>>;
    try {
      executed = await this.bkash.executePayment(pid);
    } catch (error) {
      this.unavailable(error);
    }
    const completed = executed!.transactionStatus === "COMPLETED";
    const amountMatches = executed!.amountPaisa !== null && executed!.amountPaisa === attempt.amountPaisa;
    const tranMatches = executed!.merchantInvoiceNumber === attempt.tranId;
    const currencyMatches = executed!.currency === "BDT";
    if (!completed || !amountMatches || !tranMatches || !currencyMatches) {
      const reason = !completed
        ? `bKash payment status was ${executed!.transactionStatus || "unknown"}.`
        : !tranMatches
          ? "bKash invoice number did not match the stored attempt."
          : !currencyMatches
            ? "bKash currency was not BDT."
            : `bKash amount did not match the order amount ${paisaToBdt(attempt.amountPaisa)} BDT.`;
      await this.prisma.paymentAttempt.updateMany({
        where: { id: attempt.id, status: { notIn: ["PAID"] } },
        data: { status: "REVIEW_REQUIRED", bkashTrxId: executed!.trxId, failureReason: reason.slice(0, 300) },
      });
      await this.orderEvent(attempt.orderId, "PAYMENT_REVIEW_REQUIRED", "System", reason, { tranId: attempt.tranId, paymentId: pid });
      await this.recordIncidentBestEffort({
        code: "PAYMENT_VERIFICATION_FAILED",
        title: "bKash payment requires review",
        message: reason,
        category: FailureCategory.FINANCIAL,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "PAYMENT_ATTEMPT",
        relatedEntityId: attempt.id,
        orderId: attempt.orderId,
        paymentId: attempt.id,
        provider: "BKASH",
        financialExposure: true,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      this.logger.warn(`bKash attempt ${attempt.id} requires review: ${reason}`);
      return { received: true, orderId: attempt.orderId, rejected: true, status: "REVIEW_REQUIRED" as const };
    }
    return this.settleBkashAttempt(attempt, executed!.trxId);
  }

  private async settleBkashAttempt(attempt: { id: string; orderId: string; tranId: string; amountPaisa: bigint; preOrderAdvance: boolean }, trxId: string | null) {
    const outcome = await withSerializableRetry(this.prisma, async (tx) => {
      const marked = await tx.paymentAttempt.updateMany({
        where: { id: attempt.id, status: { in: ["INITIATED", "FAILED"] } },
        data: { status: "PAID", bkashTrxId: trxId, paidAt: new Date(), validatedAt: new Date(), failureReason: null },
      });
      if (marked.count !== 1) return { alreadyPaid: true };
      if (attempt.preOrderAdvance) {
        // Same ledger move as the SSLCommerz path. Without it a bKash advance
        // was marked PAID on the attempt but the reservation stayed unpaid.
        await this.applyPreOrderAdvance(tx, attempt, null);
        return { alreadyPaid: false, preOrder: true };
      }
      await claimOrderPaymentPaid(tx, attempt.orderId);
      await this.promotions.commit(tx, `PHYSICAL:${attempt.orderId}`);
      await tx.orderEvent.create({
        data: {
          orderId: attempt.orderId, actorRole: "SYSTEM", eventType: "PAYMENT_CONFIRMED",
          note: "bKash merchant payment executed and verified.",
          metadata: { tranId: attempt.tranId, bkashTrxId: trxId, amountPaisa: attempt.amountPaisa.toString(), provider: "BKASH" },
        },
      });
      await this.outbox.enqueue(
        { eventType: "PAYMENT_CONFIRMED", aggregateType: "ORDER", aggregateId: attempt.orderId, dedupeKey: `payment-confirmed:${attempt.orderId}`, payload: { orderId: attempt.orderId, attemptId: attempt.id, tranId: attempt.tranId, amountPaisa: attempt.amountPaisa.toString(), currency: "BDT", provider: "BKASH" } },
        tx,
      );
      return { alreadyPaid: false };
    });
    if (!outcome.alreadyPaid) this.logger.log(`bKash attempt ${attempt.id} executed and order ${attempt.orderId} marked PAID.`);
    return { received: true, orderId: attempt.orderId, paid: true, status: "PAID" as const };
  }

  /**
   * Admin-only provider check for one attempt. The provider answer is the
   * source of truth, but a mismatch still goes to REVIEW_REQUIRED: this only
   * reports, it never marks an order paid behind the IPN's back.
   */
  async reconcileAttempt(authorization: string | undefined, attemptId: string) {
    const ctx = await this.paymentAdminContext(authorization);
    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt) throw new NotFoundException("Payment attempt not found.");
    if (attempt.provider === "BKASH") {
      if (!attempt.bkashPaymentId) throw new BadRequestException("This bKash attempt has no payment reference to query.");
      let queried: Awaited<ReturnType<BkashClient["queryPayment"]>>;
      try {
        queried = await this.bkash.queryPayment(attempt.bkashPaymentId);
      } catch (error) {
        this.unavailable(error);
      }
      const providerPaid = queried!.transactionStatus === "COMPLETED";
      const amountMatches = queried!.amountPaisa !== null && queried!.amountPaisa === attempt.amountPaisa;
      const tranMatches = queried!.merchantInvoiceNumber === attempt.tranId;
      const needsReview = providerPaid && (!amountMatches || !tranMatches || queried!.currency !== "BDT");
      if (needsReview && attempt.status !== "PAID") {
        await this.prisma.$transaction(async (tx) => {
          await lockAdminSessionForWrite(tx, ctx.sessionId, ADMIN_PERMISSIONS.PAYMENTS_MANAGE);
          await tx.paymentAttempt.updateMany({ where: { id: attempt.id, status: { notIn: ["PAID"] } }, data: { status: "REVIEW_REQUIRED", failureReason: "Provider reconciliation needs human review.".slice(0, 300) } });
        });
      }
      return { attemptId: attempt.id, provider: "BKASH", tranId: attempt.tranId, localStatus: attempt.status, providerStatus: queried!.transactionStatus, providerPaid, amountMatches, currencyMatches: queried!.currency === "BDT", tranMatches, bankTranId: queried!.trxId, needsReview };
    }
    let queried: Awaited<ReturnType<SslCommerzClient["transactionQueryByTransactionId"]>>;
    try {
      queried = attempt.sessionKey
        ? await this.client.transactionQueryBySessionId(attempt.sessionKey)
        : await this.client.transactionQueryByTransactionId(attempt.tranId);
    } catch (error) {
      this.unavailable(error);
    }
    const amountMatches = queried!.amountPaisa !== null && queried!.amountPaisa === attempt.amountPaisa;
    const tranMatches = queried!.tranId === attempt.tranId;
    const providerPaid = ["VALID", "VALIDATED"].includes(queried!.status);
    const risk = queried!.riskLevel === 1;
    const needsReview = providerPaid && (!amountMatches || !tranMatches || risk || queried!.currency !== "BDT");
    if (needsReview && attempt.status !== "PAID") {
      await this.prisma.$transaction(async (tx) => {
        await lockAdminSessionForWrite(tx, ctx.sessionId, ADMIN_PERMISSIONS.PAYMENTS_MANAGE);
        await tx.paymentAttempt.updateMany({
          where: { id: attempt.id, status: { notIn: ["PAID"] } },
          data: {
            status: "REVIEW_REQUIRED",
            failureReason: "Provider reconciliation needs human review.".slice(0, 300),
          },
        });
      });
    }
    return {
      attemptId: attempt.id,
      provider: "SSLCOMMERZ",
      tranId: attempt.tranId,
      localStatus: attempt.status,
      providerStatus: queried!.status,
      providerPaid,
      amountMatches,
      currencyMatches: queried!.currency === "BDT",
      tranMatches,
      bankTranId: queried!.bankTranId,
      needsReview,
    };
  }

  /** Admin-only check of one gateway refund by its provider reference. */
  async refundStatus(authorization: string | undefined, refundRefId: string) {
    await this.paymentAdminContext(authorization);
    const reference = String(refundRefId ?? "").trim();
    if (!reference || reference.length > 64) throw new BadRequestException("A refund reference is required.");
    let queried: Awaited<ReturnType<SslCommerzClient["refundQuery"]>>;
    try {
      queried = await this.client.refundQuery(reference);
    } catch (error) {
      this.unavailable(error);
    }
    return {
      refundRefId: queried!.refundRefId,
      status: queried!.status,
      refundStatus: queried!.refundStatus,
      amountPaisa: queried!.amountPaisa?.toString() ?? null,
      bankTranId: queried!.bankTranId,
    };
  }

  /** Admin-only check of one bKash refund by wallet trx ID and payment ID. */
  async bkashRefundStatus(authorization: string | undefined, trxId: string, paymentId: string) {
    await this.paymentAdminContext(authorization);
    const trx = String(trxId ?? "").trim();
    const payment = String(paymentId ?? "").trim();
    if (!trx || !payment) throw new BadRequestException("A transaction ID and a payment ID are required.");
    let queried: Awaited<ReturnType<BkashClient["refundStatus"]>>;
    try {
      queried = await this.bkash.refundStatus(trx, payment);
    } catch (error) {
      this.unavailable(error);
    }
    return { trxId: trx, paymentId: payment, status: queried!.transactionStatus, amountPaisa: queried!.amountPaisa?.toString() ?? null, currency: queried!.currency };
  }

  /** Admin-only search of one bKash wallet transaction (reconcile by trx ID). */
  async bkashSearchTransaction(authorization: string | undefined, trxId: string) {
    await this.paymentAdminContext(authorization);
    const trx = String(trxId ?? "").trim();
    if (!trx) throw new BadRequestException("A transaction ID is required.");
    let queried: Awaited<ReturnType<BkashClient["searchTransaction"]>>;
    try {
      queried = await this.bkash.searchTransaction(trx);
    } catch (error) {
      this.unavailable(error);
    }
    return { trxId: queried!.trxId, status: queried!.transactionStatus, amountPaisa: queried!.amountPaisa?.toString() ?? null, currency: queried!.currency };
  }

  /** Authoritative payment state for the checkout result pages. */
  async statusForOrder(authorization: string | undefined, orderId: string) {
    const userId = await resolveCustomerId(this.prisma, authorization);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      select: { id: true, status: true, paymentMethod: true, paymentStatus: true, totalPaisa: true },
    });
    if (!order) throw new NotFoundException("Order not found.");
    const attempt = await this.prisma.paymentAttempt.findFirst({
      where: { orderId },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, amountPaisa: true, currency: true, createdAt: true, paidAt: true, failureReason: true },
    });
    return {
      order: {
        id: order.id,
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        totalPaisa: order.totalPaisa.toString(),
      },
      payment: attempt
        ? {
            attemptId: attempt.id,
            status: attempt.status,
            amountPaisa: attempt.amountPaisa.toString(),
            currency: attempt.currency,
            createdAt: attempt.createdAt,
            paidAt: attempt.paidAt,
            failureReason: attempt.status === "REVIEW_REQUIRED" ? "This payment is under review." : null,
          }
        : null,
    };
  }

  /**
   * Pure arithmetic for one validated online advance. Exported for tests:
   * a wrong result here silently loses the customer's money.
   */
  static advanceSettlement(input: {
    amountPaisa: bigint;
    paidPaisa: bigint;
    advanceDuePaisa: bigint;
    unitPricePaisa: bigint;
    quantity: number;
  }): { paidPaisa: bigint; outstandingPaisa: bigint; advanceCleared: boolean; paymentStatus: "PAID" | "PARTIALLY_PAID" } {
    const paidPaisa = input.paidPaisa + input.amountPaisa;
    const total = input.unitPricePaisa * BigInt(input.quantity);
    const outstandingPaisa = total > paidPaisa ? total - paidPaisa : 0n;
    const advanceCleared = input.advanceDuePaisa <= paidPaisa;
    return {
      paidPaisa,
      outstandingPaisa,
      advanceCleared,
      paymentStatus: advanceCleared ? "PAID" : "PARTIALLY_PAID",
    };
  }

  /**
   * Record a validated online pre-order advance in one transaction: the
   * reservation total, the delivery order's cash balance and an append-only
   * payment row. Both providers call this, and a retry of the same attempt
   * cannot add the amount twice.
   */
  private async applyPreOrderAdvance(
    tx: Prisma.TransactionClient,
    attempt: { orderId: string; tranId: string; amountPaisa: bigint },
    bankTranId: string | null,
  ): Promise<boolean> {
    const reservation = await tx.preOrderReservation.findFirst({
      where: { orderId: attempt.orderId },
      select: {
        id: true, campaignId: true, quantity: true, unitPricePaisa: true,
        advanceDuePaisa: true, paidPaisa: true, orderId: true, reservationCode: true,
      },
    });
    if (!reservation) return false;
    // The attempt-level guard already ran, but a manual/duplicate path must
    // also never write the same advance twice.
    const already = await tx.preOrderPayment.findFirst({
      where: { reservationId: reservation.id, reference: attempt.tranId },
      select: { id: true },
    });
    if (already) return true;

    const settlement = PaymentsService.advanceSettlement({
      amountPaisa: attempt.amountPaisa,
      paidPaisa: reservation.paidPaisa,
      advanceDuePaisa: reservation.advanceDuePaisa,
      unitPricePaisa: reservation.unitPricePaisa,
      quantity: reservation.quantity,
    });
    await tx.preOrderReservation.update({
      where: { id: reservation.id },
      data: { paidPaisa: settlement.paidPaisa, paymentStatus: settlement.paymentStatus },
    });
    await tx.preOrderPayment.create({
      data: {
        reservationId: reservation.id,
        amountPaisa: attempt.amountPaisa,
        method: "GATEWAY",
        reference: attempt.tranId,
        status: "PAID",
        gatewayTranId: attempt.tranId,
        gatewayBankTranId: bankTranId,
        recordedByRole: "GATEWAY",
      },
    });
    if (reservation.orderId) {
      // The advance order must not take the paid status if it was
      // cancelled in the meantime.
      await tx.order.updateMany({
        where: { id: reservation.orderId, status: { not: "CANCELLED" } },
        data: {
          // The rest is collected as cash at the door.
          paymentStatus: settlement.outstandingPaisa === 0n ? "PAID" : "PARTIALLY_PAID",
          codDuePaisa: settlement.outstandingPaisa,
        },
      });
    }
    await tx.preOrderEvent.create({
      data: {
        campaignId: reservation.campaignId,
        reservationId: reservation.id,
        actorRole: "GATEWAY",
        action: "ADVANCE_PAID_ONLINE",
        summary: `Online advance received for ${reservation.reservationCode}. ${settlement.outstandingPaisa === 0n ? "Fully paid." : "The balance is cash on delivery."}`,
      },
    });
    return true;
  }

  /**
   * Cancel online orders (SSLCommerz / bKash merchant) that never got paid.
   * Without this sweep an abandoned hosted checkout holds the reserved stock
   * and coupon forever: the IPN for a payment that never happened never comes.
   * A PAID attempt is never selected, so a validated payment is safe even when
   * its IPN is slow.
   */
  async expireAbandonedOnlineOrders(windowMinutes: number, limit = 50): Promise<number> {
    const cutoff = new Date(Date.now() - windowMinutes * 60 * 1000);
    const stale = await this.prisma.order.findMany({
      where: {
        paymentMethod: { in: ["SSLCOMMERZ", "BKASH_MERCHANT"] },
        paymentStatus: "UNPAID",
        status: "PENDING_SELLER_ACCEPTANCE",
        createdAt: { lte: cutoff },
        paymentAttempts: { none: { status: "PAID" } },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
      take: limit,
    });
    let expired = 0;
    for (const row of stale) {
      const cancelled = await this.releaseUnpaidOrder(row.id, "ONLINE_PAYMENT_EXPIRED");
      if (!cancelled) continue;
      await this.prisma.paymentAttempt.updateMany({
        where: { orderId: row.id, status: "INITIATED" },
        data: { status: "EXPIRED", failureReason: `No payment arrived within ${windowMinutes} minutes.` },
      });
      expired += 1;
    }
    return expired;
  }

  private async markNotification(
    id: string,
    state: "PROCESSED" | "IGNORED" | "FAILED",
    failure: string | null,
    attemptId?: string,
  ): Promise<void> {
    await this.prisma.paymentNotification.updateMany({
      where: { id },
      data: { state, failure, processedAt: new Date(), ...(attemptId ? { attemptId } : {}) },
    });
  }

  private async orderEvent(
    orderId: string,
    eventType: string,
    actorRole: string,
    note: string,
    metadata: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.prisma.orderEvent
      .create({ data: { orderId, actorRole, eventType, note: note.slice(0, 500), metadata } })
      .catch(() => undefined);
  }

  private async paymentAdminContext(authorization?: string) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.PAYMENTS_MANAGE);
    return { userId: actor.id, sessionId: actor.sessionId };
  }

  /** Payments flagged for review, with the order and buyer context an admin needs. */
  async listReviewQueue(authorization?: string) {
    await this.paymentAdminContext(authorization);
    const attempts = await this.prisma.paymentAttempt.findMany({
      where: { status: "REVIEW_REQUIRED" },
      orderBy: { createdAt: "asc" },
      take: 100,
      include: {
        order: { select: { id: true, status: true, paymentStatus: true, paymentMethod: true, totalPaisa: true, loyaltyPointsSpent: true } },
        user: { select: { id: true, name: true, phone: true, email: true } },
      },
    });
    return {
      attempts: attempts.map((a) => ({
        id: a.id,
        orderId: a.orderId,
        tranId: a.tranId,
        amountPaisa: a.amountPaisa.toString(),
        currency: a.currency,
        provider: a.provider,
        riskLevel: a.riskLevel,
        failureReason: a.failureReason,
        cardBrand: a.cardBrand,
        preOrderAdvance: a.preOrderAdvance,
        createdAt: a.createdAt.toISOString(),
        updatedAt: a.updatedAt.toISOString(),
        order: { ...a.order, totalPaisa: a.order.totalPaisa.toString() },
        customer: a.user,
      })),
    };
  }

  /**
   * Resolve one REVIEW_REQUIRED attempt.
   * APPROVE_PAID: the admin verified the money arrived (against the provider
   *   dashboard / bank tran id) and the order moves to PAID in the same
   *   transaction as the promo commit, loyalty spend and the audit row.
   * REJECT_RELEASE: the payment is refused, so the unpaid order is cancelled
   *   and its reserved stock and coupon are released exactly once.
   * A second call on the same attempt is a conflict, not a silent replay.
   */
  async resolveReview(
    authorization: string | undefined,
    attemptId: string,
    input: { action: "APPROVE_PAID" | "REJECT_RELEASE"; note?: string },
  ) {
    const actor = await this.paymentAdminContext(authorization);
    const action = input.action;
    if (action !== "APPROVE_PAID" && action !== "REJECT_RELEASE") {
      throw new BadRequestException("Choose APPROVE_PAID or REJECT_RELEASE.");
    }
    const note = String(input.note ?? "").trim();
    if (note.length > 500) throw new BadRequestException("Review note must be 500 characters or fewer.");

    return withSerializableRetry(this.prisma, async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PAYMENTS_MANAGE);
      const attempt = await tx.paymentAttempt.findUnique({
        where: { id: attemptId },
        include: { order: { select: { id: true, userId: true, status: true, paymentStatus: true, totalPaisa: true, loyaltyPointsSpent: true } } },
      });
      if (!attempt) throw new NotFoundException("Payment attempt not found.");
      if (attempt.status !== "REVIEW_REQUIRED") {
        throw new ConflictException("This payment is no longer awaiting review.");
      }

      if (action === "APPROVE_PAID") {
        const marked = await tx.paymentAttempt.updateMany({
          where: { id: attemptId, status: "REVIEW_REQUIRED" },
          data: { status: "PAID", paidAt: new Date(), validatedAt: new Date(), failureReason: note ? `Approved by admin: ${note}`.slice(0, 300) : null },
        });
        if (marked.count !== 1) throw new ConflictException("This payment is no longer awaiting review.");
        if (!attempt.preOrderAdvance) {
          await claimOrderPaymentPaid(tx, attempt.orderId);
          await this.promotions.commit(tx, `PHYSICAL:${attempt.orderId}`);
          await tx.orderEvent.create({
            data: {
              orderId: attempt.orderId, actorUserId: actor.userId, actorRole: "ADMIN",
              eventType: "PAYMENT_REVIEW_APPROVED",
              note: note || "Admin verified the payment and marked the order paid.",
              metadata: { attemptId, tranId: attempt.tranId, amountPaisa: attempt.amountPaisa.toString() },
            },
          });
          await this.outbox.enqueue(
            {
              eventType: "PAYMENT_CONFIRMED", aggregateType: "ORDER", aggregateId: attempt.orderId,
              dedupeKey: `payment-confirmed:${attempt.orderId}`,
              payload: { orderId: attempt.orderId, attemptId, tranId: attempt.tranId, amountPaisa: attempt.amountPaisa.toString(), currency: "BDT", viaReview: true },
            },
            tx,
          );
        }
        await tx.adminAuditLog.create({
          data: {
            actorUserId: actor.userId, action: "PAYMENT_REVIEW_APPROVE_PAID", targetType: "PAYMENT_ATTEMPT", targetId: attemptId,
            metadata: { orderId: attempt.orderId, tranId: attempt.tranId, amountPaisa: attempt.amountPaisa.toString(), noteProvided: Boolean(note) },
          },
        });
        return { attemptId, status: "PAID", message: "Payment approved and the order is marked paid." };
      }

      // REJECT_RELEASE
      const marked = await tx.paymentAttempt.updateMany({
        where: { id: attemptId, status: "REVIEW_REQUIRED" },
        data: { status: "CANCELLED", failureReason: note ? `Rejected by admin: ${note}`.slice(0, 300) : "Rejected by admin review." },
      });
      if (marked.count !== 1) throw new ConflictException("This payment is no longer awaiting review.");
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId, action: "PAYMENT_REVIEW_REJECT_RELEASE", targetType: "PAYMENT_ATTEMPT", targetId: attemptId,
          metadata: { orderId: attempt.orderId, tranId: attempt.tranId, noteProvided: Boolean(note) },
        },
      });
      if (!attempt.preOrderAdvance) {
        // Release the unpaid order (stock + coupon + loyalty spend) exactly once.
        await this.releaseUnpaidOrderTx(tx, attempt.orderId, "PAYMENT_REVIEW_REJECTED", actor.userId, note);
      }
      return { attemptId, status: "CANCELLED", message: "Payment rejected. The unpaid order was cancelled and its stock released." };
    });
  }

  /** Transaction-scoped twin of releaseUnpaidOrder for admin review resolution. */
  private async releaseUnpaidOrderTx(
    tx: Parameters<typeof withSerializableRetry>[1] extends (t: infer T) => unknown ? T : never,
    orderId: string,
    reason: string,
    actorUserId: string,
    note: string,
  ): Promise<boolean> {
    const order = await (tx as never as { order: { findUnique: (a: unknown) => Promise<unknown> } }).order.findUnique({
      where: { id: orderId },
      include: { sellerOrders: { include: { items: true } } },
    }) as { id: string; userId: string; paymentStatus: string; status: string; loyaltyPointsSpent: number; sellerOrders: Array<{ id: string; items: Array<Parameters<typeof restoreOrderItemStock>[1]> }> } | null;
    if (!order || order.paymentStatus === "PAID" || order.status !== "PENDING_SELLER_ACCEPTANCE") return false;
    const client = tx as never as {
      order: { updateMany: (a: unknown) => Promise<unknown> };
      sellerOrder: { updateMany: (a: unknown) => Promise<unknown> };
      orderEvent: { create: (a: unknown) => Promise<unknown> };
    };
    for (const sellerOrder of order.sellerOrders) {
      for (const item of sellerOrder.items) await restoreOrderItemStock(tx as never, item as never);
    }
    const claimedSellerOrders = (await client.sellerOrder.updateMany({ where: { orderId, status: "PENDING_ACCEPTANCE" }, data: { status: "CANCELLED" } })) as { count: number };
    if (claimedSellerOrders.count !== order.sellerOrders.length) throw new ConflictException("Seller order state changed while cancelling.");
    const claimedOrder = (await client.order.updateMany({ where: { id: orderId, status: "PENDING_SELLER_ACCEPTANCE" }, data: { status: "CANCELLED" } })) as { count: number };
    if (claimedOrder.count !== 1) throw new ConflictException("Order state changed while cancelling.");
    await this.promotions.release(tx as never, `PHYSICAL:${orderId}`, { reason });
    if (order.loyaltyPointsSpent > 0) {
      await this.loyalty.refundSpend(tx as never, order.userId, orderId, order.loyaltyPointsSpent);
    }
    await client.orderEvent.create({
      data: {
        orderId, actorUserId, actorRole: "ADMIN", eventType: "ORDER_CANCELLED_UNPAID",
        note: note ? `Payment rejected in review. ${note}` : "The payment did not complete review, so the order was cancelled and its stock released.",
        metadata: { reason },
      },
    });
    return true;
  }

  /**
   * Cancel an unpaid online order and put its reserved stock back exactly once.
   * A paid order is never touched, and an order a seller already accepted is
   * left to the existing operational flow.
   */
  private async releaseUnpaidOrder(orderId: string, reason: string): Promise<boolean> {
    try {
      return await withSerializableRetry(this.prisma, async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: orderId },
          include: { sellerOrders: { include: { items: true } } },
        });
        if (!order || order.paymentStatus === "PAID" || order.status !== "PENDING_SELLER_ACCEPTANCE") return false;
        for (const sellerOrder of order.sellerOrders) {
          for (const item of sellerOrder.items) await restoreOrderItemStock(tx, item);
        }
        const claimedSellerOrders = await tx.sellerOrder.updateMany({
          where: { orderId, status: "PENDING_ACCEPTANCE" },
          data: { status: "CANCELLED" },
        });
        if (claimedSellerOrders.count !== order.sellerOrders.length) throw new ConflictException("Seller order state changed while cancelling.");
        const claimedOrder = await tx.order.updateMany({
          where: { id: orderId, status: "PENDING_SELLER_ACCEPTANCE" },
          data: { status: "CANCELLED" },
        });
        if (claimedOrder.count !== 1) throw new ConflictException("Order state changed while cancelling.");
        await this.promotions.release(tx, `PHYSICAL:${orderId}`, { reason });
        if ((order as { loyaltyPointsSpent?: number }).loyaltyPointsSpent) {
          await this.loyalty.refundSpend(tx, order.userId, orderId, (order as { loyaltyPointsSpent: number }).loyaltyPointsSpent);
        }
        await tx.orderEvent.create({
          data: {
            orderId,
            actorRole: "SYSTEM",
            eventType: "ORDER_CANCELLED_UNPAID",
            note: "The online payment did not complete, so the order was cancelled and its stock released.",
            metadata: { reason },
          },
        });
        return true;
      });
    } catch (error) {
      this.logger.error(`Failed to release unpaid order ${orderId}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }
}

