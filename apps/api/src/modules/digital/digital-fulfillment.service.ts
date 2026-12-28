import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { ORDER_INCLUDE, orderView } from "./digital-shared";
import {
  isSupplierUncertain,
  maxProviderAttempts,
  ProviderFulfillmentInput,
  ProviderFulfillmentResult,
  providerClaimLeaseMs,
  resolveProviderAdapter,
  SUPPLIER_UNCERTAIN_PREFIX,
} from "./digital-provider";
import { PromotionsService } from "../promotions/promotions.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  lockAdminSessionForWrite,
  recheckAdminSessionForWrite,
} from "../customers/customer-session";

type Actor = { userId: string | null; role: string; sessionId?: string };

/** Result of settling one abandoned delivery claim. */
type ClaimRecoveryOutcome = "requeue" | "review" | "cancelled" | null;

type ProviderClaim = {
  adapterKey: string;
  supplierKey: string;
  input: ProviderFulfillmentInput;
  /** Idempotency token written by the atomic claim, verified before writing. */
  claimToken: string;
  attempts: number;
};

/** Server-side fulfilment engine. Every attempt is idempotent per item, and
 * code allocation uses SKIP LOCKED so two paid orders can never receive the
 * same gift-card or licence code. Provider calls happen outside the database
 * transaction; a retryable supplier failure is retried by the worker, and an
 * exhausted or rejected order lands in the Admin review queue. */
@Injectable()
export class DigitalFulfillmentService {
  private readonly logger = new Logger(DigitalFulfillmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly promotions: PromotionsService,
  ) {}

  /** Re-check an admin actor inside a writing transaction (system actors pass). */
  private async guardActor(tx: Prisma.TransactionClient, actor: Actor) {
    if (actor.sessionId) {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
    }
  }

  async processOrder(orderId: string, actor: Actor) {
    const order = await this.prisma.digitalOrder.findUnique({ where: { id: orderId }, select: { status: true } });
    if (!order) throw new NotFoundException("Digital order not found.");
    if (order.status === "PENDING_PAYMENT") throw new ConflictException("Record the payment before fulfilling this order.");
    if (order.status === "CANCELLED" || order.status === "REFUNDED" || order.status === "REFUND_PENDING") {
      throw new ConflictException("This order can no longer be fulfilled.");
    }
    const items = await this.prisma.digitalOrderItem.findMany({
      where: { orderId, fulfillmentStatus: { in: ["QUEUED", "PROCESSING"] } },
      select: { id: true, product: { select: { deliveryMode: true } } },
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
    const claim = await this.prisma.$transaction(
      async (tx): Promise<ProviderClaim | null> => {
        await this.guardActor(tx, actor);
        const item = await tx.digitalOrderItem.findFirst({
          where: { id: itemId, orderId },
          include: {
            product: { select: { id: true, deliveryMode: true, downloadUrl: true, supplierKey: true, nameEn: true } },
            plan: { select: { name: true } },
            order: { select: { status: true, orderNumber: true } },
          },
        });
        if (!item) throw new NotFoundException("Order item not found.");
        if (item.fulfillmentStatus === "SUCCEEDED" || item.fulfillmentStatus === "CANCELLED") return null;
        if (item.order.status === "PENDING_PAYMENT" || item.order.status === "CANCELLED" || item.order.status === "REFUNDED") {
          throw new ConflictException("This item is not ready for fulfilment.");
        }

        // Atomic claim. Only one worker may move the item into PROCESSING, and
        // only a QUEUED/FAILED item or an abandoned claim can be taken over, so
        // two workers (or an admin action racing the retry worker) can never
        // call the supplier for the same item at the same time.
        const claimToken = randomUUID();
        const leaseSeconds = Math.ceil(providerClaimLeaseMs() / 1000);
        const claimed = await tx.$queryRaw<Array<{ id: string; attempts: number }>>(Prisma.sql`
          UPDATE "DigitalOrderItem"
          SET "fulfillmentStatus" = 'PROCESSING'::"DigitalFulfillmentStatus",
              "attempts" = "attempts" + 1,
              "lastError" = NULL,
              "claimOwner" = ${claimToken},
              "claimExpiresAt" = now() + (${leaseSeconds} * interval '1 second'),
              "updatedAt" = now()
          WHERE "id" = ${item.id}
            AND "orderId" = ${orderId}
            AND (
              "fulfillmentStatus" IN ('QUEUED'::"DigitalFulfillmentStatus", 'FAILED'::"DigitalFulfillmentStatus")
              OR (
                "fulfillmentStatus" = 'PROCESSING'::"DigitalFulfillmentStatus"
                AND (
                  "claimExpiresAt" < now()
                  OR ("claimExpiresAt" IS NULL AND "updatedAt" < now() - (${leaseSeconds} * interval '1 second'))
                )
              )
            )
          RETURNING "id", "attempts"`);
        if (!claimed.length) return null;
        const attempts = claimed[0].attempts;

        if (item.product.deliveryMode === "CODE_POOL") {
          if (item.quantity !== 1) {
            await this.needsReview(tx, item.id, orderId, actor, "Code-pool items must be bought one code per line. Ask the customer to order again.");
            return null;
          }
          // A code delivery row is written in the same transaction as SUCCEEDED,
          // so finding one here means a previous attempt committed and only the
          // item status lagged behind. Never allocate a second code.
          const alreadyIssued = await tx.digitalDelivery.findFirst({ where: { itemId: item.id, type: "CODE" }, select: { id: true } });
          if (alreadyIssued) {
            await tx.digitalOrderItem.update({
              where: { id: item.id },
              data: { fulfillmentStatus: "SUCCEEDED", providerRef: "ANAN_CODE_STOCK", claimOwner: null, claimExpiresAt: null },
            });
            await this.event(tx, orderId, actor, "FULFILLED", `Code already issued for ${item.product.nameEn}; delivery was not repeated.`);
            return null;
          }
          const claimed = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
            UPDATE "DigitalCode"
            SET status = 'RESERVED'::"DigitalCodeStatus", "orderItemId" = ${item.id}, "reservedAt" = now()
            WHERE id IN (${this.codesAvailableFilter(item)})
            RETURNING id`);
          if (!claimed.length) {
            await this.needsReview(tx, item.id, orderId, actor, "No codes are in stock for this plan. Add codes, then retry fulfilment.");
            return null;
          }
          const now = new Date();
          await tx.digitalCode.update({ where: { id: claimed[0].id }, data: { status: "DELIVERED", deliveredAt: now } });
          await tx.digitalDelivery.create({ data: { orderId, itemId: item.id, type: "CODE", codeId: claimed[0].id } });
          await tx.digitalOrderItem.update({ where: { id: item.id }, data: { fulfillmentStatus: "SUCCEEDED", deliveredAt: now, providerRef: "ANAN_CODE_STOCK", claimOwner: null, claimExpiresAt: null } });
          await this.startSubscription(tx, orderId, item.id, now);
          await this.event(tx, orderId, actor, "FULFILLED", `Code issued for ${item.product.nameEn}.`);
          return null;
        }

        if (item.product.deliveryMode === "INSTANT_DOWNLOAD") {
          if (!item.product.downloadUrl) {
            await this.needsReview(tx, item.id, orderId, actor, "Download link is not configured for this product.");
            return null;
          }
          const now = new Date();
          const alreadyReleased = await tx.digitalDelivery.findFirst({ where: { itemId: item.id, type: "DOWNLOAD" }, select: { id: true } });
          if (!alreadyReleased) {
            await tx.digitalDelivery.create({ data: { orderId, itemId: item.id, type: "DOWNLOAD", note: item.product.downloadUrl } });
          }
          await tx.digitalOrderItem.update({
            where: { id: item.id },
            data: { fulfillmentStatus: "SUCCEEDED", deliveredAt: now, providerRef: "ANAN_DOWNLOAD", claimOwner: null, claimExpiresAt: null },
          });
          await this.startSubscription(tx, orderId, item.id, now);
          await this.event(tx, orderId, actor, "FULFILLED", `Download link released for ${item.product.nameEn}.`);
          return null;
        }

        if (item.product.deliveryMode === "PROVIDER_API") {
          if (item.product.supplierKey) {
            const supplier = await tx.digitalSupplier.findUnique({ where: { key: item.product.supplierKey }, select: { isActive: true } });
            if (supplier && !supplier.isActive) {
              await this.needsReview(tx, item.id, orderId, actor, `Supplier ${item.product.supplierKey} is disabled. Enable it or change the product route.`);
              return null;
            }
          }
          const adapter = resolveProviderAdapter(item.product.supplierKey);
          if (!adapter) {
            await this.needsReview(
              tx,
              item.id,
              orderId,
              actor,
              `No provider adapter is enabled for ${item.product.supplierKey ?? "this supplier"}. Fulfil with the supplier, then record the delivery.`,
            );
            return null;
          }
          return {
            adapterKey: adapter.key,
            supplierKey: item.product.supplierKey ?? adapter.key,
            claimToken,
            attempts,
            input: {
              itemId: item.id,
              orderNumber: item.order.orderNumber,
              productName: item.product.nameEn,
              planName: item.plan?.name ?? null,
              quantity: item.quantity,
              input: (item.input ?? {}) as Record<string, unknown>,
              supplierKey: item.product.supplierKey ?? adapter.key,
            },
          };
        }

        await this.needsReview(
          tx,
          item.id,
          orderId,
          actor,
          "Manual fulfilment required. Complete the order with the supplier, then record the delivery.",
        );
        return null;
      },
      { isolationLevel: "Serializable", timeout: 15000 },
    );

    if (claim) {
      const adapter = resolveProviderAdapter(claim.supplierKey);
      if (!adapter) {
        await this.prisma.$transaction(async (tx) => {
          await this.guardActor(tx, actor);
          await tx.digitalOrderItem.updateMany({
            where: { id: itemId, claimOwner: claim.claimToken },
            data: { fulfillmentStatus: "MANUAL_REVIEW", lastError: "Provider adapter became unavailable.", claimOwner: null, claimExpiresAt: null },
          });
        });
      } else {
        if (actor.sessionId) {
          await recheckAdminSessionForWrite(this.prisma, actor.sessionId, ADMIN_PERMISSIONS.DIGITAL_MANAGE);
        }
        // The supplier call stays outside the database transaction: no lock is
        // held while a third party is slow, and the claim row is the only thing
        // that marks the attempt as owned.
        const result = await adapter.fulfill(claim.input);
        await this.recordProviderResult(orderId, itemId, actor, result, claim.claimToken);
      }
    }
    await this.recompute(orderId, actor);
  }

  private async recordProviderResult(
    orderId: string,
    itemId: string,
    actor: Actor,
    result: ProviderFulfillmentResult,
    claimToken: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await this.guardActor(tx, actor);
      const item = await tx.digitalOrderItem.findFirst({
        where: { id: itemId, orderId },
        select: { id: true, attempts: true, fulfillmentStatus: true, claimOwner: true, product: { select: { nameEn: true } } },
      });
      if (!item || item.fulfillmentStatus === "SUCCEEDED" || item.fulfillmentStatus === "CANCELLED") return;
      // A recovery sweep or another worker took the item over while this call
      // was in flight; its result must not overwrite the new claim.
      if (item.claimOwner !== claimToken) return;

      if (result.outcome === "DELIVERED") {
        const now = new Date();
        const existing = await tx.digitalDelivery.findFirst({ where: { itemId, type: "PROVIDER" }, select: { id: true } });
        if (!existing) {
          await tx.digitalDelivery.create({
            data: { orderId, itemId, type: "PROVIDER", note: `${result.reference}${result.note ? ` — ${result.note}` : ""}`.slice(0, 1000) },
          });
        }
        await tx.digitalOrderItem.update({
          where: { id: itemId },
          data: {
            fulfillmentStatus: "SUCCEEDED",
            deliveredAt: now,
            providerRef: result.reference,
            lastError: null,
            claimOwner: null,
            claimExpiresAt: null,
          },
        });
        await this.startSubscription(tx, orderId, itemId, now);
        await this.event(tx, orderId, actor, "PROVIDER_FULFILLED", `Supplier reference ${result.reference} for ${item.product.nameEn}.`);
        return;
      }

      const exhausted = !result.retryable || item.attempts >= maxProviderAttempts();
      await tx.digitalOrderItem.update({
        where: { id: itemId },
        data: {
          fulfillmentStatus: exhausted ? "MANUAL_REVIEW" : "FAILED",
          lastError: result.error.slice(0, 1000),
          claimOwner: null,
          claimExpiresAt: null,
        },
      });
      await this.event(
        tx,
        orderId,
        actor,
        exhausted ? "NEEDS_REVIEW" : "PROVIDER_RETRY",
        exhausted ? `${result.error} The order needs Admin review.` : `${result.error} It will be retried automatically.`,
      );
    });
  }

  /**
   * Recover items whose delivery claim was abandoned (worker crash or restart).
   *
   * A provider item may have been delivered by the supplier even though the
   * result never reached us, so it is never re-sent automatically: it goes to
   * human review with that reason. Local delivery modes (code pool, download,
   * manual) cannot have escaped their database transaction, so they are
   * re-queued. `attempts` was already counted at claim time and is not reset,
   * so the configured retry budget still applies.
   */
  async recoverExpiredClaims(limit = Number(process.env.DIGITAL_RECOVERY_BATCH ?? 20)) {
    const batch = Math.min(Math.max(Math.trunc(Number(limit) || 20), 1), 100);
    const leaseMs = providerClaimLeaseMs();
    const now = new Date();
    const candidates = await this.prisma.digitalOrderItem.findMany({
      where: {
        fulfillmentStatus: "PROCESSING",
        OR: [
          { claimExpiresAt: { lt: now } },
          { claimExpiresAt: null, updatedAt: { lt: new Date(now.getTime() - leaseMs) } },
        ],
      },
      select: { id: true, orderId: true },
      orderBy: { updatedAt: "asc" },
      take: batch,
    });

    const recovered: string[] = [];
    const reviewed: string[] = [];
    const failed: string[] = [];
    const system: Actor = { userId: null, role: "SYSTEM" };

    for (const candidate of candidates) {
      // One broken row (a lock timeout, a deleted product) must not stop the
      // sweep: every later candidate is a paid order still stuck in PROCESSING.
      let outcome: ClaimRecoveryOutcome = null;
      try {
        outcome = await this.recoverClaim(candidate, system, leaseMs);
      } catch (error) {
        failed.push(candidate.id);
        this.logger.error(
          `Could not recover the delivery claim for item ${candidate.id} (order ${candidate.orderId}): ${error instanceof Error ? error.message : "unknown error"}`,
        );
        continue;
      }

      try {
        if (outcome === "requeue") {
          recovered.push(candidate.orderId);
          await this.processOrder(candidate.orderId, system).catch(() => undefined);
        }
        if (outcome === "review") reviewed.push(candidate.orderId);
        if (outcome === "review" || outcome === "cancelled") await this.recompute(candidate.orderId, system);
      } catch (error) {
        failed.push(candidate.id);
        this.logger.error(
          `Recovered item ${candidate.id} but could not settle order ${candidate.orderId}: ${error instanceof Error ? error.message : "unknown error"}`,
        );
      }
    }

    return { recovered, reviewed, failed };
  }

  /**
   * Settle one abandoned claim. The caller supplies the batch lease so this
   * method and the sweep agree on what "expired" means.
   */
  private async recoverClaim(
    candidate: { id: string; orderId: string },
    system: Actor,
    leaseMs: number,
  ): Promise<ClaimRecoveryOutcome> {
    return this.prisma.$transaction(async (tx) => {
      await this.guardActor(tx, system);
      const item = await tx.digitalOrderItem.findFirst({
        where: { id: candidate.id, orderId: candidate.orderId },
        include: {
          product: { select: { deliveryMode: true, nameEn: true } },
          order: { select: { status: true, orderNumber: true } },
        },
      });
      if (!item || item.fulfillmentStatus !== "PROCESSING") return null;
      const expired = item.claimExpiresAt
        ? item.claimExpiresAt.getTime() < Date.now()
        : item.updatedAt.getTime() < Date.now() - leaseMs;
      if (!expired) return null;

      if (["PENDING_PAYMENT", "CANCELLED", "REFUNDED"].includes(item.order.status)) {
        await tx.digitalOrderItem.update({
          where: { id: item.id },
          data: { fulfillmentStatus: "CANCELLED", claimOwner: null, claimExpiresAt: null },
        });
        await this.event(tx, item.orderId, system, "CLAIM_ABANDONED", "The delivery claim expired after the order stopped being fulfilable; the item was cancelled.");
        return "cancelled";
      }

      if (item.product.deliveryMode === "PROVIDER_API") {
        await tx.digitalOrderItem.update({
          where: { id: item.id },
          data: {
            fulfillmentStatus: "MANUAL_REVIEW",
            lastError: `${SUPPLIER_UNCERTAIN_PREFIX} The delivery worker stopped while the supplier call was in flight. The supplier may already have delivered this item. Check with the supplier before delivering again.`,
            claimOwner: null,
            claimExpiresAt: null,
          },
        });
        await this.event(
          tx,
          item.orderId,
          system,
          "CLAIM_EXPIRED_REVIEW",
          `The delivery claim for ${item.product.nameEn} expired while a supplier call may have been in flight, so it was not retried automatically.`,
        );
        // A human must see this: the order is paid and nobody is looking at
        // the review queue otherwise. The dedupe key keeps redelivered sweeps
        // and a manual release from creating a second alert.
        await tx.adminNotification.upsert({
          where: { dedupeKey: `digital-claim-expired:${item.id}` },
          create: {
            type: "DIGITAL_CLAIM_EXPIRED",
            title: "Digital delivery needs a supplier check",
            message: `Order ${item.order.orderNumber}: the supplier call for ${item.product.nameEn} stopped in flight. Confirm with the supplier before retrying; the customer has paid.`,
            targetType: "DIGITAL_ORDER",
            targetId: item.orderId,
            dedupeKey: `digital-claim-expired:${item.id}`,
          },
          update: {},
        });
        return "review";
      }

      await tx.digitalOrderItem.update({
        where: { id: item.id },
        data: { fulfillmentStatus: "QUEUED", claimOwner: null, claimExpiresAt: null },
      });
      await this.event(
        tx,
        item.orderId,
        system,
        "CLAIM_RECOVERED",
        `An abandoned delivery claim for ${item.product.nameEn} was recovered and re-queued; its delivery happens inside the database transaction, so nothing was issued by the interrupted attempt.`,
      );
      return "requeue";
    }, { timeout: 30000 });
  }

  /**
   * Admin action: settle one stuck claim now instead of waiting for the next
   * sweep. It uses the same rules as the worker, so a live claim is refused and
   * a provider item still lands in review rather than being re-sent.
   */
  async releaseStuckClaim(orderId: string, itemId: string, actor: Actor) {
    const item = await this.prisma.digitalOrderItem.findFirst({
      where: { id: itemId, orderId },
      select: { id: true, fulfillmentStatus: true, claimExpiresAt: true },
    });
    if (!item) throw new NotFoundException("Order item not found.");
    if (item.fulfillmentStatus !== "PROCESSING") {
      throw new ConflictException("Only an item in PROCESSING has a claim to release.");
    }
    if (item.claimExpiresAt && item.claimExpiresAt.getTime() > Date.now()) {
      throw new ConflictException("The claim is still live: a worker may be calling the supplier right now.");
    }
    const outcome = await this.recoverClaim({ id: itemId, orderId }, actor, providerClaimLeaseMs());
    if (!outcome) throw new ConflictException("The claim is not expired, so there is nothing to release.");
    if (outcome === "requeue") {
      await this.processOrder(orderId, actor).catch(() => undefined);
    } else {
      await this.recompute(orderId, actor);
    }
    return { outcome, message: outcome === "review" ? "The claim was released and the item needs a supplier check before a retry." : outcome === "cancelled" ? "The claim was released and the item was cancelled because the order is no longer fulfilable." : "The claim was released and the item was queued again." };
  }

  private async startSubscription(tx: Prisma.TransactionClient, orderId: string, itemId: string, startsAt: Date) {
    const item = await tx.digitalOrderItem.findFirst({
      where: { id: itemId, orderId },
      include: {
        plan: { select: { id: true, durationDays: true, pricePaisa: true } },
        product: { select: { id: true } },
        order: { select: { userId: true, autoRenew: true, autoRenewConsentAt: true } },
      },
    });
    if (!item?.plan?.durationDays || !item.planId) return;
    const expiresAt = new Date(startsAt.getTime() + item.plan.durationDays * 24 * 60 * 60 * 1000);
    await tx.digitalSubscription.upsert({
      where: { orderItemId: itemId },
      update: {},
      create: {
        userId: item.order.userId,
        orderId,
        orderItemId: itemId,
        productId: item.product.id,
        planId: item.planId,
        status: "ACTIVE",
        autoRenew: item.order.autoRenew && Boolean(item.order.autoRenewConsentAt),
        consentAt: item.order.autoRenewConsentAt,
        startsAt,
        expiresAt,
        durationDays: item.plan.durationDays,
        renewalPricePaisa: item.plan.pricePaisa,
      },
    });
  }

  private async needsReview(tx: Prisma.TransactionClient, itemId: string, orderId: string, actor: Actor, message: string) {
    await tx.digitalOrderItem.update({
      where: { id: itemId },
      data: { fulfillmentStatus: "MANUAL_REVIEW", lastError: message, claimOwner: null, claimExpiresAt: null },
    });
    await this.event(tx, orderId, actor, "NEEDS_REVIEW", message);
  }

  private async event(tx: Prisma.TransactionClient, orderId: string, actor: Actor, eventType: string, note: string | null) {
    await tx.digitalOrderEvent.create({ data: { orderId, actorUserId: actor.userId, actorRole: actor.role, eventType, note } });
  }

  private async recompute(orderId: string, actor: Actor) {
    await this.prisma.$transaction(
      async (tx) => {
        await this.guardActor(tx, actor);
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
      { isolationLevel: "Serializable", timeout: 30000 },
    );
  }

  async markPaid(orderId: string, actor: Actor, reference?: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.guardActor(tx, actor);
      const order = await tx.digitalOrder.findUnique({
        where: { id: orderId },
        include: { lines: { select: { lineCostPaisa: true } } },
      });
      if (!order) throw new NotFoundException("Digital order not found.");
      if (order.status !== "PENDING_PAYMENT") throw new ConflictException("Only an unpaid digital order can be marked paid.");
      const paidAt = new Date();
      await tx.digitalOrder.update({
        where: { id: orderId },
        data: { status: "QUEUED", paidAt, paidByUserId: actor.userId, paymentReference: reference?.trim() || null },
      });
      const costPaisa = order.lines.reduce((sum, item) => sum + item.lineCostPaisa, BigInt(0));
      await tx.digitalLedgerEntry.upsert({
        where: { dedupeKey: `SALE:${orderId}` },
        update: {},
        create: {
          dedupeKey: `SALE:${orderId}`,
          kind: "SALE",
          orderId,
          amountPaisa: order.totalPaisa,
          costPaisa,
          note: `Verified payment for ${order.orderNumber}.`,
        },
      });
      await this.event(tx, orderId, actor, "PAYMENT_VERIFIED", reference ? `Reference: ${reference}` : "Payment verified by ANAN.");
      // A coupon reservation becomes a final redemption only with verified payment.
      await this.promotions.commit(tx, `DIGITAL:${orderId}`);
    });
    return this.processOrder(orderId, actor);
  }

  /**
   * Re-queue failed or review items. Items whose supplier call may have
   * completed are refused unless the operator confirms they checked with the
   * supplier, because a second call could deliver the product twice.
   */
  async retry(orderId: string, actor: Actor, options: { confirmSupplierChecked?: boolean } = {}) {
    const pending = await this.prisma.digitalOrderItem.findMany({
      where: { orderId, fulfillmentStatus: { in: ["MANUAL_REVIEW", "FAILED"] } },
      select: { id: true, lastError: true, product: { select: { nameEn: true } } },
    });
    if (!pending.length) throw new ConflictException("No failed or review items to retry.");
    const uncertain = pending.filter((item) => isSupplierUncertain(item.lastError));
    if (uncertain.length && !options.confirmSupplierChecked) {
      throw new ConflictException(
        `The supplier may already have delivered ${uncertain.map((item) => item.product.nameEn).join(", ")}. Check the supplier first, then retry with supplier confirmation.`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await this.guardActor(tx, actor);
      const reset = await tx.digitalOrderItem.updateMany({
        where: { id: { in: pending.map((item) => item.id) } },
        data: { fulfillmentStatus: "QUEUED", lastError: null, attempts: 0, claimOwner: null, claimExpiresAt: null },
      });
      await tx.digitalOrderEvent.create({
        data: {
          orderId,
          actorUserId: actor.userId,
          actorRole: actor.role,
          eventType: "RETRY_REQUESTED",
          note: `${reset.count} item(s) re-queued.${uncertain.length ? ` The operator confirmed the supplier did not deliver ${uncertain.length} item(s).` : ""}`,
        },
      });
    });
    return this.processOrder(orderId, actor);
  }

  /**
   * Re-process paid orders whose items are still QUEUED long after the payment
   * was recorded. This covers a crash between `markPaid` and `processOrder`, a
   * worker restart, or an exception in one item that left the others queued.
   * Without it such an order stays paid and undelivered with no automatic path
   * forward. The age threshold keeps a freshly queued order out of the sweep.
   */
  async processStalledQueuedOrders(
    olderThanMs = Number(process.env.DIGITAL_STALLED_QUEUE_MS ?? 5 * 60 * 1000),
    limit = 10,
  ) {
    const threshold = Math.min(Math.max(Number(olderThanMs) || 5 * 60 * 1000, 60_000), 60 * 60 * 1000);
    const cutoff = new Date(Date.now() - threshold);
    const rows = await this.prisma.digitalOrderItem.findMany({
      where: {
        fulfillmentStatus: "QUEUED",
        updatedAt: { lt: cutoff },
        order: { status: { in: ["PAID", "QUEUED", "PROCESSING", "PARTIALLY_DELIVERED"] } },
      },
      select: { orderId: true },
      distinct: ["orderId"],
      orderBy: { updatedAt: "asc" },
      take: limit,
    });
    const recovered: string[] = [];
    const system: Actor = { userId: null, role: "SYSTEM" };
    for (const row of rows) {
      try {
        await this.processOrder(row.orderId, system);
        recovered.push(row.orderId);
      } catch {
        // The next sweep tries again; a supplier outage must not stop the loop.
      }
    }
    return recovered;
  }

  async deliverManually(orderId: string, itemId: string, actor: Actor, note: string) {
    await this.prisma.$transaction(
      async (tx) => {
        await this.guardActor(tx, actor);
        const item = await tx.digitalOrderItem.findFirst({
          where: { id: itemId, orderId },
          include: { order: { select: { status: true } }, product: { select: { deliveryMode: true } } },
        });
        if (!item) throw new NotFoundException("Order item not found.");
        if (item.fulfillmentStatus === "SUCCEEDED") throw new ConflictException("This item is already delivered.");
        if (item.order.status === "PENDING_PAYMENT") throw new ConflictException("Record the payment first.");
        // A live supplier call may deliver the same item at any moment; a second
        // delivery here would reach the customer twice.
        if (item.fulfillmentStatus === "PROCESSING" && item.claimExpiresAt && item.claimExpiresAt.getTime() > Date.now()) {
          throw new ConflictException("A supplier call is in progress for this item. Wait for it to finish before delivering manually.");
        }
        if (item.product.deliveryMode === "CODE_POOL") throw new ConflictException("Add codes to stock and use Retry for a code-pool item.");
        const now = new Date();
        await tx.digitalDelivery.create({ data: { orderId, itemId, type: "MANUAL", note: note.trim() } });
        await tx.digitalOrderItem.update({
          where: { id: itemId },
          data: { fulfillmentStatus: "SUCCEEDED", deliveredAt: now, lastError: null, providerRef: actor.userId, claimOwner: null, claimExpiresAt: null },
        });
        await this.startSubscription(tx, orderId, itemId, now);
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
      await this.guardActor(tx, actor);
      const order = await tx.digitalOrder.findUnique({ where: { id: orderId }, include: { lines: { select: { id: true, fulfillmentStatus: true } } } });
      if (!order) throw new NotFoundException("Digital order not found.");
      if (!["PAID", "QUEUED", "REQUIRES_REVIEW", "FAILED", "PARTIALLY_DELIVERED", "DELIVERED"].includes(order.status)) {
        throw new ConflictException("This order cannot be refunded from its current status.");
      }
      const ids = order.lines.map((item) => item.id);
      const refund = await tx.digitalRefund.upsert({
        where: { orderId },
        update: {},
        create: {
          orderId,
          amountPaisa: order.totalPaisa,
          reason: note?.trim() || null,
          actorUserId: actor.userId,
          status: "RECORDED",
        },
      });
      await tx.digitalCode.updateMany({
        where: { orderItemId: { in: ids }, status: "RESERVED" },
        data: { status: "AVAILABLE", orderItemId: null, reservedAt: null },
      });
      await tx.digitalOrderItem.updateMany({ where: { orderId, fulfillmentStatus: { not: "SUCCEEDED" } }, data: { fulfillmentStatus: "CANCELLED" } });
      await tx.digitalOrder.update({ where: { id: orderId }, data: { status: "REFUNDED", notes: note?.trim() || order.notes } });
      await tx.digitalLedgerEntry.upsert({
        where: { dedupeKey: `REFUND:${orderId}` },
        update: {},
        create: {
          dedupeKey: `REFUND:${orderId}`,
          kind: "REFUND",
          orderId,
          refundId: refund.id,
          amountPaisa: order.totalPaisa,
          costPaisa: BigInt(0),
          note: note?.trim() || `Refund recorded for ${order.orderNumber}.`,
        },
      });
      await tx.digitalSubscription.updateMany({
        where: { orderId, status: { in: ["ACTIVE", "EXPIRING"] } },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });
      await tx.digitalRenewal.updateMany({
        where: { subscription: { orderId }, status: "PENDING" },
        data: { status: "CANCELLED", note: "Order refunded." },
      });
      await tx.digitalOrderEvent.create({
        data: {
          orderId,
          actorUserId: actor.userId,
          actorRole: actor.role,
          eventType: "REFUNDED",
          note: `${note?.trim() || "Refund recorded by ANAN."} A ledger reversal entry was created; no payment gateway is connected, so money movement is manual.`,
        },
      });
      await this.promotions.release(tx, `DIGITAL:${orderId}`, { reason: "DIGITAL_REFUND", refund: true });
    });
    return this.load(orderId, "admin");
  }

  async load(orderId: string, viewer: "customer" | "admin") {
    const order = await this.prisma.digitalOrder.findFirst({ where: { id: orderId }, include: ORDER_INCLUDE });
    if (!order) throw new NotFoundException("Digital order not found.");
    return orderView(order, viewer);
  }
}
