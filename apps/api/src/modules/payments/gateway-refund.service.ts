import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { IncidentService } from "../incidents/incident.service";
import { RecoveryService } from "../recovery/recovery.service";
import { FailureCategory, FailureSeverity, RecoveryPolicy } from "../../common/failure-classification";
import { BkashClient, BkashError } from "./bkash.client";
import { SslCommerzClient, SslCommerzError } from "./sslcommerz.client";
import {
  lockAdminSessionForWrite,
  recheckAdminSessionForWrite,
  type AdminSessionGuard,
} from "../customers/customer-session";

/**
 * Central refund ledger for the two gateway providers.
 *
 * Identity stays separate per method:
 * - SSLCommerz refunds by validated bank transaction id, with our stable
 *   `refe_id` as the idempotency reference. Completion is only believed
 *   after `refundQuery` says SUCCESS (or processing).
 * - bKash merchant refunds by payment ID + wallet trx ID, with our stable
 *   sku as the reference. Completion is only believed after `refundStatus`
 *   says Completed (or a fresh refundTransaction answer says Completed).
 *
 * Money rules live in one place so no caller can break them:
 * - amounts are integer paisa taken from the caller, never from the browser;
 * - a refund never exceeds what the paid attempt can still return;
 * - exactly one GatewayRefund row per client reference — a retry reuses the
 *   row, the reference and (for SSLCommerz) the provider refund id;
 * - a provider timeout on a refund call is read back with the provider's
 *   own status query before anybody decides again. A timeout is never a
 *   second refund.
 */

type AttemptRow = {
  id: string;
  orderId: string;
  provider: string;
  status: string;
  amountPaisa: bigint;
  currency: string;
  bankTranId: string | null;
  bkashPaymentId: string | null;
  bkashTrxId: string | null;
  preOrderAdvance: boolean;
};

export type GatewayRefundOutcome =
  | { status: "COMPLETED"; refund: GatewayRefundRow; providerRefundId: string | null }
  | { status: "ACCEPTED"; refund: GatewayRefundRow; providerRefundId: string | null }
  | { status: "REVIEW_REQUIRED"; refund: GatewayRefundRow; message: string }
  | { status: "FAILED"; refund: GatewayRefundRow | null; message: string }
  | { status: "NOT_ELIGIBLE"; reason: string };

export type GatewayRefundRow = {
  id: string;
  orderId: string;
  reservationId: string | null;
  returnRequestId: string | null;
  attemptId: string;
  provider: string;
  status: string;
  amountPaisa: bigint;
  clientReference: string;
  providerRefundId: string | null;
};

@Injectable()
export class GatewayRefundService {
  private readonly logger = new Logger(GatewayRefundService.name);

  private async recordIncidentBestEffort(input: Parameters<IncidentService["record"]>[0]): Promise<void> {
    if (!this.incidents) return;
    try {
      await this.incidents.record(input);
    } catch (error) {
      this.logger.error(
        `Could not record refund incident: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly sslcommerz: SslCommerzClient,
    private readonly bkash: BkashClient,
    @Optional() private readonly incidents?: IncidentService,
    @Optional() private readonly recovery?: RecoveryService,
  ) {}

  private async enqueueRefundVerification(refundId: string | null | undefined): Promise<void> {
    if (!this.recovery || !refundId) return;
    try {
      await this.recovery.enqueue({
        jobKey: `refund-verify:${refundId}`,
        operation: "REFUND_VERIFY",
        relatedEntityType: "GATEWAY_REFUND",
        relatedEntityId: refundId,
      });
    } catch (error) {
      this.logger.error(`Could not enqueue refund verification: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private clientRef(kind: "return" | "preorder", id: string): string {
    const clean = id.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(-24);
    return kind === "return" ? `ANANRET${clean}` : `ANANPRE${clean}`;
  }

  private async attemptForOrder(orderId: string): Promise<AttemptRow | null> {
    const attempt = await this.prisma.paymentAttempt.findFirst({
      where: { orderId, status: "PAID" },
      orderBy: { paidAt: "desc" },
      select: {
        id: true, orderId: true, provider: true, status: true, amountPaisa: true,
        currency: true, bankTranId: true, bkashPaymentId: true, bkashTrxId: true,
        preOrderAdvance: true,
      },
    });
    return (attempt as AttemptRow | null) ?? null;
  }

  async customerRefundStatusForOrder(orderId: string, userId: string) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, userId }, select: { id: true } });
    if (!order) return null;
    const row = await this.prisma.gatewayRefund.findFirst({
      where: { orderId },
      orderBy: { createdAt: "desc" },
    });
    if (!row) return null;
    return {
      status: row.status,
      provider: row.provider,
      amountPaisa: row.amountPaisa.toString(),
      createdAt: row.createdAt.toISOString(),
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
      returnRequestId: row.returnRequestId,
    };
  }

  async verifyStuckRefundForAdmin(refundId: string, guard?: AdminSessionGuard) {
    return this.verifyStuckRefund(refundId, guard);
  }

  async markVerifiedCompletedForAdmin(refundId: string, note: string, guard?: AdminSessionGuard) {
    return this.markVerifiedCompleted(refundId, note, guard);
  }

  /** Money left to refund on one paid attempt (completed + accepted rows). */
  private async reservedPaisa(attemptId: string, excludeRefundId?: string): Promise<bigint> {
    const rows = await this.prisma.gatewayRefund.findMany({
      where: {
        attemptId,
        status: { in: ["INITIATED", "ACCEPTED", "COMPLETED"] },
        ...(excludeRefundId ? { id: { not: excludeRefundId } } : {}),
      },
      select: { amountPaisa: true },
    });
    return rows.reduce((sum: bigint, row: { amountPaisa: bigint }) => sum + row.amountPaisa, 0n);
  }

  /**
   * Eligibility answer for the admin screens. `NOT_PAID_ONLINE` means the
   * money never reached a gateway (COD, personal MFS, wallet), so the admin
   * keeps the manual path. `REVIEW_REQUIRED` means provider proof is missing.
   */
  async eligibilityForOrder(orderId: string) {
    const attempt = await this.attemptForOrder(orderId);
    if (!attempt) return { eligible: false, reason: "NOT_PAID_ONLINE" as const, provider: null };
    if (attempt.currency !== "BDT") return { eligible: false, reason: "REVIEW_REQUIRED" as const, provider: attempt.provider };
    if (attempt.provider === "SSLCOMMERZ" && !attempt.bankTranId) {
      return { eligible: false, reason: "REVIEW_REQUIRED" as const, provider: "SSLCOMMERZ" };
    }
    if (attempt.provider === "BKASH" && (!attempt.bkashPaymentId || !attempt.bkashTrxId)) {
      return { eligible: false, reason: "REVIEW_REQUIRED" as const, provider: "BKASH" };
    }
    const reserved = await this.reservedPaisa(attempt.id);
    return {
      eligible: reserved < attempt.amountPaisa,
      reason: reserved >= attempt.amountPaisa ? "ALREADY_REFUNDED" as const : "ELIGIBLE" as const,
      provider: attempt.provider,
      attemptId: attempt.id,
      paidPaisa: attempt.amountPaisa.toString(),
      alreadyReservedPaisa: reserved.toString(),
    };
  }

  /** Eligibility for one pre-order reservation refund. */
  async eligibilityForReservation(reservationId: string) {
    const payment = await this.prisma.preOrderPayment.findFirst({
      where: { reservationId, method: "GATEWAY", status: "PAID" },
      orderBy: { createdAt: "desc" },
      select: { gatewayTranId: true, gatewayBankTranId: true, amountPaisa: true, refundedPaisa: true },
    });
    if (!payment) return { eligible: false, reason: "NOT_PAID_ONLINE" as const, provider: null };
    if (!payment.gatewayBankTranId) return { eligible: false, reason: "REVIEW_REQUIRED" as const, provider: "SSLCOMMERZ" };
    return {
      eligible: true,
      reason: "ELIGIBLE" as const,
      provider: "SSLCOMMERZ",
      gatewayTranId: payment.gatewayTranId,
      bankTranId: payment.gatewayBankTranId,
      paidPaisa: payment.amountPaisa.toString(),
      alreadyRefundedPaisa: (payment.refundedPaisa ?? 0n).toString(),
    };
  }

  private async getOrCreateRefund(input: {
    orderId: string;
    reservationId?: string | null;
    returnRequestId?: string | null;
    attemptId: string;
    provider: "SSLCOMMERZ" | "BKASH";
    amountPaisa: bigint;
    clientReference: string;
    requestedByUserId: string;
    guard?: AdminSessionGuard;
  }): Promise<GatewayRefundRow> {
    const existing = await this.prisma.gatewayRefund.findUnique({
      where: { clientReference: input.clientReference },
    });
    if (existing) {
      if (existing.attemptId !== input.attemptId) {
        throw new ConflictException("This refund reference already belongs to another payment.");
      }
      if (existing.amountPaisa !== input.amountPaisa) {
        throw new ConflictException("This refund was already opened for a different amount. Use a partial refund from the return screen instead.");
      }
      return existing as GatewayRefundRow;
    }
    try {
      const create = (client: typeof this.prisma) => client.gatewayRefund.create({
        data: {
          orderId: input.orderId,
          reservationId: input.reservationId ?? null,
          returnRequestId: input.returnRequestId ?? null,
          attemptId: input.attemptId,
          provider: input.provider,
          amountPaisa: input.amountPaisa,
          clientReference: input.clientReference,
          requestedByUserId: input.requestedByUserId,
        },
      });
      const row = input.guard
        ? await this.prisma.$transaction(async (tx) => {
            await lockAdminSessionForWrite(tx, input.guard!.sessionId, ...(input.guard!.permissions ?? []));
            return create(tx as never);
          })
        : await create(this.prisma);
      return row as GatewayRefundRow;
    } catch (error) {
      // A concurrent retry created the row first; reuse it, never double-send.
      if (typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002") {
        const row = await this.prisma.gatewayRefund.findUnique({ where: { clientReference: input.clientReference } });
        if (row) return row as GatewayRefundRow;
      }
      throw error;
    }
  }

  private async setStatus(
    id: string,
    status: string,
    extra: { providerRefundId?: string | null; failureReason?: string | null; verified?: boolean } = {},
    guard?: AdminSessionGuard,
  ) {
    const write = (client: typeof this.prisma) => client.gatewayRefund.updateMany({
      where: { id },
      data: {
        status: status as never,
        ...(extra.providerRefundId !== undefined ? { providerRefundId: extra.providerRefundId } : {}),
        ...(extra.failureReason !== undefined ? { failureReason: extra.failureReason } : {}),
        ...(extra.verified ? { verifiedAt: new Date() } : {}),
      },
    });
    if (!guard) {
      await write(this.prisma);
      return;
    }
    // The status write and the actor re-check commit together: a session
    // revoked (or permission removed) after the upfront check cannot move
    // the refund ledger. System/recovery callers pass no guard.
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, guard.sessionId, ...(guard.permissions ?? []));
      await write(tx as never);
    });
  }

  /**
   * Refund one normal order through its own provider. Called by the admin
   * return flow BEFORE the return is marked refunded: only a COMPLETED or
   * ACCEPTED outcome lets the caller proceed; FAILED/REVIEW outcomes stop
   * the flow so the return never claims money was sent when it was not.
   */
  async refundOrder(input: {
    orderId: string;
    returnRequestId: string;
    amountPaisa: bigint;
    requestedByUserId: string;
    guard?: AdminSessionGuard;
  }): Promise<GatewayRefundOutcome> {
    if (input.amountPaisa <= 0n) throw new BadRequestException("A refund needs a positive amount.");
    const attempt = await this.attemptForOrder(input.orderId);
    if (!attempt || attempt.preOrderAdvance) return { status: "NOT_ELIGIBLE", reason: "NOT_PAID_ONLINE" };
    if (attempt.currency !== "BDT") return { status: "NOT_ELIGIBLE", reason: "REVIEW_REQUIRED" };

    const clientReference = this.clientRef("return", input.returnRequestId);
    const refund = await this.getOrCreateRefund({
      orderId: input.orderId,
      returnRequestId: input.returnRequestId,
      attemptId: attempt.id,
      provider: attempt.provider === "BKASH" ? "BKASH" : "SSLCOMMERZ",
      amountPaisa: input.amountPaisa,
      clientReference,
      requestedByUserId: input.requestedByUserId,
      guard: input.guard,
    });
    if (refund.status === "COMPLETED") {
      return { status: "COMPLETED", refund, providerRefundId: refund.providerRefundId };
    }
    if (refund.status === "REVIEW_REQUIRED") {
      await this.recordIncidentBestEffort({
        code: "REFUND_FAILED",
        title: "Gateway refund needs review",
        message: "This refund needs review before it can be sent again.",
        category: FailureCategory.FINANCIAL,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "GATEWAY_REFUND",
        relatedEntityId: refund.id,
        orderId: input.orderId,
        paymentId: attempt.id,
        provider: attempt.provider === "BKASH" ? "BKASH" : "SSLCOMMERZ",
        financialExposure: true,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      await this.enqueueRefundVerification(refund.id);
      return { status: "REVIEW_REQUIRED", refund, message: "This refund needs review before it can be sent again." };
    }
    // One return row = one refund amount. A changed amount on the same
    // return is a conflict, handled inside getOrCreateRefund.

    const reserved = await this.reservedPaisa(attempt.id, refund.id);
    if (reserved + input.amountPaisa > attempt.amountPaisa) {
      await this.setStatus(refund.id, "FAILED", { failureReason: "Refund exceeds what this payment can still return." }, input.guard);
      await this.recordIncidentBestEffort({
        code: "REFUND_FAILED",
        title: "Gateway refund exceeded available amount",
        message: "Refund exceeds what this payment can still return.",
        category: FailureCategory.FINANCIAL,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "GATEWAY_REFUND",
        relatedEntityId: refund.id,
        orderId: input.orderId,
        paymentId: attempt.id,
        provider: attempt.provider === "BKASH" ? "BKASH" : "SSLCOMMERZ",
        financialExposure: true,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      return { status: "FAILED", refund, message: "Refund exceeds what this payment can still return." };
    }

    // The provider send cannot share the database transaction, so re-check
    // the actor immediately before it; the ledger writes stay guarded.
    if (input.guard) await recheckAdminSessionForWrite(this.prisma, input.guard.sessionId, ...(input.guard.permissions ?? []));
    const outcome = attempt.provider === "BKASH"
      ? await this.sendBkashRefund(attempt, refund, input.returnRequestId, input.guard)
      : await this.sendSslRefund(attempt, refund, `Return ${input.returnRequestId.slice(-8)}`, input.guard);
    if (outcome.status === "FAILED" || outcome.status === "REVIEW_REQUIRED") {
      await this.recordIncidentBestEffort({
        code: "REFUND_FAILED",
        title: "Gateway refund failed",
        message: "message" in outcome ? String((outcome as { message?: string }).message ?? "Gateway refund failed.") : "Gateway refund failed.",
        category: FailureCategory.FINANCIAL,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "GATEWAY_REFUND",
        relatedEntityId: outcome.refund?.id ?? refund.id,
        orderId: input.orderId,
        paymentId: attempt.id,
        provider: attempt.provider === "BKASH" ? "BKASH" : "SSLCOMMERZ",
        financialExposure: true,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      await this.enqueueRefundVerification(outcome.refund?.id ?? refund.id);
    }
    return outcome;
  }

  private async sendBkashRefund(attempt: AttemptRow, refund: GatewayRefundRow, skuSource: string, guard?: AdminSessionGuard): Promise<GatewayRefundOutcome> {
    if (!attempt.bkashPaymentId || !attempt.bkashTrxId) {
      await this.setStatus(refund.id, "REVIEW_REQUIRED", { failureReason: "bKash proof is missing on the paid attempt." }, guard);
      return { status: "REVIEW_REQUIRED", refund, message: "bKash proof is missing on the paid attempt." };
    }
    // A previous send already landed (timeout after accept): ask bKash first.
    if (refund.status === "ACCEPTED" && refund.providerRefundId) {
      const verified = await this.verifyBkashRefund(attempt, refund, guard).catch(() => null);
      if (verified) return verified;
    }
    let result: Awaited<ReturnType<BkashClient["refundTransaction"]>>;
    try {
      result = await this.bkash.refundTransaction({
        paymentId: attempt.bkashPaymentId,
        trxId: attempt.bkashTrxId,
        amountPaisa: refund.amountPaisa,
        sku: refund.clientReference,
      });
    } catch (error) {
      const retryable = error instanceof BkashError && error.retryable;
      if (retryable) {
        // The refund may have landed. Read it back instead of sending twice.
        const verified = await this.verifyBkashRefund(attempt, refund, guard).catch(() => null);
        if (verified) return verified;
        await this.setStatus(refund.id, "REVIEW_REQUIRED", { failureReason: "bKash refund timed out; ask bKash for the status before retrying." }, guard);
        return { status: "REVIEW_REQUIRED", refund, message: "bKash did not answer. Check the refund status before retrying." };
      }
      const message = error instanceof Error ? error.message.slice(0, 300) : "bKash refund failed.";
      await this.setStatus(refund.id, "FAILED", { failureReason: message }, guard);
      return { status: "FAILED", refund, message };
    }
    if (result.ok) {
      const verified = await this.verifyBkashRefund(attempt, { ...refund, providerRefundId: result.refundTrxId ?? refund.providerRefundId }, guard).catch(() => null);
      if (verified) return verified;
      await this.setStatus(refund.id, "ACCEPTED", { providerRefundId: result.refundTrxId, failureReason: null }, guard);
      return { status: "ACCEPTED", refund: { ...refund, status: "ACCEPTED", providerRefundId: result.refundTrxId }, providerRefundId: result.refundTrxId };
    }
    await this.setStatus(refund.id, "FAILED", { providerRefundId: result.refundTrxId, failureReason: result.message.slice(0, 300) }, guard);
    return { status: "FAILED", refund, message: result.message };
  }

  /**
   * bKash refund status is asked by the refund's own transaction when we
   * have it, else by the original payment transaction. The library's
   * refundStatus(trxId, paymentId) takes the REFUND trx first in its own
   * docs usage; the original trx is the fallback that always exists.
   */
  private async verifyBkashRefund(attempt: AttemptRow, refund: GatewayRefundRow, guard?: AdminSessionGuard): Promise<GatewayRefundOutcome | null> {
    if (!attempt.bkashPaymentId || !attempt.bkashTrxId) return null;
    const queried = await this.bkash.refundStatus(refund.providerRefundId ?? attempt.bkashTrxId, attempt.bkashPaymentId);
    const done = ["COMPLETED", "SUCCESS"].includes(queried.transactionStatus);
    const amountOk = queried.amountPaisa === null || queried.amountPaisa === refund.amountPaisa;
    if (done && amountOk && queried.currency === "BDT") {
      await this.setStatus(refund.id, "COMPLETED", { providerRefundId: queried.refundTrxId ?? refund.providerRefundId, failureReason: null, verified: true }, guard);
      return { status: "COMPLETED", refund: { ...refund, status: "COMPLETED", providerRefundId: queried.refundTrxId ?? refund.providerRefundId }, providerRefundId: queried.refundTrxId ?? refund.providerRefundId };
    }
    if (done || queried.amountPaisa !== null) {
      await this.setStatus(refund.id, "VERIFY_FAILED", { failureReason: `bKash refund status ${queried.transactionStatus || "unknown"} needs review.` }, guard);
      return { status: "REVIEW_REQUIRED", refund: { ...refund, status: "VERIFY_FAILED" }, message: "bKash refund could not be verified. It is in the review queue." };
    }
    return null;
  }

  private async sendSslRefund(attempt: AttemptRow, refund: GatewayRefundRow, remarks: string, guard?: AdminSessionGuard): Promise<GatewayRefundOutcome> {
    if (!attempt.bankTranId) {
      await this.setStatus(refund.id, "REVIEW_REQUIRED", { failureReason: "SSLCommerz bank transaction is missing on the paid attempt." }, guard);
      return { status: "REVIEW_REQUIRED", refund, message: "SSLCommerz bank transaction is missing on the paid attempt." };
    }
    // A previous send already landed (timeout after accept): ask first.
    if (refund.providerRefundId) {
      const verified = await this.verifySslRefund(refund, guard).catch(() => null);
      if (verified) return verified;
    }
    let result: Awaited<ReturnType<SslCommerzClient["refund"]>>;
    try {
      result = await this.sslcommerz.refund({
        bankTranId: attempt.bankTranId,
        amountPaisa: refund.amountPaisa,
        remarks,
        reference: refund.clientReference,
      });
    } catch (error) {
      const retryable = error instanceof SslCommerzError && error.retryable;
      if (retryable) {
        const verified = await this.verifySslRefund(refund, guard).catch(() => null);
        if (verified) return verified;
        await this.setStatus(refund.id, "REVIEW_REQUIRED", { failureReason: "SSLCommerz refund timed out; check refundQuery before retrying." }, guard);
        return { status: "REVIEW_REQUIRED", refund, message: "SSLCommerz did not answer. Check the refund status before retrying." };
      }
      if (error instanceof SslCommerzError && error.configuration) {
        await this.setStatus(refund.id, "FAILED", { failureReason: error.message.slice(0, 300) }, guard);
        return { status: "FAILED", refund, message: error.message };
      }
      const message = error instanceof Error ? error.message.slice(0, 300) : "SSLCommerz refund failed.";
      await this.setStatus(refund.id, "FAILED", { failureReason: message }, guard);
      return { status: "FAILED", refund, message };
    }
    if (result.ok) {
      await this.setStatus(refund.id, "ACCEPTED", { providerRefundId: result.reference ?? refund.providerRefundId, failureReason: null }, guard);
      const verified = await this.verifySslRefund({ ...refund, providerRefundId: result.reference ?? refund.providerRefundId }, guard).catch(() => null);
      if (verified) return verified;
      return { status: "ACCEPTED", refund: { ...refund, status: "ACCEPTED", providerRefundId: result.reference ?? refund.providerRefundId }, providerRefundId: result.reference ?? refund.providerRefundId };
    }
    await this.setStatus(refund.id, "FAILED", { providerRefundId: result.reference, failureReason: result.message.slice(0, 300) }, guard);
    return { status: "FAILED", refund, message: result.message };
  }

  private async verifySslRefund(refund: GatewayRefundRow, guard?: AdminSessionGuard): Promise<GatewayRefundOutcome | null> {
    const refId = refund.providerRefundId || refund.clientReference;
    const queried = await this.sslcommerz.refundQuery(refId);
    const word = queried.refundStatus || queried.status;
    if (["SUCCESS", "SUCCEEDED", "COMPLETED", "PROCESSING"].includes(word)) {
      const amountOk = queried.amountPaisa === null || queried.amountPaisa === refund.amountPaisa;
      if (!amountOk) {
        await this.setStatus(refund.id, "VERIFY_FAILED", { failureReason: "SSLCommerz refund amount did not match." }, guard);
        return { status: "REVIEW_REQUIRED", refund: { ...refund, status: "VERIFY_FAILED" }, message: "SSLCommerz refund amount did not match." };
      }
      const status = word === "PROCESSING" ? "ACCEPTED" : "COMPLETED";
      await this.setStatus(refund.id, status, { providerRefundId: queried.refundRefId, failureReason: null, verified: status === "COMPLETED" }, guard);
      return {
        status: status as "ACCEPTED" | "COMPLETED",
        refund: { ...refund, status, providerRefundId: queried.refundRefId },
        providerRefundId: queried.refundRefId,
      };
    }
    if (["FAILED", "FAILURE", "REJECTED"].includes(word)) {
      await this.setStatus(refund.id, "FAILED", { failureReason: `SSLCommerz refund ${word.toLowerCase()}.` }, guard);
      return { status: "FAILED", refund, message: `SSLCommerz refund ${word.toLowerCase()}.` };
    }
    return null;
  }

  /**
   * Refund one pre-order advance. SSLCommerz advances keep their existing
   * behaviour (bank-tran refund by reservation reference); the ledger row
   * is what makes the retry safe and visible in one place.
   */
  async refundPreOrder(input: {
    refundId: string;
    reservationId: string;
    reservationCode: string;
    amountPaisa: bigint;
    bankTranId: string;
    attemptId: string | null;
    requestedByUserId: string;
    guard?: AdminSessionGuard;
  }): Promise<GatewayRefundOutcome> {
    if (input.amountPaisa <= 0n) throw new BadRequestException("A refund needs a positive amount.");
    const clientReference = this.clientRef("preorder", input.refundId);
    if (!input.attemptId) {
      // Advance predates the ledger: send via SSLCommerz with the stable
      // refe_id and let the caller keep its existing bookkeeping.
      if (input.guard) await recheckAdminSessionForWrite(this.prisma, input.guard.sessionId, ...(input.guard.permissions ?? []));
      try {
        const result = await this.sslcommerz.refund({
          bankTranId: input.bankTranId,
          amountPaisa: input.amountPaisa,
          remarks: `Pre-order ${input.reservationCode}`,
          reference: clientReference,
        });
        if (!result.ok) return { status: "FAILED", refund: null, message: result.message };
        return {
          status: "ACCEPTED",
          refund: {
            id: "", orderId: "", reservationId: input.reservationId, returnRequestId: null,
            attemptId: "", provider: "SSLCOMMERZ", status: "ACCEPTED",
            amountPaisa: input.amountPaisa, clientReference, providerRefundId: result.reference,
          },
          providerRefundId: result.reference,
        };
      } catch (error) {
        if (error instanceof SslCommerzError && (error.retryable || error.configuration)) {
          throw new ServiceUnavailableException("Online payment is temporarily unavailable. Please try again.");
        }
        throw error;
      }
    }
    const attempt = await this.prisma.paymentAttempt.findUnique({
      where: { id: input.attemptId },
      select: {
        id: true, orderId: true, provider: true, status: true, amountPaisa: true,
        currency: true, bankTranId: true, bkashPaymentId: true, bkashTrxId: true,
        preOrderAdvance: true,
      },
    });
    if (!attempt) return { status: "NOT_ELIGIBLE", reason: "REVIEW_REQUIRED" };
    const refund = await this.getOrCreateRefund({
      orderId: attempt.orderId,
      reservationId: input.reservationId,
      attemptId: attempt.id,
      provider: attempt.provider === "BKASH" ? "BKASH" : "SSLCOMMERZ",
      amountPaisa: input.amountPaisa,
      clientReference,
      requestedByUserId: input.requestedByUserId,
      guard: input.guard,
    });
    if (refund.status === "COMPLETED" || refund.status === "ACCEPTED") {
      return { status: refund.status === "COMPLETED" ? "COMPLETED" : "ACCEPTED", refund, providerRefundId: refund.providerRefundId };
    }
    if (refund.status === "REVIEW_REQUIRED") {
      await this.enqueueRefundVerification(refund.id);
      return { status: "REVIEW_REQUIRED", refund, message: "This refund needs review before it can be sent again." };
    }
    const reserved = await this.reservedPaisa(attempt.id, refund.id);
    if (reserved + input.amountPaisa > attempt.amountPaisa) {
      await this.setStatus(refund.id, "FAILED", { failureReason: "Refund exceeds what this payment can still return." }, input.guard);
      return { status: "FAILED", refund, message: "Refund exceeds what this payment can still return." };
    }
    const row = attempt as AttemptRow;
    if (input.guard) await recheckAdminSessionForWrite(this.prisma, input.guard.sessionId, ...(input.guard.permissions ?? []));
    const outcome = row.provider === "BKASH"
      ? await this.sendBkashRefund(row, refund, input.refundId, input.guard)
      : await this.sendSslRefund(row, refund, `Pre-order ${input.reservationCode}`, input.guard);
    if (outcome.status === "FAILED" || outcome.status === "REVIEW_REQUIRED") {
      await this.recordIncidentBestEffort({
        code: "REFUND_FAILED",
        title: "Pre-order gateway refund failed",
        message: "message" in outcome ? String((outcome as { message?: string }).message ?? "Gateway refund failed.") : "Gateway refund failed.",
        category: FailureCategory.FINANCIAL,
        severity: FailureSeverity.HIGH,
        subsystem: "payments",
        relatedEntityType: "GATEWAY_REFUND",
        relatedEntityId: outcome.refund?.id ?? refund.id,
        paymentId: row.id,
        provider: row.provider === "BKASH" ? "BKASH" : "SSLCOMMERZ",
        financialExposure: true,
        recoveryPolicy: RecoveryPolicy.VERIFY_BEFORE_RETRY,
      });
      await this.enqueueRefundVerification(outcome.refund?.id ?? refund.id);
    }
    return outcome;
  }

  /** Admin status read for one ledger row (used by the review queue). */
  async statusOf(refundId: string) {
    const refund = await this.prisma.gatewayRefund.findUnique({ where: { id: refundId } });
    if (!refund) return null;
    return {
      id: refund.id,
      orderId: refund.orderId,
      provider: refund.provider,
      status: refund.status,
      amountPaisa: refund.amountPaisa.toString(),
      clientReference: refund.clientReference,
      providerRefundId: refund.providerRefundId,
      failureReason: refund.failureReason,
      verifiedAt: refund.verifiedAt,
    };
  }

  /** Provider answer for one stuck refund. Never sends a second refund. */
  async verifyStuckRefund(refundId: string, guard?: AdminSessionGuard) {
    const refund = await this.prisma.gatewayRefund.findUnique({ where: { id: refundId } });
    if (!refund) throw new BadRequestException("Gateway refund not found.");
    if (refund.status !== "REVIEW_REQUIRED" && refund.status !== "VERIFY_FAILED" && refund.status !== "INITIATED") {
      throw new BadRequestException("Only a refund waiting for review can be checked with the provider.");
    }
    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { id: refund.attemptId } });
    if (!attempt) throw new BadRequestException("The paid payment for this refund was not found.");
    const row = attempt as unknown as AttemptRow;
    const outcome = refund.provider === "BKASH"
      ? await this.verifyBkashRefund(row, refund as unknown as GatewayRefundRow, guard)
      : await this.verifySslRefund(refund as unknown as GatewayRefundRow, guard);
    if (outcome) return outcome;
    await this.setStatus(refund.id, "REVIEW_REQUIRED", { failureReason: "Provider has not confirmed this refund yet. Check again later." }, guard);
    return { status: "REVIEW_REQUIRED" as const, refund: refund as unknown as GatewayRefundRow, message: "Provider has not confirmed this refund yet." };
  }

  /** Customer-safe refund status for one return (never sends money). */
  async customerStatusForReturn(returnRequestId: string) {
    const row = await this.prisma.gatewayRefund.findFirst({
      where: { returnRequestId },
      orderBy: { createdAt: "desc" },
    });
    if (!row) return null;
    return {
      status: row.status,
      provider: row.provider,
      amountPaisa: row.amountPaisa.toString(),
      createdAt: row.createdAt.toISOString(),
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
    };
  }

  /** Mark a stuck refund completed only after provider proof confirms it. */
  async markVerifiedCompleted(refundId: string, note: string, guard?: AdminSessionGuard) {
    const refund = await this.prisma.gatewayRefund.findUnique({ where: { id: refundId } });
    if (!refund) throw new BadRequestException("Gateway refund not found.");
    if (refund.status === "COMPLETED") return refund;
    if (refund.status !== "REVIEW_REQUIRED" && refund.status !== "VERIFY_FAILED" && refund.status !== "INITIATED") {
      throw new BadRequestException("Only a refund waiting for review can be marked completed.");
    }
    const clean = (note ?? "").trim();
    if (clean.length < 10) throw new BadRequestException("Write where you checked the provider proof (at least 10 characters).");
    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { id: refund.attemptId } });
    if (!attempt) throw new BadRequestException("The paid payment for this refund was not found.");
    const row = attempt as unknown as AttemptRow;
    const verified = refund.provider === "BKASH"
      ? await this.verifyBkashRefund(row, refund as unknown as GatewayRefundRow, guard)
      : await this.verifySslRefund(refund as unknown as GatewayRefundRow, guard);
    if (!verified || verified.status !== "COMPLETED") {
      throw new ConflictException("Provider has not confirmed this refund as completed.");
    }
    return verified.refund;
  }

  /** Rows that timed out or failed verification, for the admin queue. */
  async listReviewQueue(take = 50) {
    const rows = await this.prisma.gatewayRefund.findMany({
      where: { status: { in: ["REVIEW_REQUIRED", "VERIFY_FAILED", "INITIATED", "FAILED"] } },
      orderBy: { createdAt: "desc" },
      take,
    });
    return rows.map((row: {
      id: string; orderId: string; provider: string; status: string; amountPaisa: bigint;
      clientReference: string; providerRefundId: string | null; failureReason: string | null; createdAt: Date;
    }) => ({
      id: row.id,
      orderId: row.orderId,
      provider: row.provider,
      status: row.status,
      amountPaisa: row.amountPaisa.toString(),
      clientReference: row.clientReference,
      providerRefundId: row.providerRefundId,
      failureReason: row.failureReason,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
