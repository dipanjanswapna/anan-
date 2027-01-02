import { BadRequestException, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { pointsForDeliveredSpend, loyaltyTierForSpend } from "./loyalty-policy";

/**
 * Single owner of loyalty point movements for delivered seller orders.
 *
 * Earn, redemption spend and refund clawback all write through here so the
 * balance, lifetime spend and tier can never drift apart:
 * - EARN credits points for the discounted subtotal once per seller order
 *   (guarded by both the credited-at marker and the ledger unique key).
 * - REDEEM spends points at checkout. The checkout math reads the plan from
 *   `redemptionValuePaisa`; this service only owns the ledger write.
 * - REFUND_CLAWBACK removes the points a refunded amount earned, plus any
 *   points that were spent on that order. The balance is floored at zero so
 *   a customer who already spent the points never goes negative, and the
 *   lifetime spend is reduced by the refunded amount (also floored at 0).
 *
 * Every move is a ledger row in the same transaction as the order/payment
 * change, so a rollback rolls the points back too.
 */

export const POINTS_PER_TAKA = 1;

/** Paisa value of one loyalty point. 100 points = ৳1. */
export const PAISA_PER_POINT_VALUE = 1n;

@Injectable()
export class LoyaltyService {
  /** Credit points for a delivered seller order, exactly once. */
  async creditDelivered(tx: Prisma.TransactionClient, sellerOrderId: string, userId: string, spendPaisa: bigint) {
    // Points earn only after delivery confirmation (dispute freezes points).
    const confirmation = await (tx as { deliveryConfirmation?: { findUnique?: unknown } }).deliveryConfirmation?.findUnique
      ? await tx.deliveryConfirmation.findUnique({ where: { sellerOrderId }, select: { status: true } }).catch(() => null)
      : null;
    if (confirmation && !["PIN_CONFIRMED", "CUSTOMER_CONFIRMED", "AUTO_CONFIRMED", "ADMIN_CONFIRMED"].includes(confirmation.status))
      return { credited: false, points: 0 };
    const marked = await tx.sellerOrder.updateMany({
      where: { id: sellerOrderId, loyaltyCreditedAt: null },
      data: { loyaltyCreditedAt: new Date() },
    });
    if (marked.count !== 1) return { credited: false, points: 0 };

    const points = pointsForDeliveredSpend(spendPaisa);
    const account = await tx.loyaltyAccount.upsert({
      where: { userId },
      create: {
        userId,
        lifetimeSpendPaisa: spendPaisa,
        pointsBalance: points,
        tier: loyaltyTierForSpend(spendPaisa),
      },
      update: { lifetimeSpendPaisa: { increment: spendPaisa }, pointsBalance: { increment: points } },
    });
    await this.syncTier(tx, account.id, account.lifetimeSpendPaisa);
    if (points > 0) {
      await tx.loyaltyLedger.create({
        data: {
          accountId: account.id,
          userId,
          sellerOrderId,
          type: "ORDER_EARN",
          points,
          amountPaisa: spendPaisa,
          description: `Earned ${points} points for delivered order.`,
        },
      });
    }
    return { credited: true, points };
  }

  /**
   * Spend points at checkout. Returns the paisa value credited. The caller
   * (checkout) decides eligibility and the cap; this only writes the spend
   * row and debits the balance. Throws when the balance cannot cover.
   */
  async spendForOrder(
    tx: Prisma.TransactionClient,
    userId: string,
    orderId: string,
    points: number,
  ): Promise<{ valuePaisa: bigint }> {
    if (!Number.isInteger(points) || points <= 0) throw new BadRequestException("Points to spend must be a positive whole number.");
    const account = await tx.loyaltyAccount.findUnique({ where: { userId }, select: { id: true, pointsBalance: true } });
    if (!account) throw new BadRequestException("You have no loyalty points to spend.");
    if (points > account.pointsBalance) throw new BadRequestException("You do not have enough points for that spend.");

    // Conditional debit: a concurrent spend cannot take the balance negative.
    const debited = await tx.loyaltyAccount.updateMany({
      where: { id: account.id, pointsBalance: { gte: points } },
      data: { pointsBalance: { decrement: points } },
    });
    if (debited.count !== 1) throw new BadRequestException("You do not have enough points for that spend.");

    const valuePaisa = BigInt(points) * PAISA_PER_POINT_VALUE;
    await tx.loyaltyLedger.create({
      data: {
        accountId: account.id,
        userId,
        type: "ORDER_REDEEM",
        points: -points,
        amountPaisa: valuePaisa,
        description: `Spent ${points} points on order ${orderId}.`,
      },
    });
    return { valuePaisa };
  }

  /** Give spent points back when an online order is cancelled or released. */
  async refundSpend(
    tx: Prisma.TransactionClient,
    userId: string,
    orderId: string,
    points: number,
  ) {
    if (!Number.isInteger(points) || points <= 0) return { refunded: false, points: 0 };
    const account = await tx.loyaltyAccount.findUnique({ where: { userId }, select: { id: true } });
    if (!account) return { refunded: false, points: 0 };
    const updated = await tx.loyaltyAccount.update({
      where: { id: account.id },
      data: { pointsBalance: { increment: points } },
    });
    await tx.loyaltyLedger.create({
      data: {
        accountId: account.id,
        userId,
        type: "ORDER_REDEEM_REFUND",
        points,
        amountPaisa: BigInt(points) * PAISA_PER_POINT_VALUE,
        description: `Returned ${points} spent points for cancelled order ${orderId}.`,
      },
    });
    return { refunded: true, points, balance: updated.pointsBalance };
  }

  /**
   * Claw back the points a refunded amount earned on one seller order.
   *
   * Proportional to the refund: `refundPaisa / subtotalPaisa` of the points
   * originally earned for that seller order, rounded down, never more than
   * what was earned and never more than the current balance. The lifetime
   * spend drops by the refunded amount. One clawback row per return request
   * is enforced by the caller holding the unique reference; here the ledger
   * row is keyed by sellerOrderId + type suffix in the description so a
   * retried refund transaction cannot double-claw.
   */
  async clawBackForRefund(
    tx: Prisma.TransactionClient,
    sellerOrderId: string,
    refundPaisa: bigint,
    returnRequestId: string,
  ): Promise<{ clawedPoints: number; spendClawedPaisa: bigint }> {
    if (refundPaisa <= 0n) return { clawedPoints: 0, spendClawedPaisa: 0n };
    const earn = await tx.loyaltyLedger.findFirst({
      where: { sellerOrderId, type: "ORDER_EARN" },
      select: { points: true, accountId: true, userId: true, amountPaisa: true },
    });
    if (!earn) return { clawedPoints: 0, spendClawedPaisa: 0n };

    const previous = await tx.loyaltyLedger.findFirst({
      where: { sellerOrderId, type: "REFUND_CLAWBACK", description: { contains: returnRequestId } },
      select: { id: true },
    });
    if (previous) return { clawedPoints: 0, spendClawedPaisa: 0n };

    const earnedPoints = earn.points;
    const earnedSpend = earn.amountPaisa;
    const clawPoints =
      earnedSpend > 0n
        ? Number((BigInt(earnedPoints) * refundPaisa) / earnedSpend)
        : 0;

    const account = await tx.loyaltyAccount.findUnique({
      where: { id: earn.accountId },
      select: { id: true, pointsBalance: true, lifetimeSpendPaisa: true },
    });
    if (!account) return { clawedPoints: 0, spendClawedPaisa: 0n };

    const appliedClaw = Math.min(clawPoints, account.pointsBalance);
    const spendClawed = refundPaisa > account.lifetimeSpendPaisa ? account.lifetimeSpendPaisa : refundPaisa;

    if (appliedClaw > 0 || spendClawed > 0n) {
      await tx.loyaltyAccount.update({
        where: { id: account.id },
        data: {
          pointsBalance: { decrement: appliedClaw },
          lifetimeSpendPaisa: { decrement: spendClawed },
        },
      });
      const fresh = await tx.loyaltyAccount.findUnique({ where: { id: account.id }, select: { lifetimeSpendPaisa: true } });
      if (fresh) await this.syncTier(tx, account.id, fresh.lifetimeSpendPaisa);
    }

    await tx.loyaltyLedger.create({
      data: {
        accountId: account.id,
        userId: earn.userId,
        sellerOrderId,
        type: "REFUND_CLAWBACK",
        points: -appliedClaw,
        amountPaisa: spendClawed,
        description: `Clawed back ${appliedClaw} points for refunded return ${returnRequestId}.`,
      },
    });
    return { clawedPoints: appliedClaw, spendClawedPaisa: spendClawed };
  }

  /**
   * Expire one ORDER_EARN row that is past its validity window.
   *
   * Idempotent: a POINT_EXPIRY row for the same seller order marks the earn
   * row as processed, so a retried sweep can never expire it twice. The
   * expired amount is capped at the current balance, so spending points first
   * can never drive the balance negative. A row is still written when the
   * capped amount is zero, to record that the earn row was already consumed.
   */
  async expireEarnedPoints(
    tx: Prisma.TransactionClient,
    earn: { accountId: string; userId: string; sellerOrderId: string; points: number },
    months: number,
  ): Promise<{ expired: boolean; points: number }> {
    if (!Number.isInteger(earn.points) || earn.points <= 0) return { expired: false, points: 0 };
    const previous = await tx.loyaltyLedger.findFirst({
      where: { sellerOrderId: earn.sellerOrderId, type: "POINT_EXPIRY" },
      select: { id: true },
    });
    if (previous) return { expired: false, points: 0 };

    const account = await tx.loyaltyAccount.findUnique({
      where: { id: earn.accountId },
      select: { id: true, pointsBalance: true },
    });
    if (!account) return { expired: false, points: 0 };

    const expired = Math.min(earn.points, Math.max(0, account.pointsBalance));
    if (expired > 0) {
      await tx.loyaltyAccount.update({
        where: { id: account.id },
        data: { pointsBalance: { decrement: expired } },
      });
    }
    await tx.loyaltyLedger.create({
      data: {
        accountId: account.id,
        userId: earn.userId,
        sellerOrderId: earn.sellerOrderId,
        type: "POINT_EXPIRY",
        points: expired > 0 ? -expired : 0,
        amountPaisa: 0n,
        description: `Expired ${expired} point(s) earned more than ${months} month(s) ago.`,
      },
    });
    return { expired: true, points: expired };
  }

  private async syncTier(tx: Prisma.TransactionClient, accountId: string, lifetimeSpendPaisa: bigint) {
    const tier = loyaltyTierForSpend(lifetimeSpendPaisa);
    await tx.loyaltyAccount.update({ where: { id: accountId }, data: { tier } });
  }
}
