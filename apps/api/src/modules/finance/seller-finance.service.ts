import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, SellerPayoutStatus } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { withSerializableRetry } from "../../database/serializable-retry";
import { StoreAuth } from "../stores/store-auth.service";
import { effectiveCommissionRate } from "./commission-rate";
import { deliveryPoolSettlement, carryForward } from "./money-invariants";
import { reconcileOrder, type ReconMismatch } from "./reconciliation";
import { staffCan } from "../stores/staff-rules";
import { ForbiddenException } from "@nestjs/common";
import { lockSellerBalance, payoutCoveragePaisa, payoutEligibleEntryWhere } from "./seller-balance";
import { ensureDeliveryProofs, ensureRefundProofs, postCourierCostLate, postDeliveryProof, postJournal, readProofs, refundEntries, solveRefund } from "./payment-journal";
import { lockAdminSessionForWrite, lockSellerSessionForWrite } from "../customers/customer-session";

const PAYOUT_METHODS = ["BKASH", "NAGAD", "ROCKET", "BANK_TRANSFER"] as const;
const HOLD_DAYS = (() => {
  const value = Number(process.env.SELLER_SETTLEMENT_HOLD_DAYS ?? 7);
  return Number.isFinite(value) ? Math.min(90, Math.max(0, Math.floor(value))) : 7;
})();

type Client = Prisma.TransactionClient | PrismaService;

const DELIVERY_REFERENCE = "delivery";

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002";
}

/** Ledger references are short, trimmed and never empty. */
function ledgerReference(value: string | undefined): string {
  return (value ?? "").trim().slice(0, 80) || "refund";
}

type LedgerTotals = { sale: bigint; commission: bigint; refunds: bigint; adjustments: bigint; posted: boolean };

/**
 * Ledger totals per seller order, keyed by seller order id. Both the seller
 * split and the Admin report read money from here, so they always agree.
 */
async function ledgerByOrder(prisma: PrismaService, sellerOrderIds: string[]) {
  const result = new Map<string, LedgerTotals>();
  if (!sellerOrderIds.length) return result;
  const entries = await prisma.sellerLedgerEntry.findMany({
    where: {
      sellerOrderId: { in: sellerOrderIds },
      kind: { in: ["SALE", "COMMISSION", "REFUND", "ADJUSTMENT"] },
    },
    select: { sellerOrderId: true, kind: true, amountPaisa: true },
  });
  for (const entry of entries) {
    if (!entry.sellerOrderId) continue;
    const bucket = result.get(entry.sellerOrderId) ?? { sale: 0n, commission: 0n, refunds: 0n, adjustments: 0n, posted: false };
    if (entry.kind === "SALE") {
      bucket.sale = entry.amountPaisa > 0n ? entry.amountPaisa : 0n;
      bucket.posted = true;
    } else if (entry.kind === "COMMISSION") {
      bucket.commission = entry.amountPaisa < 0n ? -entry.amountPaisa : 0n;
    } else if (entry.kind === "REFUND") {
      bucket.refunds = bucket.refunds + (entry.amountPaisa < 0n ? -entry.amountPaisa : 0n);
    } else if (entry.kind === "ADJUSTMENT") {
      bucket.adjustments = bucket.adjustments + entry.amountPaisa;
    }
    result.set(entry.sellerOrderId, bucket);
  }
  return result;
}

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
      select: { sellerId: true, subtotalPaisa: true, platformFundedDiscountPaisa: true, loyaltySellerBornePaisa: true, deliveryFeePaisa: true, commissionRateBps: true, status: true },
    });
    if (!order || order.status !== "DELIVERED") return { posted: false, reason: "not-delivered" };
    // Delivery-confirmation gate: payable releases only after PIN/customer/
    // auto/admin confirmation. Legacy orders without a confirmation row keep
    // the old behaviour; DISPUTED freezes payout.
    const confirmation = await (tx as { deliveryConfirmation?: { findUnique?: unknown } }).deliveryConfirmation?.findUnique
      ? await tx.deliveryConfirmation.findUnique({ where: { sellerOrderId }, select: { status: true } }).catch(() => null)
      : null;
    if (confirmation && !["PIN_CONFIRMED", "CUSTOMER_CONFIRMED", "AUTO_CONFIRMED", "ADMIN_CONFIRMED"].includes(confirmation.status))
      return { posted: false, reason: `awaiting-delivery-confirmation:${confirmation.status}` };
    const existing = await tx.sellerLedgerEntry.findFirst({
      where: { sellerOrderId, kind: "SALE" },
      select: { id: true },
    });
    if (existing) {
      // Legacy delivered orders posted SALE/COMMISSION before the
      // seller-borne delivery debit existed; backfill only that debit.
      const debited = await this.postSellerBorneDeliveryDebit(tx, sellerOrderId, order.sellerId);
      return { posted: false, reason: "already-posted", sellerBorneDeliveryPaisa: debited.toString() };
    }

    // Commission base (documented): net merchandise value after seller-borne
    // discounts (seller + admin coupons). Legacy orders may carry a
    // platform-funded snapshot from before the 2027-01-03 commission-only
    // rule; honour that frozen snapshot, new orders always store 0.
    const platformFundedDiscountPaisa = order.platformFundedDiscountPaisa ?? 0n;
    const commissionBasePaisa = order.subtotalPaisa + platformFundedDiscountPaisa;
    const commission = this.commissionFor(commissionBasePaisa, order.commissionRateBps);
    const availableAt = this.holdUntil(new Date());
    await tx.sellerLedgerEntry.createMany({
      data: [
        {
          sellerId: order.sellerId,
          sellerOrderId,
          kind: "SALE",
          reference: DELIVERY_REFERENCE,
          amountPaisa: commissionBasePaisa,
          availableAt,
          description: platformFundedDiscountPaisa > 0n
            ? `Delivered order value including ${platformFundedDiscountPaisa.toString()} paisa platform-funded discount (${(order.commissionRateBps / 100).toFixed(2)}% commission snapshot).`
            : `Delivered order value (${(order.commissionRateBps / 100).toFixed(2)}% commission snapshot).`,
        },
        {
          sellerId: order.sellerId,
          sellerOrderId,
          kind: "COMMISSION",
          reference: DELIVERY_REFERENCE,
          amountPaisa: -commission,
          availableAt,
          description: `ANAN platform commission at ${(order.commissionRateBps / 100).toFixed(2)}%.`,
        },
      ],
      skipDuplicates: true,
    });
    // Seller-borne delivery (seller free-delivery / flat-rate shortfall,
    // PR140) is debited here, once, so seller payable really is
    // product − commission − seller-borne delivery. Before this, the
    // subsidy row existed but no ledger debit did, and ANAN silently
    // absorbed the seller's promised free delivery.
    const sellerBorne = await this.postSellerBorneDeliveryDebit(tx, sellerOrderId, order.sellerId);
    await this.postLoyaltySellerBorneDebit(tx, sellerOrderId, order.sellerId, order.loyaltySellerBornePaisa ?? 0n);
    await this.settleDeliveryPool(tx, sellerOrderId);
    // Freeze the split in the payment proof journal in the same transaction.
    await postDeliveryProof(tx, sellerOrderId);
    return { posted: true, commissionPaisa: commission.toString(), sellerBorneDeliveryPaisa: sellerBorne.toString() };
  }

  /** Debit the seller share of waived delivery once (unique reference). */
  private async postSellerBorneDeliveryDebit(tx: Client, sellerOrderId: string, sellerId: string): Promise<bigint> {
    const aggregate = (tx as { deliverySubsidy?: { aggregate?: unknown } }).deliverySubsidy?.aggregate;
    if (typeof aggregate !== "function") return 0n;
    const agg = await tx.deliverySubsidy.aggregate({
      where: { sellerOrderId },
      _sum: { sellerSharePaisa: true },
    });
    const sellerBorne = agg._sum.sellerSharePaisa ?? 0n;
    if (sellerBorne <= 0n) return 0n;
    await tx.sellerLedgerEntry.createMany({
      data: [{
        sellerId,
        sellerOrderId,
        kind: "ADJUSTMENT",
        reference: "delivery-subsidy",
        amountPaisa: -sellerBorne,
        availableAt: this.holdUntil(new Date()),
        description: `Seller-borne delivery charge (free/flat-rate shortfall): ${sellerBorne.toString()} paisa deducted from seller payable.`,
      }],
      skipDuplicates: true,
    });
    return sellerBorne;
  }

  /** Debit this seller's loyalty-redemption share once (seller-borne). */
  async postLoyaltySellerBorneDebit(tx: Client, sellerOrderId: string, sellerId: string, amountPaisa: bigint) {
    if (amountPaisa <= 0n) return { posted: false };
    await tx.sellerLedgerEntry.createMany({
      data: [{ sellerId, sellerOrderId, kind: "ADJUSTMENT", reference: "loyalty-redemption",
        amountPaisa: -amountPaisa, availableAt: this.holdUntil(new Date()),
        description: `Loyalty points redemption borne by seller: ${amountPaisa.toString()} paisa.` }],
      skipDuplicates: true,
    });
    return { posted: true };
  }

  /**
   * Delivery pool settlement once courier actual cost is known: excess
   * (charged + seller subsidy − actual) is credited to the seller, a
   * shortfall is debited to the seller. Admin never profits or absorbs.
   * Idempotent via the unique (sellerOrderId, kind, reference) key; if the
   * actual cost later changes, correction is a new adjustment entry.
   */
  async settleDeliveryPool(tx: Client, sellerOrderId: string) {
    const order = await tx.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { sellerId: true, deliveryFeePaisa: true, shipment: { select: { actualCourierChargePaisa: true } },
        deliverySubsidies: { select: { sellerSharePaisa: true } } },
    }).catch(() => null);
    const actual = order?.shipment?.actualCourierChargePaisa;
    if (!order || actual === null || actual === undefined) return { settled: false, reason: "courier-cost-unknown" };
    const subsidy = order.deliverySubsidies.reduce((sum, r) => sum + r.sellerSharePaisa, 0n);
    const settlement = deliveryPoolSettlement({ deliveryChargedPaisa: order.deliveryFeePaisa, sellerBorneSubsidyPaisa: subsidy, courierActualPaisa: actual });
    if (settlement === 0n) return { settled: true, amountPaisa: "0" };
    await tx.sellerLedgerEntry.createMany({
      data: [{ sellerId: order.sellerId, sellerOrderId, kind: "ADJUSTMENT", reference: "delivery-pool",
        amountPaisa: settlement, availableAt: this.holdUntil(new Date()),
        description: settlement > 0n
          ? `Delivery excess credited to seller: ${settlement.toString()} paisa.`
          : `Delivery shortfall borne by seller: ${(-settlement).toString()} paisa.` }],
      skipDuplicates: true,
    });
    return { settled: true, amountPaisa: settlement.toString() };
  }

  /**
   * Debit the seller's share of a reversed delivery subsidy. Posted as
   * ADJUSTMENT (REFUND already represents the item refund itself). The
   * reference makes it idempotent per return request while still allowing
   * several reversals for one seller order.
   */
  async recordSubsidyReversalDebit(tx: Client, sellerOrderId: string, sellerSharePaisa: bigint, reference: string) {
    if (sellerSharePaisa <= 0n) return { posted: false, reason: "no-seller-share" };
    const order = await tx.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { sellerId: true },
    });
    if (!order) return { posted: false, reason: "missing-order" };
    // Same seller lock as a payout request/settle: the debit and any payout
    // that is preparing to pay this seller cannot interleave.
    await lockSellerBalance(tx, order.sellerId);
    // The seller share is already debited at delivery
    // (reference "delivery-subsidy"); debiting the reversal share again
    // would charge the seller twice for one waived fee. Legacy orders
    // delivered before that debit keep the reversal debit below.
    const deliveryDebit = await tx.sellerLedgerEntry.findFirst({
      where: { sellerOrderId, kind: "ADJUSTMENT", reference: "delivery-subsidy" },
      select: { id: true },
    });
    if (deliveryDebit) return { posted: false, reason: "already-debited-at-delivery" };
    const ref = ledgerReference(reference);
    try {
      await tx.sellerLedgerEntry.create({
        data: {
          sellerId: order.sellerId,
          sellerOrderId,
          kind: "ADJUSTMENT",
          reference: ref,
          amountPaisa: -sellerSharePaisa,
          availableAt: new Date(),
          description: `Delivery subsidy reversal (${ref}); seller share of the waived delivery fee is clawed back.`,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) return { posted: false, reason: "already-posted" };
      throw error;
    }
    return { posted: true, debitPaisa: sellerSharePaisa.toString() };
  }

  /**
   * Reverse the seller's net share of an externally completed refund.
   *
   * The commission share comes from the ledger rows written on delivery, not
   * from the store's current rate, so an Admin rate change after delivery can
   * never under- or over-refund the commission part. Every refund posts under
   * its own reference, so several partial refunds for one order all land; a
   * retried reference is a no-op through the unique key.
   */
  async recordRefund(tx: Client, sellerOrderId: string, refundPaisa: bigint, reference: string) {
    if (refundPaisa <= 0n) return { posted: false, reason: "no-refund", refundPaisa: "0" };
    const order = await tx.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { sellerId: true, orderId: true },
    });
    if (!order) return { posted: false, reason: "missing-order", refundPaisa: "0" };
    // Take the seller balance lock before reading the redemption cap and
    // posting the debit. A payout settle for the same seller waits here, so
    // it can never pay a balance this refund was about to reduce.
    await lockSellerBalance(tx, order.sellerId);
    const rows = await tx.sellerLedgerEntry.findMany({
      where: { sellerOrderId, kind: { in: ["SALE", "COMMISSION", "REFUND"] } },
      select: { kind: true, amountPaisa: true },
    });
    const sale = rows.find((row) => row.kind === "SALE");
    if (!sale) return { posted: false, reason: "no-delivery-ledger", refundPaisa: "0" };
    const grossSalePaisa = sale.amountPaisa > 0n ? sale.amountPaisa : 0n;
    const commissionRow = rows.find((row) => row.kind === "COMMISSION");
    const chargedCommission = commissionRow && commissionRow.amountPaisa < 0n ? -commissionRow.amountPaisa : 0n;
    // Cumulative guard: refunds for one seller order can never add up to
    // more than the delivered sale. Earlier net debits are solved back to
    // their gross refund, so the allowance left is exact even after
    // several partial refunds. This matters most for the admin return path,
    // which validates one request at a time.
    const priorRefunded = rows
      .filter((row) => row.kind === "REFUND" && row.amountPaisa < 0n)
      .reduce((total, row) => total + solveRefund(-row.amountPaisa, grossSalePaisa, chargedCommission).refundPaisa, 0n);
    const remainingRefundable = grossSalePaisa > priorRefunded ? grossSalePaisa - priorRefunded : 0n;
    if (remainingRefundable <= 0n) return { posted: false, reason: "refund-cap-reached", refundPaisa: "0" };
    let cappedRefund = grossSalePaisa > 0n && refundPaisa > remainingRefundable ? remainingRefundable : refundPaisa;
    const priorNetDebit = rows
      .filter((row) => row.kind === "REFUND" && row.amountPaisa < 0n)
      .reduce((total, row) => total + -row.amountPaisa, 0n);
    let commissionShare = grossSalePaisa > 0n
      ? (chargedCommission * cappedRefund + grossSalePaisa / 2n) / grossSalePaisa
      : 0n;
    let netDebit = cappedRefund - commissionShare;
    const remainingNet = grossSalePaisa - chargedCommission - priorNetDebit;
    if (netDebit > remainingNet) {
      // Rounding across partials would over-debit the seller. Shrink this
      // refund so its net debit is exactly what remains, and put the rest
      // into the reversed-commission share so refund = debit + share.
      if (remainingNet <= 0n) return { posted: false, reason: "refund-cap-reached", refundPaisa: "0" };
      netDebit = remainingNet;
      commissionShare = cappedRefund - netDebit;
      if (commissionShare < 0n) {
        cappedRefund = netDebit + chargedCommission;
        commissionShare = chargedCommission;
      }
    }
    if (netDebit <= 0n) return { posted: false, reason: "nothing-to-reverse", refundPaisa: "0" };
    const ref = ledgerReference(reference);
    try {
      await tx.sellerLedgerEntry.create({
        data: {
          sellerId: order.sellerId,
          sellerOrderId,
          kind: "REFUND",
          reference: ref,
          amountPaisa: -netDebit,
          availableAt: new Date(),
          description: `Refund adjustment (${ref}); ${commissionShare.toString()} paisa commission reversed with the refund.`,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) return { posted: false, reason: "already-posted", refundPaisa: "0" };
      throw error;
    }
    await postJournal(tx, refundEntries({
      sellerOrderId,
      orderId: order.orderId,
      reference: ref,
      refundPaisa: cappedRefund,
      sellerDebitPaisa: netDebit,
      commissionReversedPaisa: commissionShare,
    }));
    return { posted: true, netDebitPaisa: netDebit.toString(), commissionReversedPaisa: commissionShare.toString(), refundPaisa: cappedRefund.toString() };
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
    if (!staffCan(seller, "finance", "view")) throw new ForbiddenException("Finance is hidden for your staff role. / আপনার ভূমিকায় হিসাব দেখা যাবে না।");
    await this.backfill(seller.id);
    const now = new Date();
    const [entries, payouts, deliveredCount, byKind, pending, available, inReview, paid, codSettled, monthlyRows] = await Promise.all([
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
      // Pending and available use the payout-eligible rows only: COD cash is
      // paid by the COD settlement, so it must not look withdrawable here.
      this.prisma.sellerLedgerEntry.aggregate({
        where: { sellerId: seller.id, payoutId: null, availableAt: { gt: now }, ...payoutEligibleEntryWhere },
        _sum: { amountPaisa: true },
      }),
      this.prisma.sellerLedgerEntry.aggregate({
        where: { sellerId: seller.id, payoutId: null, availableAt: { lte: now }, ...payoutEligibleEntryWhere },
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
      // COD earnings already released to the seller by a settled COD record.
      // Shown apart from payout "paid" so the two figures never add up twice.
      this.prisma.sellerLedgerEntry.aggregate({
        where: {
          sellerId: seller.id,
          kind: { in: ["SALE", "COMMISSION"] },
          sellerOrder: { is: { codSettlement: { is: { status: "SETTLED" } } } },
        },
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
    const [store, commissionPolicy, appliedRates, notifications, unreadNotifications] = await Promise.all([
      this.prisma.sellerProfile.findUnique({
        where: { id: seller.id },
        select: { commissionRateBps: true },
      }),
      this.prisma.commissionPolicy.findUnique({
        where: { id: "platform" },
        select: { defaultRateBps: true },
      }),
      // The rate that actually priced this seller's delivered orders. The
      // profile rate is the current store rate (0 = platform default); past
      // orders keep their own snapshot, so the summary must show the
      // snapshot rate, not the profile value.
      this.prisma.sellerOrder.groupBy({
        by: ["commissionRateBps"],
        where: { sellerId: seller.id, status: "DELIVERED" },
        _count: true,
        orderBy: { _count: { id: "desc" } },
      }).catch(() => [] as Array<{ commissionRateBps: number }>),
      this.prisma.sellerNotification.findMany({
        where: { sellerProfileId: seller.id },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, type: true, title: true, message: true, readAt: true, createdAt: true },
      }),
      this.prisma.sellerNotification.count({ where: { sellerProfileId: seller.id, readAt: null } }),
    ]);
    const policyDefaultRateBps = commissionPolicy?.defaultRateBps ?? 0;

    return {
      // Never expose the session id in an API response.
      seller: { id: seller.id, userId: seller.userId, storeName: seller.storeName, storeSlug: seller.storeSlug },
      settlementHoldDays: HOLD_DAYS,
      summary: {
        // The rate that charged the most delivered orders (the snapshot on
        // each order). A zero snapshot on a legacy order means "unset", so
        // follow the platform default; fall back to the effective profile
        // rate when nothing has been delivered yet.
        commissionRateBps: appliedRates[0]?.commissionRateBps && appliedRates[0].commissionRateBps > 0
          ? appliedRates[0].commissionRateBps
          : effectiveCommissionRate(store?.commissionRateBps, policyDefaultRateBps),
        grossSalesPaisa: grossSalesPaisa.toString(),
        commissionPaisa: commissionPaisa.toString(),
        refundsPaisa: refundsPaisa.toString(),
        adjustmentsPaisa: adjustmentsPaisa.toString(),
        netEarningsPaisa: netEarningsPaisa.toString(),
        pendingPaisa: (pending._sum.amountPaisa ?? 0n).toString(),
        availablePaisa: (available._sum.amountPaisa ?? 0n).toString(),
        inReviewPaisa: (inReview._sum.amountPaisa ?? 0n).toString(),
        paidPaisa: (paid._sum.amountPaisa ?? 0n).toString(),
        codSettledPaisa: (codSettled._sum.amountPaisa ?? 0n).toString(),
        deliveredOrders: deliveredCount,
      },
      entries,
      payouts,
      notifications,
      unreadNotifications,
      monthly: monthlyRows.map((row) => ({
        month: row.month,
        grossPaisa: row.gross.toString(),
        commissionPaisa: (-row.commission).toString(),
        refundsPaisa: (-row.refunds).toString(),
      })),
    };
  }

  /**
   * Delivered orders, split for the seller: gross share, ANAN commission and
   * net. Every money figure comes from the seller ledger, so this table always
   * matches the earnings ledger and the summary totals, even if the order was
   * edited after delivery. Courier cost is platform information and is not
   * exposed here.
   */
  async splits(authorization?: string) {
    const seller = await this.auth.seller(authorization);
    if (!staffCan(seller, "finance", "view")) throw new ForbiddenException("Finance is hidden for your staff role. / আপনার ভূমিকায় হিসাব দেখা যাবে না।");
    await this.backfill(seller.id);
    const orders = await this.prisma.sellerOrder.findMany({
      where: { sellerId: seller.id, status: "DELIVERED" },
      orderBy: { updatedAt: "desc" },
      take: 40,
      select: {
        id: true,
        orderId: true,
        subtotalPaisa: true,
        platformFundedDiscountPaisa: true,
        deliveryFeePaisa: true,
        commissionRateBps: true,
        updatedAt: true,
        order: { select: { totalPaisa: true, loyaltyPointsSpent: true, paymentMethod: true, createdAt: true } },
        shipment: { select: { deliveredAt: true, customerDeliveryChargePaisa: true } },
      },
    });
    const sellerOrderIds = orders.map((row) => row.id);
    const ledger = await ledgerByOrder(this.prisma, sellerOrderIds);
    const proofs = await readProofs(this.prisma, sellerOrderIds);
    const rows = orders.map((row) => {
      const entry = ledger.get(row.id);
      const computedBase = row.subtotalPaisa + row.platformFundedDiscountPaisa;
      const computedCommission = row.commissionRateBps > 0
        ? (computedBase * BigInt(row.commissionRateBps) + 5000n) / 10000n
        : 0n;
      const base = entry?.posted ? entry.sale : computedBase;
      const commission = entry?.posted ? entry.commission : computedCommission;
      const refunds = entry?.refunds ?? 0n;
      const adjustments = entry?.adjustments ?? 0n;
      const payout = base - commission;
      return {
        sellerOrderId: row.id,
        orderId: row.orderId,
        deliveredAt: row.shipment?.deliveredAt ?? row.updatedAt,
        customerPaidPaisa: row.order.totalPaisa.toString(),
        sellerBasePaisa: base.toString(),
        commissionPaisa: commission.toString(),
        commissionRateBps: row.commissionRateBps,
        sellerPayoutPaisa: payout.toString(),
        refundsPaisa: refunds.toString(),
        adjustmentsPaisa: adjustments.toString(),
        sellerNetPaisa: (payout - refunds + adjustments).toString(),
        commissionReversedPaisa: (proofs.get(row.id)?.commissionReversedPaisa ?? "0").toString(),
        ledgerPosted: Boolean(entry?.posted),
        proofPosted: Boolean(proofs.get(row.id)?.posted),
        proofBalanced: Boolean(proofs.get(row.id)?.balanced),
        proofDrifted: Boolean(proofs.get(row.id)?.drifted),
        deliveryFeePaisa: (row.shipment?.customerDeliveryChargePaisa ?? row.deliveryFeePaisa).toString(),
        platformDiscountPaisa: row.platformFundedDiscountPaisa.toString(),
        loyaltyPointsSpent: row.order.loyaltyPointsSpent,
        paymentMethod: row.order.paymentMethod,
      };
    });
    return { rows };
  }


  /** Mark every commission/account notice as read for the signed-in seller. */
  async markNotificationsRead(authorization?: string) {
    const seller = await this.auth.seller(authorization);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockSellerSessionForWrite(tx, seller.sessionId);
      return tx.sellerNotification.updateMany({
        where: { sellerProfileId: seller.id, readAt: null },
        data: { readAt: new Date() },
      });
    });
    return { markedRead: result.count };
  }

  async requestPayout(
    authorization: string | undefined,
    input: { method: string; accountReference: string; note?: string },
  ) {
    const seller = await this.auth.seller(authorization);
    if (!seller.isOwner) throw new ForbiddenException("Only the shop owner can request payout or change payout account. / শুধু দোকানের মালিক পেআউট করতে পারবেন।");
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
      await lockSellerSessionForWrite(tx, seller.sessionId);
      // Lock the seller balance first: a refund that is still posting either
      // commits before this sweep (so its negative entry is included and the
      // requested amount shrinks) or waits until the entries are claimed.
      await lockSellerBalance(tx, seller.id);
      const open = await tx.sellerPayout.count({ where: { sellerId: seller.id, status: { in: ["REQUESTED", "APPROVED"] } } });
      if (open > 0) throw new ConflictException("A payout request is already in review. Wait for it to be processed.");
      const now = new Date();
      const entries = await tx.sellerLedgerEntry.findMany({
        // COD earnings are paid by the COD settlement path, not here.
        where: { sellerId: seller.id, payoutId: null, availableAt: { lte: now }, ...payoutEligibleEntryWhere },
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

  /**
   * Daily reconciliation (also runnable on demand): orders vs payments vs
   * courier COD remittance vs seller ledger, plus points/coupon drift.
   * Read-only — mismatches go to the admin queue; correction is always a
   * reversal/adjustment entry, never an edit of history.
   */
  async reconciliation(authorization: string | undefined, limitRaw?: number) {
    await this.auth.admin(authorization);
    return this.runReconciliation(limitRaw);
  }

  async runReconciliation(limitRaw?: number): Promise<{ checkedAt: string; scanned: number; mismatches: ReconMismatch[] }> {
    const limit = Math.min(500, Math.max(1, Number(limitRaw) || 200));
    const orders = await this.prisma.order.findMany({
      orderBy: { createdAt: "desc" }, take: limit,
      select: { id: true, totalPaisa: true, paymentStatus: true, paymentMethod: true,
        sellerOrders: { select: { id: true, codSettlement: { select: { expectedAmountPaisa: true, remittedAmountPaisa: true, status: true } },
          ledgerEntries: { select: { amountPaisa: true } } } } },
    }).catch(() => []);
    const mismatches: ReconMismatch[] = [];
    for (const order of orders) {
      const codExpected = order.sellerOrders.reduce((sum, so) => sum + (so.codSettlement?.expectedAmountPaisa ?? 0n), 0n);
      const codRemittedRows = order.sellerOrders.filter((so) => so.codSettlement?.remittedAmountPaisa != null);
      mismatches.push(...reconcileOrder({
        orderId: order.id, totalPaisa: order.totalPaisa,
        paidPaisa: order.paymentStatus === "PAID" ? order.totalPaisa : 0n,
        paymentStatus: order.paymentStatus, paymentMethod: order.paymentMethod,
        codExpectedPaisa: codRemittedRows.length ? codExpected : null,
        codRemittedPaisa: codRemittedRows.length ? codRemittedRows.reduce((sum, so) => sum + (so.codSettlement?.remittedAmountPaisa ?? 0n), 0n) : null,
        ledgerNetPaisa: null, expectedPayablePaisa: null,
        pointsBalance: null, pointsLedgerSum: null, couponUsageCount: null, couponRedemptionCount: null,
      }));
    }
    // Points drift: balance vs ledger sum per account (bounded scan).
    const accounts = await this.prisma.loyaltyAccount.findMany({ take: 500, select: { userId: true, pointsBalance: true } }).catch(() => []);
    for (const account of accounts) {
      const sum = await this.prisma.loyaltyLedger.aggregate({ where: { userId: account.userId }, _sum: { points: true } }).catch(() => null);
      const ledgerSum = sum?._sum.points ?? 0;
      if (ledgerSum !== account.pointsBalance) {
        mismatches.push(...reconcileOrder({ orderId: account.userId, totalPaisa: 0n, paidPaisa: 0n, paymentStatus: "UNPAID",
          paymentMethod: "CASH_ON_DELIVERY", codExpectedPaisa: null, codRemittedPaisa: null, ledgerNetPaisa: null,
          expectedPayablePaisa: null, pointsBalance: account.pointsBalance, pointsLedgerSum: ledgerSum,
          couponUsageCount: null, couponRedemptionCount: null }));
      }
    }
    return { checkedAt: new Date().toISOString(), scanned: orders.length, mismatches };
  }

  /**
   * Admin correction tool: post a reversal/adjustment ledger entry with a
   * reason. Type-to-confirm ("ADJUST") + audit log. History is never edited;
   * a reversal restores balances by an opposite signed entry.
   */
  async postAdjustment(authorization: string | undefined, input: { sellerId: string; sellerOrderId?: string; amountPaisa: string; reason: string; confirm: string; reference?: string }) {
    const actor = await this.auth.admin(authorization);
    if (input.confirm !== "ADJUST") throw new BadRequestException({ message: "Type ADJUST to confirm this correction.", field: "confirm",
      fieldErrors: [{ field: "confirm", messageEn: "Type ADJUST to confirm.", messageBn: "নিশ্চিত করতে ADJUST লিখুন।" }] });
    const amount = (() => { try { return BigInt(input.amountPaisa); } catch { return 0n; } })();
    if (amount === 0n) throw new BadRequestException({ message: "Adjustment amount cannot be zero.", field: "amountPaisa",
      fieldErrors: [{ field: "amountPaisa", messageEn: "Enter a non-zero paisa amount (negative debits the seller).", messageBn: "শূন্য নয় এমন পয়সার অঙ্ক লিখুন (ঋণাত্মক হলে সেলারের থেকে কাটবে)।" }] });
    if (!input.reason?.trim()) throw new BadRequestException({ message: "A reason is required.", field: "reason",
      fieldErrors: [{ field: "reason", messageEn: "Write why this correction is needed.", messageBn: "কেন এই সংশোধন দরকার লিখুন।" }] });
    const reference = ledgerReference(input.reference ?? `admin-adjustment-${Date.now()}`);
    return this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
      await lockSellerBalance(tx, input.sellerId);
      const entry = await tx.sellerLedgerEntry.create({
        data: { sellerId: input.sellerId, sellerOrderId: input.sellerOrderId ?? null, kind: "ADJUSTMENT",
          reference, amountPaisa: amount, availableAt: new Date(),
          description: `Admin adjustment: ${input.reason.trim()}` },
      });
      await tx.adminAuditLog.create({ data: { actorUserId: actor.userId, action: "SELLER_LEDGER_ADJUSTMENT",
        targetType: "SellerProfile", targetId: input.sellerId,
        metadata: { amountPaisa: amount.toString(), reason: input.reason.trim(), reference, sellerOrderId: input.sellerOrderId ?? null } } });
      const balance = await tx.sellerLedgerEntry.aggregate({ where: { sellerId: input.sellerId, payoutId: null }, _sum: { amountPaisa: true } });
      const cf = carryForward(balance._sum.amountPaisa ?? 0n);
      return { entryId: entry.id, reference, amountPaisa: amount.toString(),
        balancePaisa: (balance._sum.amountPaisa ?? 0n).toString(),
        carryForwardDebtPaisa: cf.debtPaisa.toString(), debtFlagged: cf.flagged };
    });
  }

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

  /**
   * Platform-wide commission and payout totals for the Admin settlement page.
   * Commission is the amount charged on delivered orders; a refund row is
   * already net of the commission share returned with that refund, so the two
   * figures never double-count.
   */
  async revenue(authorization: string | undefined) {
    await this.auth.admin(authorization);
    const [byKind, payoutTotals, monthlyRows, topCommission] = await Promise.all([
      this.prisma.sellerLedgerEntry.groupBy({ by: ["kind"], _sum: { amountPaisa: true } }),
      this.prisma.sellerPayout.groupBy({ by: ["status"], _sum: { amountPaisa: true }, _count: { _all: true } }),
      this.prisma.$queryRaw<Array<{ month: string; gross: bigint; commission: bigint; refunds: bigint }>>`
        SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month,
               COALESCE(SUM(CASE WHEN "kind" = 'SALE' THEN "amountPaisa" ELSE 0 END), 0)::bigint AS gross,
               COALESCE(SUM(CASE WHEN "kind" = 'COMMISSION' THEN "amountPaisa" ELSE 0 END), 0)::bigint AS commission,
               COALESCE(SUM(CASE WHEN "kind" = 'REFUND' THEN "amountPaisa" ELSE 0 END), 0)::bigint AS refunds
        FROM "SellerLedgerEntry"
        GROUP BY 1
        ORDER BY 1 DESC
        LIMIT 6
      `,
      this.prisma.sellerLedgerEntry.groupBy({
        by: ["sellerId"],
        where: { kind: "COMMISSION" },
        _sum: { amountPaisa: true },
        orderBy: { _sum: { amountPaisa: "asc" } },
        take: 5,
      }),
    ]);
    const kindTotals = new Map(byKind.map((row) => [row.kind, row._sum.amountPaisa ?? 0n]));
    const commissionPaisa = -(kindTotals.get("COMMISSION") ?? 0n);
    const refundsPaisa = -(kindTotals.get("REFUND") ?? 0n);
    const adjustmentsPaisa = kindTotals.get("ADJUSTMENT") ?? 0n;
    const grossSalesPaisa = kindTotals.get("SALE") ?? 0n;
    const payouts = new Map(payoutTotals.map((row) => [row.status, row._sum.amountPaisa ?? 0n]));
    const sellerIds = topCommission.map((row) => row.sellerId);
    const sellers = sellerIds.length
      ? await this.prisma.sellerProfile.findMany({
          where: { id: { in: sellerIds } },
          select: { id: true, storeName: true, storeSlug: true, commissionRateBps: true },
        })
      : [];
    const sellerById = new Map(sellers.map((row) => [row.id, row]));
    return {
      totals: {
        grossSalesPaisa: grossSalesPaisa.toString(),
        commissionPaisa: commissionPaisa.toString(),
        refundsPaisa: refundsPaisa.toString(),
        adjustmentsPaisa: adjustmentsPaisa.toString(),
        netSellerEarningsPaisa: (grossSalesPaisa - commissionPaisa - refundsPaisa + adjustmentsPaisa).toString(),
        paidOutPaisa: (payouts.get("PAID") ?? 0n).toString(),
        openPayoutsPaisa: ((payouts.get("REQUESTED") ?? 0n) + (payouts.get("APPROVED") ?? 0n)).toString(),
      },
      monthly: monthlyRows.map((row) => ({
        month: row.month,
        grossPaisa: row.gross.toString(),
        commissionPaisa: (-row.commission).toString(),
        refundsPaisa: (-row.refunds).toString(),
      })),
      topSellers: topCommission.map((row) => {
        const seller = sellerById.get(row.sellerId);
        return {
          sellerId: row.sellerId,
          storeName: seller?.storeName ?? "Unknown store",
          storeSlug: seller?.storeSlug ?? "",
          commissionRateBps: seller?.commissionRateBps ?? 0,
          commissionPaisa: (-(row._sum.amountPaisa ?? 0n)).toString(),
        };
      }),
    };
  }

  /**
   * Who gets what on each delivered order: the customer paid, the seller's
   * share, ANAN commission, the delivery fee, the courier's own cost and the
   * platform-funded discount. Courier cost is null until a booking stores it.
   */
  async moneySplit(authorization: string | undefined, limitInput?: number) {
    await this.auth.admin(authorization);
    const limit = Math.min(100, Math.max(1, Number(limitInput) || 40));
    const orders = await this.prisma.sellerOrder.findMany({
      where: { status: "DELIVERED" },
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        id: true,
        sellerId: true,
        subtotalPaisa: true,
        platformFundedDiscountPaisa: true,
        deliveryFeePaisa: true,
        commissionRateBps: true,
        updatedAt: true,
        seller: { select: { storeName: true } },
        order: {
          select: {
            id: true,
            totalPaisa: true,
            deliveryFeePaisa: true,
            loyaltyPointsSpent: true,
            loyaltyDiscountPaisa: true,
            paymentMethod: true,
            paymentStatus: true,
            createdAt: true,
          },
        },
        shipment: { select: { provider: true, courierName: true, actualCourierChargePaisa: true, customerDeliveryChargePaisa: true, deliveredAt: true } },
        deliverySubsidies: { select: { platformSharePaisa: true, sellerSharePaisa: true } },
      },
    });

    const sellerOrderIds = orders.map((row) => row.id);
    const [ledger, audits] = await Promise.all([
      ledgerByOrder(this.prisma, sellerOrderIds),
      sellerOrderIds.length
        ? this.prisma.adminAuditLog.findMany({
            where: { targetType: "COURIER_COST", targetId: { in: sellerOrderIds } },
            orderBy: { createdAt: "desc" },
            take: 200,
            select: { targetId: true, actorUserId: true, metadata: true, createdAt: true },
          })
        : Promise.resolve([]),
    ]);
    // Post the proof for any delivered order that predates the journal, then
    // read it back. This is idempotent and bounded by the page size.
    await ensureDeliveryProofs(this.prisma, sellerOrderIds);
    const proofs = await readProofs(this.prisma, sellerOrderIds);
    const changesByOrder = new Map<string, Array<{ at: Date; oldPaisa: string | null; newPaisa: string | null; actorUserId: string | null }>>();
    for (const audit of audits) {
      const meta = (audit.metadata ?? {}) as { oldPaisa?: unknown; newPaisa?: unknown };
      const list = changesByOrder.get(audit.targetId) ?? [];
      list.push({
        at: audit.createdAt,
        oldPaisa: meta.oldPaisa == null ? null : String(meta.oldPaisa),
        newPaisa: meta.newPaisa == null ? null : String(meta.newPaisa),
        actorUserId: audit.actorUserId,
      });
      changesByOrder.set(audit.targetId, list);
    }

    let sellerPayoutPaisa = 0n;
    let sellerNetPaisa = 0n;
    let refundsPaisa = 0n;
    let adjustmentsPaisa = 0n;
    let commissionPaisa = 0n;
    let courierCostPaisa = 0n;
    let platformDiscountPaisa = 0n;
    let deliveryFeePaisa = 0n;
    let platformNetPaisa = 0n;
    let platformSubsidyPaisa = 0n;
    let commissionReversedPaisa = 0n;
    let unknownCourierCosts = 0;
    let missingLedgerOrders = 0;
    const orderIds = new Set<string>();
    let customerPaidPaisa = 0n;
    const seenOrders = new Set<string>();

    const rows = orders.map((row) => {
      // Money figures come from the seller ledger, the same rows the seller
      // statement sums, so the two screens can never disagree.
      const entry = ledger.get(row.id);
      const computedBase = row.subtotalPaisa + row.platformFundedDiscountPaisa;
      const computedCommission = row.commissionRateBps > 0 ? (computedBase * BigInt(row.commissionRateBps) + 5000n) / 10000n : 0n;
      const base = entry?.posted ? entry.sale : computedBase;
      const commission = entry?.posted ? entry.commission : computedCommission;
      const refunds = entry?.refunds ?? 0n;
      const adjustments = entry?.adjustments ?? 0n;
      const sellerPayout = base - commission;
      const sellerNet = sellerPayout - refunds + adjustments;
      const customerDelivery = row.shipment?.customerDeliveryChargePaisa ?? row.deliveryFeePaisa;
      const courierCost = row.shipment?.actualCourierChargePaisa ?? null;
      const platformSubsidy = row.deliverySubsidies.reduce((sum, item) => sum + item.platformSharePaisa, 0n);
      const sellerSubsidy = row.deliverySubsidies.reduce((sum, item) => sum + item.sellerSharePaisa, 0n);
      // Refund e ANAN commission ferot dey. ANAN net theke sei ferot bad jay,
      // tai refunded row e net upper bound na, sothik figure dekha jay.
      const proof = proofs.get(row.id);
      const reversed = BigInt(proof?.commissionReversedPaisa ?? "0");
      const netCommission = commission - reversed;
      const platformNet = netCommission + customerDelivery - (courierCost ?? 0n) - row.platformFundedDiscountPaisa - platformSubsidy;
      const changes = changesByOrder.get(row.id) ?? [];

      sellerPayoutPaisa += sellerPayout;
      sellerNetPaisa += sellerNet;
      refundsPaisa += refunds;
      adjustmentsPaisa += adjustments;
      commissionPaisa += commission;
      commissionReversedPaisa += reversed;
      platformDiscountPaisa += row.platformFundedDiscountPaisa;
      deliveryFeePaisa += customerDelivery;
      platformSubsidyPaisa += platformSubsidy;
      platformNetPaisa += platformNet;
      if (courierCost === null) unknownCourierCosts += 1; else courierCostPaisa += courierCost;
      if (!entry?.posted) missingLedgerOrders += 1;
      orderIds.add(row.order.id);
      if (!seenOrders.has(row.order.id)) {
        seenOrders.add(row.order.id);
        customerPaidPaisa += row.order.totalPaisa;
      }

      return {
        sellerOrderId: row.id,
        orderId: row.order.id,
        storeName: row.seller.storeName,
        deliveredAt: row.shipment?.deliveredAt ?? row.updatedAt,
        paymentMethod: row.order.paymentMethod,
        paymentStatus: row.order.paymentStatus,
        customerPaidPaisa: row.order.totalPaisa.toString(),
        sellerBasePaisa: base.toString(),
        commissionPaisa: commission.toString(),
        commissionRateBps: row.commissionRateBps,
        sellerPayoutPaisa: sellerPayout.toString(),
        commissionReversedPaisa: reversed.toString(),
        netCommissionPaisa: netCommission.toString(),
        sellerNetPaisa: sellerNet.toString(),
        refundsPaisa: refunds.toString(),
        adjustmentsPaisa: adjustments.toString(),
        ledgerPosted: Boolean(entry?.posted),
        deliveryFeePaisa: customerDelivery.toString(),
        platformDiscountPaisa: row.platformFundedDiscountPaisa.toString(),
        platformSubsidyPaisa: platformSubsidy.toString(),
        sellerDeliverySharePaisa: sellerSubsidy.toString(),
        loyaltyPointsSpent: row.order.loyaltyPointsSpent,
        loyaltyDiscountPaisa: row.order.loyaltyDiscountPaisa.toString(),
        courierName: row.shipment?.courierName ?? null,
        courierProvider: row.shipment?.provider ?? null,
        courierCostPaisa: courierCost === null ? null : courierCost.toString(),
        courierCostSource: changes.length
          ? "manual"
          : row.shipment?.provider
            ? "booking"
            : courierCost === null ? null : "manual",
        courierChanges: changes.slice(0, 5).map((change) => ({
          at: change.at,
          oldPaisa: change.oldPaisa,
          newPaisa: change.newPaisa,
          actorUserId: change.actorUserId,
        })),
        platformNetPaisa: platformNet.toString(),
        proof: proofs.get(row.id) ?? null,
      };
    });

    return {
      rows,
      totals: {
        orders: orderIds.size,
        sellerOrders: rows.length,
        customerPaidPaisa: customerPaidPaisa.toString(),
        sellerPayoutPaisa: sellerPayoutPaisa.toString(),
        sellerNetPaisa: sellerNetPaisa.toString(),
        refundsPaisa: refundsPaisa.toString(),
        adjustmentsPaisa: adjustmentsPaisa.toString(),
        commissionPaisa: commissionPaisa.toString(),
        commissionReversedPaisa: commissionReversedPaisa.toString(),
        netCommissionPaisa: (commissionPaisa - commissionReversedPaisa).toString(),
        courierCostPaisa: courierCostPaisa.toString(),
        unknownCourierCosts,
        missingLedgerOrders,
        proofDrifted: rows.filter((row) => row.proof?.drifted).length,
        proofUnbalanced: rows.filter((row) => row.proof?.posted && !row.proof.balanced).length,
        proofMissing: rows.filter((row) => !row.proof?.posted).length,
        deliveryFeePaisa: deliveryFeePaisa.toString(),
        platformDiscountPaisa: platformDiscountPaisa.toString(),
        platformSubsidyPaisa: platformSubsidyPaisa.toString(),
        platformNetPaisa: platformNetPaisa.toString(),
      },
      notes: [
        "Customer paid is the order total, counted once per order; other columns are per seller order.",
        "Seller figures come from the seller ledger, so they match the seller's own finance page and statement.",
        "Payment proof freezes every delivery split the moment it posts: customer paid, seller share, courier cost and what ANAN keeps. A row marked as differing means one of those sources changed later.",
        "Courier cost is the courier's own charge from the booking. It is null for a hand-entered shipment.",
        "Platform net = commission − reversed commission + delivery fee the customer paid − courier cost − platform-funded discount − platform delivery subsidy.",
        "Reversed commission is what ANAN returned with refunds. It is read from the payment proof journal (COMMISSION_REVERSED rows), the same entries that freeze every split.",
      ],
    };
  }

  /**
   * Courier payable ledger: courier onujayi total known charge, unknown count
   * ar journal COURIER row er sathe milano. Ekhon report-only — kono payment
   * path khole na, kono notun model lagbe na.
   */
  /**
   * Unified business report for a date range: orders placed, gross sales,
   * commission, refunds and top sellers, all from the same ledger rows the
   * settlement page sums. Range is bounded (max 366 days) and the top-seller
   * list is capped, so an Admin can never turn this into an unbounded scan.
   */
  async businessAnalytics(authorization: string | undefined, query: { from?: string; to?: string } = {}) {
    await this.auth.admin(authorization);
    const parseDate = (value: string | undefined, fallback: Date) => {
      if (!value) return fallback;
      const d = new Date(value);
      return Number.isNaN(d.getTime()) ? fallback : d;
    };
    const now = new Date();
    const to = parseDate(query.to, now);
    let from = parseDate(query.from, new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000));
    if (from > to) from = new Date(to.getTime() - 24 * 60 * 60 * 1000);
    const maxSpanMs = 366 * 24 * 60 * 60 * 1000;
    if (to.getTime() - from.getTime() > maxSpanMs) from = new Date(to.getTime() - maxSpanMs);
    const [byKind, monthlyRows, topCommission, orderGroups] = await Promise.all([
      this.prisma.sellerLedgerEntry.groupBy({
        by: ["kind"],
        where: { createdAt: { gte: from, lte: to } },
        _sum: { amountPaisa: true },
      }),
      this.prisma.$queryRaw<Array<{ month: string; gross: bigint; commission: bigint; refunds: bigint }>>`
        SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month,
               COALESCE(SUM(CASE WHEN "kind" = 'SALE' THEN "amountPaisa" ELSE 0 END), 0)::bigint AS gross,
               COALESCE(SUM(CASE WHEN "kind" = 'COMMISSION' THEN "amountPaisa" ELSE 0 END), 0)::bigint AS commission,
               COALESCE(SUM(CASE WHEN "kind" = 'REFUND' THEN "amountPaisa" ELSE 0 END), 0)::bigint AS refunds
        FROM "SellerLedgerEntry"
        WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
        GROUP BY 1 ORDER BY 1 ASC
      `,
      this.prisma.sellerLedgerEntry.groupBy({
        by: ["sellerId"],
        where: { kind: "COMMISSION", createdAt: { gte: from, lte: to } },
        _sum: { amountPaisa: true },
        orderBy: { _sum: { amountPaisa: "asc" } },
        take: 10,
      }),
      this.prisma.order.groupBy({
        by: ["status"],
        where: { createdAt: { gte: from, lte: to } },
        _count: { _all: true },
        _sum: { totalPaisa: true },
      }),
    ]);
    const kindTotals = new Map(byKind.map((row) => [row.kind, row._sum.amountPaisa ?? 0n]));
    const commissionPaisa = -(kindTotals.get("COMMISSION") ?? 0n);
    const refundsPaisa = -(kindTotals.get("REFUND") ?? 0n);
    const adjustmentsPaisa = kindTotals.get("ADJUSTMENT") ?? 0n;
    const grossSalesPaisa = kindTotals.get("SALE") ?? 0n;
    const ordersByStatus = Object.fromEntries(orderGroups.map((row) => [row.status, {
      count: row._count._all,
      grossPaisa: (row._sum.totalPaisa ?? 0n).toString(),
    }]));
    const totalOrders = orderGroups.reduce((sum, row) => sum + row._count._all, 0);
    const sellerIds = topCommission.map((row) => row.sellerId);
    const sellers = sellerIds.length
      ? await this.prisma.sellerProfile.findMany({
          where: { id: { in: sellerIds } },
          select: { id: true, storeName: true, storeSlug: true },
        })
      : [];
    const sellerById = new Map(sellers.map((row) => [row.id, row]));
    return {
      range: { from: from.toISOString(), to: to.toISOString() },
      totals: {
        orders: totalOrders,
        deliveredOrders: ordersByStatus["DELIVERED"]?.count ?? 0,
        grossSalesPaisa: grossSalesPaisa.toString(),
        commissionPaisa: commissionPaisa.toString(),
        refundsPaisa: refundsPaisa.toString(),
        adjustmentsPaisa: adjustmentsPaisa.toString(),
        netSellerEarningsPaisa: (grossSalesPaisa - commissionPaisa - refundsPaisa + adjustmentsPaisa).toString(),
      },
      ordersByStatus,
      monthly: monthlyRows.map((row) => ({
        month: row.month,
        grossPaisa: row.gross.toString(),
        commissionPaisa: (-row.commission).toString(),
        refundsPaisa: (-row.refunds).toString(),
      })),
      topSellers: topCommission.map((row) => {
        const seller = sellerById.get(row.sellerId);
        return {
          sellerId: row.sellerId,
          storeName: seller?.storeName ?? "Unknown store",
          storeSlug: seller?.storeSlug ?? "",
          commissionPaisa: (-(row._sum.amountPaisa ?? 0n)).toString(),
        };
      }),
    };
  }

  async courierPayable(authorization: string | undefined, limitInput?: number) {
    await this.auth.admin(authorization);
    const limit = Math.min(500, Math.max(1, Number(limitInput) || 200));
    const shipments = await this.prisma.courierShipment.findMany({
      where: { actualCourierChargePaisa: { not: null } },
      orderBy: { deliveredAt: "desc" },
      take: limit,
      select: {
        id: true,
        sellerOrderId: true,
        courierName: true,
        provider: true,
        actualCourierChargePaisa: true,
        deliveredAt: true,
        sellerOrder: { select: { orderId: true, seller: { select: { storeName: true } } } },
      },
    });
    const unknownCount = await this.prisma.courierShipment.count({ where: { actualCourierChargePaisa: null } });
    const ids = shipments.map((row) => row.sellerOrderId);
    const journal = ids.length
      ? await this.prisma.paymentJournalEntry.findMany({
          where: { sellerOrderId: { in: ids }, toAccount: "COURIER" },
          select: { sellerOrderId: true, amountPaisa: true },
        })
      : [];
    const journalByOrder = new Map<string, bigint>();
    for (const row of journal) {
      if (!row.sellerOrderId) continue;
      journalByOrder.set(row.sellerOrderId, (journalByOrder.get(row.sellerOrderId) ?? 0n) + row.amountPaisa);
    }
    const byCourier = new Map<string, { name: string; provider: string | null; shipments: number; knownPaisa: bigint; journalPaisa: bigint; drifted: number }>();
    let totalKnown = 0n;
    let totalJournal = 0n;
    let driftedShipments = 0;
    for (const row of shipments) {
      const known = row.actualCourierChargePaisa ?? 0n;
      const journaled = journalByOrder.get(row.sellerOrderId) ?? 0n;
      const key = `${String(row.provider ?? "")}|${row.courierName ?? ""}`;
      const bucket = byCourier.get(key) ?? { name: row.courierName ?? "Unknown", provider: row.provider ? String(row.provider) : null, shipments: 0, knownPaisa: 0n, journalPaisa: 0n, drifted: 0 };
      bucket.shipments += 1;
      bucket.knownPaisa += known;
      bucket.journalPaisa += journaled;
      if (journaled !== known) { bucket.drifted += 1; driftedShipments += 1; }
      byCourier.set(key, bucket);
      totalKnown += known;
      totalJournal += journaled;
    }
    return {
      rows: [...byCourier.values()].sort((a, b) => (a.knownPaisa < b.knownPaisa ? 1 : -1)).map((row) => ({
        courierName: row.name,
        provider: row.provider,
        shipments: row.shipments,
        knownPayablePaisa: row.knownPaisa.toString(),
        journalPayablePaisa: row.journalPaisa.toString(),
        driftedShipments: row.drifted,
      })),
      totals: {
        shipments: shipments.length,
        unknownShipments: unknownCount,
        knownPayablePaisa: totalKnown.toString(),
        journalPayablePaisa: totalJournal.toString(),
        driftedShipments,
      },
      notes: [
        "Known payable = CourierShipment.actualCourierChargePaisa er jogfol, courier/provider onujayi group kora.",
        "Journal payable = payment proof journal er COURIER account e ja post hoyeche. Dujon mil na thakle drifted count bare — ledger repair diye thik kora jay.",
        "Unknown shipments er charge ekhono jana jayni. Segulo payable te dhora hoyna.",
      ],
    };
  }

  /** Split report er CSV. Paisa integer thake, jate spreadsheet e cents na hare. */
  async moneySplitCsv(authorization: string | undefined, limitInput?: number) {
    const report = await this.moneySplit(authorization, limitInput ?? 100);
    const escape = (value: unknown) => {
      const text = value === null || value === undefined ? "" : String(value);
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const header = [
      "sellerOrderId", "orderId", "storeName", "deliveredAt", "paymentMethod", "paymentStatus",
      "customerPaidPaisa", "sellerBasePaisa", "commissionPaisa", "commissionReversedPaisa", "netCommissionPaisa", "commissionRateBps",
      "sellerPayoutPaisa", "sellerNetPaisa", "refundsPaisa", "adjustmentsPaisa", "deliveryFeePaisa",
      "platformDiscountPaisa", "platformSubsidyPaisa", "courierName", "courierProvider", "courierCostPaisa", "courierCostSource",
      "platformNetPaisa", "ledgerPosted", "proofPosted", "proofBalanced", "proofDrifted",
      "proofCustomerPaidPaisa", "proofSellerPayoutPaisa", "proofCourierCostPaisa", "proofAnanEarnedPaisa", "proofRefundedPaisa", "proofCommissionReversedPaisa",
    ];
    const lines = [header.join(",")];
    for (const row of report.rows) {
      lines.push([
        row.sellerOrderId, row.orderId, row.storeName, row.deliveredAt instanceof Date ? row.deliveredAt.toISOString() : row.deliveredAt,
        row.paymentMethod, row.paymentStatus, row.customerPaidPaisa, row.sellerBasePaisa, row.commissionPaisa,
        row.commissionReversedPaisa, row.netCommissionPaisa, row.commissionRateBps, row.sellerPayoutPaisa, row.sellerNetPaisa,
        row.refundsPaisa, row.adjustmentsPaisa, row.deliveryFeePaisa, row.platformDiscountPaisa, row.platformSubsidyPaisa,
        row.courierName ?? "", row.courierProvider ?? "", row.courierCostPaisa ?? "", row.courierCostSource ?? "",
        row.platformNetPaisa, row.ledgerPosted ? "true" : "false",
        row.proof?.posted ? "true" : "false", row.proof?.balanced ? "true" : "false", row.proof?.drifted ? "true" : "false",
        row.proof?.customerPaidPaisa ?? "", row.proof?.sellerPayoutPaisa ?? "", row.proof?.courierCostPaisa ?? "",
        row.proof?.ananEarnedPaisa ?? "", row.proof?.refundedPaisa ?? "", row.proof?.commissionReversedPaisa ?? "",
      ].map(escape).join(","));
    }
    return { csv: lines.join("\n"), filename: `money-split-${new Date().toISOString().slice(0, 10)}.csv`, rows: report.rows.length };
  }

  /**
   * Ledger repair tool (Admin-only): dry-run default. Missing ledger backfill,
   * delivery proof, refund proof (incl. COMMISSION_REVERSED) rebuild kore.
   * Frozen row kokhono edit kore na — shudhu missing row post kore, tai
   * dobar chalaleo safe. Proti apply ekta audit row lekhe.
   */
  async repairLedger(authorization: string | undefined, input: { apply?: boolean; sellerOrderId?: string; limit?: number } = {}) {
    const actor = await this.auth.admin(authorization);
    const apply = Boolean(input.apply);
    const limit = Math.min(200, Math.max(1, Number(input.limit) || 100));
    const where: Prisma.SellerOrderWhereInput = input.sellerOrderId
      ? { id: input.sellerOrderId }
      : { status: "DELIVERED" };
    const orders = await this.prisma.sellerOrder.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: { id: true, sellerId: true, status: true, ledgerEntries: { select: { kind: true } } },
    });
    const ids = orders.map((row) => row.id);
    const proofsBefore = await readProofs(this.prisma, ids);
    const missingLedger = orders.filter((row) => !row.ledgerEntries.some((entry) => entry.kind === "SALE"));
    const missingProof = ids.filter((id) => !proofsBefore.get(id)?.posted);
    const drifted = ids.filter((id) => proofsBefore.get(id)?.drifted);
    const refundOrders = orders.filter((row) => row.ledgerEntries.some((entry) => entry.kind === "REFUND"));
    let ledgerPosted = 0;
    let proofsPosted = 0;
    let refundProofsPosted = 0;
    if (apply) {
      const sellerService = new SellerFinanceService(this.prisma, this.auth);
      for (const row of missingLedger) {
        const result = await this.prisma.$transaction(async (tx) => {
          await lockAdminSessionForWrite(tx, actor.sessionId);
          return sellerService.recordDelivered(tx, row.id);
        }, { isolationLevel: "Serializable" });
        if ("posted" in result && result.posted) ledgerPosted += 1;
      }
      proofsPosted = await ensureDeliveryProofs(this.prisma, ids, { sessionId: actor.sessionId });
      for (const row of refundOrders) {
        refundProofsPosted += await ensureRefundProofs(this.prisma, row.id, { sessionId: actor.sessionId });
      }
      // Late courier cost thakle sei proof o post koro.
      for (const id of ids) {
        await this.prisma.$transaction(async (tx) => {
          await lockAdminSessionForWrite(tx, actor.sessionId);
          await postCourierCostLate(tx, id);
        });
      }
      await this.prisma.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "LEDGER_REPAIR_APPLIED",
          targetType: "LEDGER_REPAIR",
          targetId: input.sellerOrderId ?? "batch",
          metadata: { scanned: ids.length, missingLedger: missingLedger.length, missingProof: missingProof.length, drifted: drifted.length, ledgerPosted, proofsPosted, refundProofsPosted },
        },
      });
    }
    const proofsAfter = apply ? await readProofs(this.prisma, ids) : proofsBefore;
    return {
      mode: apply ? "apply" : "dry-run",
      scanned: ids.length,
      missingLedgerOrders: missingLedger.length,
      missingProofOrders: missingProof.length,
      driftedOrders: drifted.length,
      refundOrders: refundOrders.length,
      ledgerPosted,
      proofsPosted,
      refundProofsPosted,
      remainingDrifted: ids.filter((id) => proofsAfter.get(id)?.drifted).length,
      remainingMissingProof: ids.filter((id) => !proofsAfter.get(id)?.posted).length,
      note: apply
        ? "Repair applied. Frozen journal rows edit hoyni — shudhu missing ledger/proof row post hoyeche. Aborting? Audit log e LEDGER_REPAIR_APPLIED row dekho."
        : "Dry-run: kichui lekha hoyni. Apply korte body te { apply: true } pathao.",
    };
  }

  /**
   * Record or correct the courier's own charge. Every write leaves an audit row
   * with the old and new value, so a wrong figure can always be traced.
   */
  async setCourierCost(authorization: string | undefined, sellerOrderId: string, input: { courierCostPaisa: number }) {
    const actor = await this.auth.admin(authorization);
    const value = Number(input.courierCostPaisa);
    if (!Number.isInteger(value) || value < 0 || value > 10_000_000) {
      throw new BadRequestException("Courier cost must be a whole number of paisa between 0 and 10,000,000 (৳0–৳100,000).");
    }
    const shipment = await this.prisma.courierShipment.findUnique({
      where: { sellerOrderId },
      select: { id: true, actualCourierChargePaisa: true, provider: true },
    });
    if (!shipment) throw new NotFoundException("This seller order has no courier shipment yet. Book the parcel first.");
    const previous = shipment.actualCourierChargePaisa;
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
      const saved = await tx.courierShipment.update({
        where: { id: shipment.id },
        data: { actualCourierChargePaisa: BigInt(value) },
        select: { sellerOrderId: true, actualCourierChargePaisa: true },
      });
      await postCourierCostLate(tx, sellerOrderId);
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.userId,
          action: previous === null ? "COURIER_COST_SET" : "COURIER_COST_CHANGED",
          targetType: "COURIER_COST",
          targetId: sellerOrderId,
          metadata: {
            shipmentId: shipment.id,
            oldPaisa: previous === null ? null : previous.toString(),
            newPaisa: saved.actualCourierChargePaisa?.toString() ?? null,
            bookingProvider: shipment.provider,
          },
        },
      });
      return saved;
    });
    return {
      sellerOrderId: updated.sellerOrderId,
      courierCostPaisa: (updated.actualCourierChargePaisa ?? 0n).toString(),
      previousPaisa: previous === null ? null : previous.toString(),
      message: previous === null
        ? "Courier cost saved for this shipment. The change is in the Admin audit log."
        : `Courier cost changed from ${previous.toString()} to ${value} paisa. The change is in the Admin audit log.`,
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
      await lockAdminSessionForWrite(tx, actor.sessionId);
      const payout = await tx.sellerPayout.findUnique({ where: { id }, include: { seller: { select: { storeName: true } } } });
      if (!payout) throw new NotFoundException("Payout request not found.");
      // Serialise with every other writer of this seller's balance (refund
      // debit, subsidy reversal debit, payout request).
      await lockSellerBalance(tx, payout.sellerId);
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
        // Coverage guard: the payout must still be backed by the seller's
        // whole un-withdrawn balance, not only by the entries it claimed. A
        // refund that posted after the sweep is unassigned, so without this
        // check the seller would be paid the refunded money as well.
        const coveragePaisa = await payoutCoveragePaisa(tx, payout.sellerId, id, now);
        if (coveragePaisa < payout.amountPaisa) {
          throw new ConflictException(
            "This payout is no longer covered: a refund or reversal recorded after the request took the seller balance below the payout amount. Reject the payout so the seller can request the lower amount.",
          );
        }
        status = "PAID";
      }
      // Conditional status claim: only the transaction that still sees the
      // payout in the state it read may transition it. A concurrent review
      // (for example APPROVE racing REJECT) loses with count 0 instead of
      // silently overwriting the winner.
      const claimed = await tx.sellerPayout.updateMany({
        where: { id, status: payout.status },
        data: {
          status,
          reviewedAt: now,
          reviewedByUserId: actor.userId,
          ...(action === "REJECT" ? { rejectionReason, note: note || payout.note } : {}),
          ...(action === "APPROVE" ? { note: note || payout.note } : {}),
          ...(action === "PAID" ? { paidAt: now, payoutReference, note: note || payout.note } : {}),
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException("This payout was already reviewed. Refresh the payout list and try again.");
      }
      const updated = await tx.sellerPayout.findUniqueOrThrow({ where: { id } });
      if (!updated) throw new ConflictException("This payout was already reviewed. Refresh the payout list and try again.");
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
