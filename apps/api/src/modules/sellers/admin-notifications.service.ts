import { ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, UnauthorizedException } from "@nestjs/common";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { PromotionsService } from "../promotions/promotions.service";
import { SellerFinanceService } from "../finance/seller-finance.service";
import { LoyaltyService } from "../customers/loyalty.service";
import { PaymentsService } from "../payments/payments.service";
import { canTransitionReturnStatus } from "./return-lifecycle";

@Injectable()
export class AdminNotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly promotions: PromotionsService,
    private readonly finance: SellerFinanceService,
    @Optional() private readonly loyalty: LoyaltyService = new LoyaltyService(),
    @Optional() private readonly payments?: PaymentsService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private async authorize(authorization?: string) {
    await this.adminAccess().anyAdmin(authorization);
  }

  async list(authorization?: string) {
    await this.authorize(authorization);
    const [unreadCount, notifications] = await Promise.all([
      this.prisma.adminNotification.count({ where: { readAt: null } }),
      this.prisma.adminNotification.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    return {
      unreadCount,
      notifications: notifications.map((item) => ({
        ...item,
        createdAt: item.createdAt.toISOString(),
        readAt: item.readAt?.toISOString() ?? null,
      })),
    };
  }

  async markRead(authorization: string | undefined, id: string) {
    await this.authorize(authorization);
    const result = await this.prisma.adminNotification.updateMany({
      where: { id, readAt: null },
      data: { readAt: new Date() },
    });
    if (!result.count) {
      const exists = await this.prisma.adminNotification.findUnique({ where: { id }, select: { id: true, readAt: true } });
      if (!exists) throw new NotFoundException("Notification not found.");
      return { id, read: true };
    }
    return { id, read: true };
  }
  private async returnAdminContext(authorization?: string) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    return { userId: actor.id };
  }

  async listReturns(authorization?: string, status?: string) {
    await this.returnAdminContext(authorization);
    const allowed = ["REQUESTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "PICKUP_SCHEDULED", "PICKED_UP", "RETURNED", "ITEM_RECEIVED", "INSPECTED", "REFUND_PROCESSING", "REFUNDED", "DISPUTED", "CANCELLED"];
    if (status && !allowed.includes(status)) throw new ConflictException("Invalid return status filter.");
    const requests = await this.prisma.returnRequest.findMany({
      where: status ? { status: status as never } : {},
      orderBy: { createdAt: "desc" }, take: 100,
      include: {
        customer: { select: { id: true, name: true, phone: true, email: true } },
        sellerOrder: {
          include: {
            seller: { select: { storeName: true, storeSlug: true } },
            deliveryAssignments: { orderBy: { createdAt: "desc" }, take: 3, select: { id: true, status: true, rider: { select: { name: true } } } },
            items: { select: { id: true, productNameEn: true, productNameBn: true, quantity: true, lineTotalPaisa: true } },
            order: { select: { id: true, paymentMethod: true, paymentStatus: true, createdAt: true, totalPaisa: true, deliveryFeePaisa: true } },
          },
        },
      },
    });
          return { requests: requests.map((item) => ({
      ...item,
      subsidyReversalPaisa: item.subsidyReversalPaisa?.toString() ?? null,
      subsidySellerSharePaisa: item.subsidySellerSharePaisa?.toString() ?? null,
      subsidyPlatformSharePaisa: item.subsidyPlatformSharePaisa?.toString() ?? null,
      sellerOrder: { ...item.sellerOrder, subtotalPaisa: item.sellerOrder.subtotalPaisa.toString(),
        platformFundedDiscountPaisa: (item.sellerOrder.platformFundedDiscountPaisa ?? 0n).toString(),
        deliveryFeePaisa: (item.sellerOrder.deliveryFeePaisa ?? 0n).toString(),
        maxRefundablePaisa: (item.sellerOrder.subtotalPaisa + (item.sellerOrder.platformFundedDiscountPaisa ?? 0n)).toString(),
        deliverySubsidyPaisa: item.sellerOrder.deliverySubsidyPaisa?.toString() ?? null,
        deliveryAssignments: item.sellerOrder.deliveryAssignments?.map((a: { id: string; status: string; rider: { name: string } | null }) => ({ id: a.id, status: a.status, riderName: a.rider?.name ?? null })) ?? [],
        items: item.sellerOrder.items.map((line) => ({ ...line, lineTotalPaisa: line.lineTotalPaisa.toString() })) },
      refundAmountPaisa: item.refundAmountPaisa?.toString() ?? null,
    })) };
  }

  /** Which refund path this return may use (gateway vs manual). */
  async gatewayRefundEligibility(authorization: string | undefined, id: string) {
    await this.returnAdminContext(authorization);
    const request = await this.prisma.returnRequest.findUnique({
      where: { id },
      select: { id: true, sellerOrder: { select: { orderId: true } } },
    });
    if (!request) throw new NotFoundException("Return request not found.");
    if (!this.payments) return { eligible: false, reason: "NOT_PAID_ONLINE" as const, provider: null };
    return this.payments.gatewayRefundEligibilityForOrder(request.sellerOrder.orderId);
  }

  async reviewReturn(
    authorization: string | undefined,
    id: string,
    input: { action: "APPROVE" | "REJECT" | "UNDER_REVIEW" | "ITEM_RECEIVED" | "SCHEDULE_PICKUP" | "MARK_PICKED_UP" | "MARK_RETURNED" | "INSPECT" | "START_REFUND_PROCESSING" | "REFUNDED" | "GATEWAY_REFUND" | "OPEN_DISPUTE" | "RESOLVE_DISPUTE"; notes?: string; refundReference?: string; refundMethod?: string; refundAmountPaisa?: string; confirmManualRefund?: boolean; refundProvider?: string; inspectionNote?: string; inspectionResult?: string; disputeReason?: string },
  ) {
    const actor = await this.returnAdminContext(authorization);
    const notes = typeof input.notes === "string" ? input.notes.trim() : "";
    if (notes.length > 1500) throw new ConflictException("Admin notes must be 1,500 characters or fewer.");
    const action = input.action;
    const ALLOWED_ACTIONS = ["APPROVE", "REJECT", "UNDER_REVIEW", "ITEM_RECEIVED", "SCHEDULE_PICKUP", "MARK_PICKED_UP", "MARK_RETURNED", "INSPECT", "START_REFUND_PROCESSING", "REFUNDED", "GATEWAY_REFUND", "OPEN_DISPUTE", "RESOLVE_DISPUTE"];
    if (!ALLOWED_ACTIONS.includes(action)) throw new ConflictException("Unsupported return action.");
    if (action === "GATEWAY_REFUND") {
      if (!this.payments) throw new ConflictException("Gateway refund is not available right now. Use the manual path.");
      if (!input.refundAmountPaisa || !/^\d+$/.test(input.refundAmountPaisa) || BigInt(input.refundAmountPaisa) <= 0n) throw new ConflictException("Refund amount must be a positive paisa value.");
      if (input.confirmManualRefund === true) throw new ConflictException("Gateway refund sends the money itself. Do not also confirm a manual refund.");
    }
    if (action === "REFUNDED") {
      if (input.confirmManualRefund !== true) throw new ConflictException("Confirm that the refund was completed outside ANAN before recording it.");
      if (!input.refundReference || input.refundReference.trim().length < 4 || input.refundReference.trim().length > 100) throw new ConflictException("A valid external refund reference is required.");
      if (!["BKASH", "NAGAD", "ROCKET", "BANK_TRANSFER", "CASH", "WALLET"].includes(input.refundMethod || "")) throw new ConflictException("Choose a supported refund method.");
      if (!input.refundAmountPaisa || !/^\d+$/.test(input.refundAmountPaisa) || BigInt(input.refundAmountPaisa) <= 0n) throw new ConflictException("Refund amount must be a positive paisa value.");
    }
    if (action === "GATEWAY_REFUND") {
      // Send BEFORE the bookkeeping transaction. Only COMPLETED/ACCEPTED
      // outcomes reach the transaction; FAILED/REVIEW stop here so the
      // return is never marked refunded for money that did not move.
      const preview = await this.prisma.returnRequest.findUnique({
        where: { id },
        select: { status: true, sellerOrder: { select: { id: true, orderId: true } } },
      });
      if (!preview) throw new NotFoundException("Return request not found.");
      if (!["ITEM_RECEIVED", "INSPECTED", "REFUND_PROCESSING"].includes(preview.status)) throw new ConflictException("The returned item must be received before a gateway refund.");
      const amount = BigInt(input.refundAmountPaisa!);
      const eligibility = await this.payments!.gatewayRefundEligibilityForOrder(preview.sellerOrder.orderId);
      if (!eligibility.eligible) {
        throw new ConflictException(
          eligibility.reason === "NOT_PAID_ONLINE"
            ? "This order was not paid through a gateway. Use the manual refund path for this order."
            : eligibility.reason === "ALREADY_REFUNDED"
              ? "This payment has already been refunded in full."
              : "This payment needs review before a gateway refund can be sent.",
        );
      }
      if (input.refundProvider && eligibility.provider && input.refundProvider !== eligibility.provider) {
        throw new ConflictException(`This order was paid with ${eligibility.provider}. Refund it only through that provider.`);
      }
      const outcome = await this.payments!.gatewayRefundForReturn({
        orderId: preview.sellerOrder.orderId,
        returnRequestId: id,
        amountPaisa: amount,
        requestedByUserId: actor.userId,
      });
      if (outcome.status === "FAILED" || outcome.status === "REVIEW_REQUIRED" || outcome.status === "NOT_ELIGIBLE") {
        const message = outcome.status === "NOT_ELIGIBLE" ? outcome.reason : outcome.message;
        throw new ConflictException(`Gateway refund did not complete: ${message}`);
      }
      // Accepted/completed: feed the provider proof into the same
      // bookkeeping transaction below as an external reference, with the
      // WALLET credit suppressed (the gateway already paid the buyer).
      input = {
        ...input,
        action: "REFUNDED",
        refundReference: outcome.providerRefundId ?? outcome.refund.clientReference,
        refundMethod: outcome.refund.provider === "BKASH" ? "BKASH" : "BANK_TRANSFER",
        confirmManualRefund: true,
      };
    }
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.returnRequest.findUnique({
        where: { id },
        include: { sellerOrder: { select: { id: true, orderId: true, status: true, subtotalPaisa: true, platformFundedDiscountPaisa: true, deliveryFeePaisa: true, seller: { select: { storeName: true } }, order: { select: { userId: true, loyaltyPointsSpent: true, paymentMethod: true, totalPaisa: true, deliveryFeePaisa: true } } } } },
      });
      if (!request) throw new NotFoundException("Return request not found.");
      let status: string;
      if (action === "APPROVE" || action === "REJECT") {
        if (!["REQUESTED", "APPROVED", "REJECTED", "UNDER_REVIEW"].includes(request.status)) throw new ConflictException("This return is already in fulfilment or refund processing.");
        status = action === "APPROVE" ? "APPROVED" : "REJECTED";
      } else if (action === "UNDER_REVIEW") {
        if (!canTransitionReturnStatus(request.status, "UNDER_REVIEW")) throw new ConflictException("This return cannot move to review now.");
        status = "UNDER_REVIEW";
      } else if (action === "ITEM_RECEIVED" || action === "MARK_RETURNED") {
        if (!canTransitionReturnStatus(request.status, "ITEM_RECEIVED")) throw new ConflictException("Only an approved or in-transit return can be marked as received.");
        status = "ITEM_RECEIVED";
      } else if (action === "SCHEDULE_PICKUP") {
        if (!canTransitionReturnStatus(request.status, "PICKUP_SCHEDULED")) throw new ConflictException("Pickup can only be scheduled for an approved return.");
        status = "PICKUP_SCHEDULED";
      } else if (action === "MARK_PICKED_UP") {
        if (!canTransitionReturnStatus(request.status, "PICKED_UP")) throw new ConflictException("This return cannot be marked as picked up now.");
        status = "PICKED_UP";
      } else if (action === "INSPECT") {
        if (!canTransitionReturnStatus(request.status, "INSPECTED")) throw new ConflictException("The item must be received before inspection.");
        status = "INSPECTED";
      } else if (action === "START_REFUND_PROCESSING") {
        if (!canTransitionReturnStatus(request.status, "REFUND_PROCESSING")) throw new ConflictException("Refund processing can only start after inspection or receipt.");
        status = "REFUND_PROCESSING";
      } else if (action === "OPEN_DISPUTE") {
        if (!canTransitionReturnStatus(request.status, "DISPUTED")) throw new ConflictException("This return cannot be disputed now.");
        status = "DISPUTED";
      } else if (action === "RESOLVE_DISPUTE") {
        if (request.status !== "DISPUTED") throw new ConflictException("Only a disputed return can be resolved.");
        status = "UNDER_REVIEW";
      } else {
        if (!["ITEM_RECEIVED", "INSPECTED", "REFUND_PROCESSING"].includes(request.status)) throw new ConflictException("The returned item must be received before recording a refund.");
        const amount = BigInt(input.refundAmountPaisa!);
        // Item refund cap = net subtotal + platform-funded share (the amount
        // the sale ledger will reverse). Delivery fee is refundable too, so
        // allow it on top — but never beyond what this buyer paid for this
        // parcel in total. Earlier refunds on this seller order are counted
        // too, so several partial refunds cannot add up past the cap.
        const itemCap = request.sellerOrder.subtotalPaisa + (request.sellerOrder.platformFundedDiscountPaisa ?? 0n);
        const parcelPaid = itemCap + (request.sellerOrder.deliveryFeePaisa ?? 0n);
        const priorRefunds = await tx.returnRequest.aggregate({
          where: { sellerOrderId: request.sellerOrder.id, status: "REFUNDED", id: { not: id } },
          _sum: { refundAmountPaisa: true },
        });
        const alreadyRefunded = priorRefunds._sum.refundAmountPaisa ?? 0n;
        if (amount > parcelPaid - alreadyRefunded) {
          throw new ConflictException(alreadyRefunded > 0n
            ? "Refund amount exceeds what is left to refund for this parcel."
            : "Refund amount cannot exceed what the buyer paid for this parcel.");
        }
        void itemCap;
        status = "REFUNDED";
        await this.finance.recordRefund(tx, request.sellerOrder.id, amount, input.refundReference!.trim());
        // COD return: if cash was collected/settled for this parcel, flag
        // the COD row DISPUTED so Admin offsets the seller payable. The
        // seller ledger REFUND row above already debits the seller; this
        // only stops the COD record looking clean. No-op when no COD row.
        await tx.codSettlement.updateMany({
          where: { sellerOrderId: request.sellerOrder.id, status: { in: ["SETTLED", "REMITTED", "COLLECTED", "RECONCILIATION_REQUIRED"] } },
          data: { status: "DISPUTED", discrepancyNote: "Buyer return refunded after COD: hold for refund offset review." },
        });
        // Loyalty clawback: refunded spend stops earning points. Floored at
        // the current balance so a customer who already spent points never
        // goes negative; the ledger row is keyed to this return request.
        await this.loyalty.clawBackForRefund(tx, request.sellerOrder.id, amount, id);
        // Wallet credit: an external-method refund ALSO credits the buyer's
        // wallet ledger so the portal reflects it. NOTE for operations: the
        // chosen method (bKash/bank/cash/...) is the admin's completed
        // external transfer — the wallet row records that same refund
        // in the ledger. If the method is CASH, the wallet is the record the
        // customer spends from; do not pay twice. The unique reference
        // (`refund:<returnId>`) makes a retried transaction a no-op.
        const buyerId = request.sellerOrder.order?.userId;
        // Wallet credit only when the admin chose WALLET as the refund
        // destination. For an external method (bKash/bank/cash/...) the
        // admin has already paid outside ANAN and confirmed it — crediting
        // the wallet as well would pay the customer twice.
        if (buyerId && amount > 0n && input.refundMethod === "WALLET") {
          await tx.walletTransaction.create({
            data: {
              userId: buyerId,
              type: "CREDIT",
              amountPaisa: amount,
              description: `Refund for return ${id} (${input.refundMethod})`,
              reference: `refund:${id}`,
            },
          }).catch((e: unknown) => {
            // P2002 on a retried transaction: already credited. Any other
            // error must surface so the refund does not commit silently.
            if (typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "P2002") return null;
            throw e;
          });
        }
        // Subsidy reversal: the waived delivery fee is clawed back in
        // proportion to the refunded share of this seller order's subtotal.
        // Seller and platform shares follow the original funding split.
        // The row is written once per return request (unique returnRequestId).
        const subsidy = await tx.deliverySubsidy.findFirst({ where: { sellerOrderId: request.sellerOrder.id }, orderBy: { createdAt: "desc" } });
        if (subsidy && subsidy.amountPaisa > 0n && request.sellerOrder.subtotalPaisa > 0n) {
          const ratioNum = amount > request.sellerOrder.subtotalPaisa ? request.sellerOrder.subtotalPaisa : amount;
          const reversal = (subsidy.amountPaisa * ratioNum) / request.sellerOrder.subtotalPaisa;
          if (reversal > 0n) {
            const sellerShare = (subsidy.sellerSharePaisa * ratioNum) / request.sellerOrder.subtotalPaisa;
            const platformShare = reversal - sellerShare;
            const existing = await tx.deliverySubsidyReversal.findUnique({ where: { returnRequestId: id } });
            if (!existing) {
              await tx.deliverySubsidyReversal.create({ data: { subsidyId: subsidy.id, sellerOrderId: request.sellerOrder.id, returnRequestId: id, refundAmountPaisa: amount, reversalPaisa: reversal, sellerSharePaisa: sellerShare, platformSharePaisa: platformShare, reason: "RETURN_REFUND" } });
              // The seller's share of the waived fee is money the seller
              // funded. It is debited from the seller ledger so the payout
              // balance stays correct. The platform share is absorbed by
              // ANAN and needs no ledger entry.
              await this.finance.recordSubsidyReversalDebit(tx, request.sellerOrder.id, sellerShare, input.refundReference!.trim());
            }
          }
        }
        const reversalRow = await tx.deliverySubsidyReversal.findUnique({ where: { returnRequestId: id } });
        if (reversalRow) {
          await tx.returnRequest.update({ where: { id }, data: { subsidyReversalPaisa: reversalRow.reversalPaisa, subsidySellerSharePaisa: reversalRow.sellerSharePaisa, subsidyPlatformSharePaisa: reversalRow.platformSharePaisa } });
        }
      }
      const updated = await tx.returnRequest.update({
        where: { id },
        data: {
          status: status as never, adminNotes: notes || request.adminNotes, adminReviewedAt: new Date(), adminReviewedByUserId: actor.userId,
          ...(action === "SCHEDULE_PICKUP" ? { pickupScheduledAt: new Date() } : {}),
          ...(action === "MARK_PICKED_UP" ? { pickedUpAt: new Date() } : {}),
          ...(action === "MARK_RETURNED" || action === "ITEM_RECEIVED" ? { returnedAt: new Date() } : {}),
          ...(action === "INSPECT" ? { inspectedAt: new Date(), inspectionNote: input.inspectionNote?.trim() || request.adminNotes, inspectionResult: input.inspectionResult || null } : {}),
          ...(action === "OPEN_DISPUTE" ? { disputeReason: input.disputeReason?.trim() || notes || null, disputeOpenedAt: new Date() } : {}),
          ...(action === "REFUNDED" ? { refundReference: input.refundReference!.trim(), refundMethod: input.refundMethod, refundAmountPaisa: BigInt(input.refundAmountPaisa!) } : {}),
        },
      });
      // An approved return opens a tracked return shipment so the parcel
      // coming back has its own tracking timeline.
      if (action === "APPROVE") {
        const original = await tx.courierShipment.findUnique({ where: { sellerOrderId: request.sellerOrder.id }, select: { id: true, courierName: true, provider: true } });
        const existingReturn = await tx.returnShipment.findUnique({ where: { returnRequestId: id } });
        if (!existingReturn) {
          await tx.returnShipment.create({
            data: {
              returnRequestId: id,
              originalShipmentId: original?.id ?? null,
              courierName: original?.courierName ?? null,
              provider: original?.provider ?? null,
              status: "APPROVED",
              events: { create: { status: "APPROVED", description: "Return approved. Return pickup can now be scheduled.", source: "SYSTEM" } },
            },
          });
        }
      }
      if (action === "ITEM_RECEIVED") {
        await tx.returnShipment.updateMany({
          where: { returnRequestId: id },
          data: { status: "DELIVERED_TO_SELLER", sellerReceivedAt: new Date() },
        });
        const returnRow = await tx.returnShipment.findUnique({ where: { returnRequestId: id }, select: { id: true } });
        if (returnRow) {
          await tx.returnShipmentEvent.create({
            data: { returnShipmentId: returnRow.id, status: "DELIVERED_TO_SELLER", description: notes || "Seller confirmed the returned item was received.", source: "SELLER_MANUAL" },
          });
        }
      }
      await tx.orderEvent.create({
        data: {
          orderId: request.sellerOrder.orderId, actorUserId: actor.userId, actorRole: "ADMIN",
          eventType: `ADMIN_RETURN_${action}`,
          note: notes || `Admin changed return status to ${status}.`,
          metadata: { returnRequestId: id, sellerOrderId: request.sellerOrder.id, status, refundReference: action === "REFUNDED" ? input.refundReference!.trim() : null },
        },
      });
      if (action === "REFUNDED") {
        // Restore the coupon only once the whole order has been refunded, so a
        // partial refund cannot be used to recycle the same promotion.
        const siblings = await tx.sellerOrder.findMany({
          where: { orderId: request.sellerOrder.orderId },
          select: { id: true, status: true, returnRequests: { select: { status: true } } },
        });
        const fullyRefunded = siblings.every(
          (row) => row.id === request.sellerOrder.id || row.status === "CANCELLED" || row.returnRequests.some((r) => r.status === "REFUNDED"),
        );
        if (fullyRefunded) {
          await this.promotions.release(tx, `PHYSICAL:${request.sellerOrder.orderId}`, { reason: "ORDER_REFUNDED", refund: true });
        }
      }
      await tx.adminAuditLog.create({
        data: { actorUserId: actor.userId, action: `RETURN_${action}`, targetType: "RETURN_REQUEST", targetId: id,
          metadata: { status, notesProvided: Boolean(notes), refundMethod: action === "REFUNDED" ? input.refundMethod : null, refundAmountPaisa: action === "REFUNDED" ? input.refundAmountPaisa : null, refundReference: action === "REFUNDED" ? input.refundReference!.trim() : null } },
      });
      return { returnRequest: { id: updated.id, status: updated.status, adminNotes: updated.adminNotes, refundReference: updated.refundReference, refundMethod: updated.refundMethod, refundAmountPaisa: updated.refundAmountPaisa?.toString() ?? null }, message: action === "REFUNDED" ? "Manual refund confirmation recorded. ANAN did not send funds." : `Return request updated to ${status}.` };
    }, { isolationLevel: "Serializable" });
  }

  async monitorOrders(authorization?: string, status?: string) {
    await this.authorize(authorization);
    const allowed = ["PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE", "PROCESSING", "PARTIALLY_SHIPPED", "SHIPPED", "PARTIALLY_COMPLETED", "DELIVERED", "CANCELLED"];
    if (status && !allowed.includes(status)) throw new NotFoundException("Unsupported order status filter.");
    const where = status ? { status: status as never } : {};
    const [counts, orders] = await Promise.all([
      this.prisma.order.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.order.findMany({
        where, orderBy: { createdAt: "desc" }, take: 100,
        include: {
          user: { select: { id: true, name: true, phone: true } },
          sellerOrders: { include: { seller: { select: { storeName: true, storeSlug: true } }, shipment: { include: { events: { orderBy: { occurredAt: "desc" }, take: 5 } } } } },
        },
      }),
    ]);
    return {
      counts: counts.map((item) => ({ status: item.status, count: item._count._all })),
      orders: orders.map((order) => ({
        id: order.id, status: order.status, paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        totalPaisa: order.totalPaisa.toString(), createdAt: order.createdAt.toISOString(),
        customer: order.user,
        sellerOrders: order.sellerOrders.map((item) => ({
          id: item.id, status: item.status, seller: item.seller,
          shipment: item.shipment ? { ...item.shipment, events: item.shipment.events, createdAt: item.shipment.createdAt.toISOString(), updatedAt: item.shipment.updatedAt.toISOString() } : null,
        })),
      })),
    };
  }
}