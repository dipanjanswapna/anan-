import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, SellerPayoutStatus } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { withSerializableRetry } from "../../database/serializable-retry";
import { StoreAuth } from "../stores/store-auth.service";

const PAYOUT_METHODS = ["BKASH", "NAGAD", "ROCKET", "BANK_TRANSFER"] as const;
const HOLD_DAYS = (() => {
  const value = Number(process.env.SELLER_SETTLEMENT_HOLD_DAYS ?? 7);
  return Number.isFinite(value) ? Math.min(90, Math.max(0, Math.floor(value))) : 7;
})();

type Client = Prisma.TransactionClient | PrismaService;

@Injectable()
export class SellerFinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: StoreAuth,
  ) {}

  private holdUntil(now: Date) {
    return new Date(now.getTime() + HOLD_DAYS * 24 * 60 * 60 * 1000);
  }

  private commissionFor(subtotalPaisa: bigint, commissionRateBps: number) {
    if (subtotalPaisa <= 0n || commissionRateBps <= 0) return 0n;
    return (subtotalPaisa * BigInt(commissionRateBps) + 5000n) / 10000n;
  }

  /**
   * Idempotent delivery posting. Called inside the same transaction that marks
   * the seller order delivered, so a retry can never credit twice.
   */
  async recordDelivered(tx: Client, sellerOrderId: string) {
    const order = await tx.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { sellerId: true, subtotalPaisa: true, commissionRateBps: true, status: true },
    });
    if (!order || order.status !== "DELIVERED") return { posted: false, reason: "not-delivered" };
    const existing = await tx.sellerLedgerEntry.findFirst({
      where: { sellerOrderId, kind: "SALE" },
      select: { id: true },
    });
    if (existing) return { posted: false, reason: "already-posted" };

    const commission = this.commissionFor(order.subtotalPaisa, order.commissionRateBps);
    const availableAt = this.holdUntil(new Date());
    await tx.sellerLedgerEntry.createMany({
      data: [
        {
          sellerId: order.sellerId,
          sellerOrderId,
          kind: "SALE",
          amountPaisa: order.subtotalPaisa,
          availableAt,
          description: `Delivered order value (${(order.commissionRateBps / 100).toFixed(2)}% commission snapshot).`,
        },
        {
          sellerId: order.sellerId,
          sellerOrderId,
          kind: "COMMISSION",
          amountPaisa: -commission,
          availableAt,
          description: `ANAN platform commission at ${(order.commissionRateBps / 100).toFixed(2)}%.`,
        },
      ],
      skipDuplicates: true,
    });
    return { posted: true, commissionPaisa: commission.toString() };
  }

  /** Reverse the seller's net share of an externally completed refund. */
  /**
   * Debit the seller's share of a reversed delivery subsidy. The REFUND kind
   * is already used by recordRefund for the item refund itself, and the ledger
   * allows one entry per kind per seller order, so the subsidy share is
   * posted as ADJUSTMENT with a description that names the reversal.
   * Idempotent: a second call for the same seller order posts nothing.
   */
  async recordSubsidyReversalDebit(tx: Client, sellerOrderId: string, sellerSharePaisa: bigint, reference: string) {
    if (sellerSharePaisa <= 0n) return { posted: false, reason: "no-seller-share" };
    const order = await tx.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { sellerId: true },
    });
    if (!order) return { posted: false, reason: "missing-order" };
    const existing = await tx.sellerLedgerEntry.findFirst({
      where: { sellerOrderId, kind: "ADJUSTMENT" },
      select: { id: true },
    });
    if (existing) return { posted: false, reason: "already-posted" };
    await tx.sellerLedgerEntry.create({
      data: {
        sellerId: order.sellerId,
        sellerOrderId,
        kind: "ADJUSTMENT",
        amountPaisa: -sellerSharePaisa,
        availableAt: new Date(),
        description: `Delivery subsidy reversal (${reference}); seller share of the waived delivery fee is clawed back.`,
      },
    });
    return { posted: true, debitPaisa: sellerSharePaisa.toString() };
  }

  async recordRefund(tx: Client, sellerOrderId: string, refundPaisa: bigint, reference: string) {
    if (refundPaisa <= 0n) return { posted: false, reason: "no-refund" };
    const order = await tx.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { sellerId: true, commissionRateBps: true },
    });
    if (!order) return { posted: false, reason: "missing-order" };
    const sale = await tx.sellerLedgerEntry.findFirst({
      where: { sellerOrderId, kind: "SALE" },
      select: { id: true },
    });
    if (!sale) return { posted: false, reason: "no-delivery-ledger" };
    const commissionShare = this.commissionFor(refundPaisa, order.commissionRateBps);
    const netDebit = refundPaisa - commissionShare;
    if (netDebit <= 0n) return { posted: false, reason: "nothing-to-reverse" };
    await tx.sellerLedgerEntry.createMany({
      data: [{
        sellerId: order.sellerId,
        sellerOrderId,
        kind: "REFUND",
        amountPaisa: -netDebit,
        availableAt: new Date(),
        description: `Refund adjustment (${reference}); seller-funded refund reduces net earnings.`,
      }],
      skipDuplicates: true,
    });
    return { posted: true, netDebitPaisa: netDebit.toString() };
  }

  /** Backfill legacy delivered orders once, for data created before this ledger. */
  private async backfill(sellerId: string) {
    const missing = await this.prisma.sellerOrder.findMany({
      where: { sellerId, status: "DELIVERED", ledgerEntries: { none: { kind: "SALE" } } },
      select: { id: true },
      take: 500,
    });
    for (const row of missing) {
      await this.prisma.$transaction((tx) => this.recordDelivered(tx, row.id), { isolationLevel: "Serializable" });
    }
  }

  async summary(authorization?: string) {
    const seller = await this.auth.seller(authorization);
    await this.backfill(seller.id);
    const now = new Date();
    const [entries, payouts, deliveredCount, byKind, pending, available, inReview, paid, monthlyRows] = await Promise.all([
      this.prisma.sellerLedgerEntry.findMany({
        where: { sellerId: seller.id },
        orderBy: { createdAt: "desc" },
        include: {
          payout: { select: { id: true, status: true, method: true, accountReference: true } },
          sellerOrder: { select: { id: true, orderId: true, createdAt: true } },
        },
        take: 200,
      }),
      this.prisma.sellerPayout.findMany({
        where: { sellerId: seller.id },
        orderBy: { requestedAt: "desc" },
        include: { _count: { select: { entries: true } } },
        take: 50,
      }),
      this.prisma.sellerOrder.count({ where: { sellerId: seller.id, status: "DELIVERED" } }),
      this.prisma.sellerLedgerEntry.groupBy({
        by: ["kind"],
        where: { sellerId: seller.id },
        _sum: { amountPaisa: true },
      }),
      this.prisma.sellerLedgerEntry.aggregate({
        where: { sellerId: seller.id, payoutId: null, availableAt: { gt: now } },
        _sum: { amountPaisa: true },
      }),
      this.prisma.sellerLedgerEntry.aggregate({
        where: { sellerId: seller.id, payoutId: null, availableAt: { lte: now } },
        _sum: { amountPaisa: true },
      }),
      this.prisma.sellerLedgerEntry.aggregate({
        where: { sellerId: seller.id, payout: { is: { status: { in: ["REQUESTED", "APPROVED"] } } } },
        _sum: { amountPaisa: true },
      }),
      this.prisma.sellerLedgerEntry.aggregate({
        where: { sellerId: seller.id, payout: { is: { status: "PAID" } } },
        _sum: { amountPaisa: true },
      }),
      this.prisma.$queryRaw<Array<{ month: string; gross: bigint; commission: bigint; refunds: bigint }>>`
        SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month,
               COALESCE(SUM(CASE WHEN "kind" = 'SALE' THEN "amountPaisa" ELSE 0 END), 0)::bigint AS gross,
               COALESCE(SUM(CASE WHEN "kind" = 'COMMISSION' THEN "amountPaisa" ELSE 0 END), 0)::bigint AS commission,
               COALESCE(SUM(CASE WHEN "kind" = 'REFUND' THEN "amountPaisa" ELSE 0 END), 0)::bigint AS refunds
        FROM "SellerLedgerEntry"
        WHERE "sellerId" = ${seller.id}
        GROUP BY 1
        ORDER BY 1 DESC
        LIMIT 6
      `,
    ]);

    const kindTotals = new Map(byKind.map((row) => [row.kind, row._sum.amountPaisa ?? 0n]));
    const grossSalesPaisa = kindTotals.get("SALE") ?? 0n;
    const commissionPaisa = -(kindTotals.get("COMMISSION") ?? 0n);
    const refundsPaisa = -(kindTotals.get("REFUND") ?? 0n);
    const adjustmentsPaisa = kindTotals.get("ADJUSTMENT") ?? 0n;
    const netEarningsPaisa = grossSalesPaisa - commissionPaisa - refundsPaisa + adjustmentsPaisa;

    return {
      seller,
      settlementHoldDays: HOLD_DAYS,
      summary: {
        grossSalesPaisa: grossSalesPaisa.toString(),
        commissionPaisa: commissionPaisa.toString(),
        refundsPaisa: refundsPaisa.toString(),
        adjustmentsPaisa: adjustmentsPaisa.toString(),
        netEarningsPaisa: netEarningsPaisa.toString(),
        pendingPaisa: (pending._sum.amountPaisa ?? 0n).toString(),
        availablePaisa: (available._sum.amountPaisa ?? 0n).toString(),
        inReviewPaisa: (inReview._sum.amountPaisa ?? 0n).toString(),
        paidPaisa: (paid._sum.amountPaisa ?? 0n).toString(),
        deliveredOrders: deliveredCount,
      },
      entries,
      payouts,
      monthly: monthlyRows.map((row) => ({
        month: row.month,
        grossPaisa: row.gross.toString(),
        commissionPaisa: (-row.commission).toString(),
        refundsPaisa: (-row.refunds).toString(),
      })),
    };
  }

  async requestPayout(
    authorization: string | undefined,
    input: { method: string; accountReference: string; note?: string },
  ) {
    const seller = await this.auth.seller(authorization);
    const method = String(input.method ?? "").toUpperCase();
    if (!PAYOUT_METHODS.includes(method as typeof PAYOUT_METHODS[number])) {
      throw new BadRequestException("Choose bKash, Nagad, Rocket or bank transfer.");
    }
    const accountReference = String(input.accountReference ?? "").trim();
    if (accountReference.length < 4 || accountReference.length > 80) {
      throw new BadRequestException("Enter a payout account reference between 4 and 80 characters.");
    }
    const note = String(input.note ?? "").trim();
    if (note.length > 500) throw new BadRequestException("Payout note must be 500 characters or fewer.");

    return withSerializableRetry(this.prisma, async (tx) => {
      const open = await tx.sellerPayout.count({ where: { sellerId: seller.id, status: { in: ["REQUESTED", "APPROVED"] } } });
      if (open > 0) throw new ConflictException("A payout request is already in review. Wait for it to be processed.");
      const now = new Date();
      const entries = await tx.sellerLedgerEntry.findMany({
        where: { sellerId: seller.id, payoutId: null, availableAt: { lte: now } },
        orderBy: { createdAt: "asc" },
      });
      const amountPaisa = entries.reduce((total, row) => total + row.amountPaisa, 0n);
      if (amountPaisa <= 0n) throw new ConflictException("There is no available balance to request yet.");
      const payout = await tx.sellerPayout.create({
        data: { sellerId: seller.id, amountPaisa, method, accountReference, note: note || null },
      });
      await tx.sellerLedgerEntry.updateMany({
        where: { id: { in: entries.map((row) => row.id) }, payoutId: null },
        data: { payoutId: payout.id },
      });
      return {
        payout: { ...payout, amountPaisa: payout.amountPaisa.toString() },
        message: "Payout requested. The available balance is held for review until an administrator settles it.",
      };
    });
  }
}

@Injectable()
export class AdminFinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: StoreAuth,
  ) {}

  async list(authorization: string | undefined, query: { status?: string; search?: string; page?: number; limit?: number }) {
    await this.auth.admin(authorization);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const statuses: SellerPayoutStatus[] = ["REQUESTED", "APPROVED", "PAID", "REJECTED"];
    const status = statuses.includes(query.status as SellerPayoutStatus) ? query.status as SellerPayoutStatus : undefined;
    const search = String(query.search ?? "").trim();
    const where: Prisma.SellerPayoutWhereInput = {
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { seller: { storeName: { contains: search, mode: "insensitive" } } },
              { seller: { storeSlug: { contains: search, mode: "insensitive" } } },
              { accountReference: { contains: search, mode: "insensitive" } },
              { payoutReference: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [total, payouts, grouped] = await Promise.all([
      this.prisma.sellerPayout.count({ where }),
      this.prisma.sellerPayout.findMany({
        where,
        orderBy: { requestedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          seller: { select: { id: true, storeName: true, storeSlug: true, commissionRateBps: true, user: { select: { email: true, name: true } } } },
          _count: { select: { entries: true } },
        },
      }),
      this.prisma.sellerPayout.groupBy({ by: ["status"], _sum: { amountPaisa: true }, _count: { _all: true } }),
    ]);
    return {
      payouts,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
      summary: Object.fromEntries(grouped.map((row) => [row.status, {
        count: row._count._all,
        amountPaisa: (row._sum.amountPaisa ?? 0n).toString(),
      }])),
    };
  }

  async review(
    authorization: string | undefined,
    id: string,
    input: { action: "APPROVE" | "REJECT" | "PAID"; note?: string; payoutReference?: string; rejectionReason?: string },
  ) {
    const actor = await this.auth.admin(authorization);
    const action = input.action;
    if (!["APPROVE", "REJECT", "PAID"].includes(action)) throw new BadRequestException("Unsupported payout action.");
    const note = String(input.note ?? "").trim();
    if (note.length > 1000) throw new BadRequestException("Admin note must be 1,000 characters or fewer.");
    const rejectionReason = String(input.rejectionReason ?? "").trim();
    if (action === "REJECT" && (rejectionReason.length < 4 || rejectionReason.length > 500)) {
      throw new BadRequestException("A rejection reason between 4 and 500 characters is required.");
    }
    const payoutReference = String(input.payoutReference ?? "").trim();
    if (action === "PAID" && (payoutReference.length < 4 || payoutReference.length > 100)) {
      throw new BadRequestException("A payout transaction reference is required.");
    }

    return withSerializableRetry(this.prisma, async (tx) => {
      const payout = await tx.sellerPayout.findUnique({ where: { id }, include: { seller: { select: { storeName: true } } } });
      if (!payout) throw new NotFoundException("Payout request not found.");
      const now = new Date();
      let status: "APPROVED" | "REJECTED" | "PAID";
      if (action === "APPROVE") {
        if (payout.status !== "REQUESTED") throw new ConflictException("Only a requested payout can be approved.");
        status = "APPROVED";
      } else if (action === "REJECT") {
        if (!["REQUESTED", "APPROVED"].includes(payout.status)) throw new ConflictException("Only an open payout can be rejected.");
        status = "REJECTED";
      } else {
        if (payout.status !== "APPROVED") throw new ConflictException("Approve the payout before recording it as paid.");
        // Negative-balance guard: a refund recorded after approval may have
        // driven this seller's still-unassigned (payoutId=null) available
        // entries below the payout amount. Settling now would pay out money
        // the ledger no longer backs, so the admin must first resolve the
        // shortfall (the payout stays APPROVED and auditable).
        const held = await tx.sellerLedgerEntry.aggregate({
          where: { sellerId: payout.sellerId, payoutId: id },
          _sum: { amountPaisa: true },
        });
        const heldPaisa = held._sum.amountPaisa ?? 0n;
        if (heldPaisa < payout.amountPaisa) {
          throw new ConflictException(
            "This payout can no longer be settled: refunds have reduced the held balance below the payout amount. Reject the payout or resolve the refunds first.",
          );
        }
        status = "PAID";
      }
      const updated = await tx.sellerPayout.update({
        where: { id },
        data: {
          status,
          reviewedAt: now,
          reviewedByUserId: actor.userId,
          ...(action === "REJECT" ? { rejectionReason, note: note || payout.note } : {}),
          ...(action === "APPROVE" ? { note: note || payout.note } : {}),
          ...(action === "PAID" ? { paidAt: now, payoutReference, note: note || payout.note } : {}),
        },
      });
      if (status === "REJECTED") {
        await tx.sellerLedgerEntry.updateMany({ where: { payoutId: id }, data: { payoutId: null } });
      }
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: `SELLER_PAYOUT_${action}`,
          targetType: "SELLER_PAYOUT",
          targetId: id,
          metadata: {
            sellerId: payout.sellerId,
            amountPaisa: payout.amountPaisa.toString(),
            status,
            ...(action === "PAID" ? { payoutReference } : {}),
            ...(action === "REJECT" ? { rejectionReason } : {}),
          },
        },
      });
      return {
        payout: { ...updated, amountPaisa: updated.amountPaisa.toString() },
        message: status === "PAID"
          ? "Payout marked as paid. Funds are recorded as sent outside ANAN."
          : status === "REJECTED"
            ? "Payout rejected and the held balance returned to available."
            : "Payout approved. Record the external transfer only after it is completed.",
      };
    });
  }
}
