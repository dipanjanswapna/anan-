/**
 * Coupon reservation vs payment failure (Item 9, follow-up).
 *
 * A reservation that never got paid is released back to capacity when the
 * payment fails or the order is cancelled. The release must be exactly
 * once: a second release attempt (for example the payment-window sweep
 * racing the cancel) must not restore the usage counter again.
 *
 * The fake tx emulates a stale read: findMany keeps returning the
 * redemption with its original status, while the conditional status
 * claim sees the row was already moved out of that status.
 */
import { PromotionsService } from "./promotions.service";

type Call = { where: Record<string, unknown>; data: Record<string, unknown> };

function setup(redemptionStatus: string, restoreOnRefund: boolean) {
  const redemption = {
    id: "r1",
    orderKey: "PHYSICAL:o1",
    status: redemptionStatus,
    discountPaisa: 500,
    campaignId: "c1",
    promoCodeId: null,
    campaign: { id: "c1", restoreOnRefund },
  };
  const counterCalls: Call[] = [];
  const tx = {
    promoRedemption: {
      // Stale read: always reports the original status.
      findMany: jest.fn(async () => [{ ...redemption, status: redemptionStatus }]),
      updateMany: jest.fn(async ({ where, data }: Call) => {
        if (where.id !== undefined && where.id !== redemption.id) return { count: 0 };
        if (where.status !== undefined && where.status !== redemption.status) return { count: 0 };
        redemption.status = (data.status as string);
        return { count: 1 };
      }),
      update: jest.fn(async () => ({ count: 1 })),
    },
    discountUsageCounter: {
      updateMany: jest.fn(async (call: Call) => {
        counterCalls.push(call);
        return { count: 1 };
      }),
    },
  };
  const service = new PromotionsService(undefined as never, undefined as never, undefined as never);
  return { service, tx, redemption, counterCalls };
}

describe("PromotionsService.release", () => {
  it("releases a reservation that never got paid, exactly once", async () => {
    const { service, tx, redemption, counterCalls } = setup("RESERVED", false);
    const first = await service.release(tx as never, "PHYSICAL:o1", { reason: "ORDER_CANCELLED" });
    const second = await service.release(tx as never, "PHYSICAL:o1", { reason: "ORDER_CANCELLED" });
    expect(first).toBe(1);
    expect(second).toBe(0);
    expect(redemption.status).toBe("RELEASED");
    expect(counterCalls.length).toBe(1);
    expect(counterCalls[0].where).toEqual({ scopeKey: "campaign:c1", usedCount: { gt: 0 } });
    // the second release attempt probes the claim and sees count 0
    expect(tx.promoRedemption.updateMany).toHaveBeenCalledTimes(2);
  });

  it("does not restore a redeemed usage when refund is requested but the campaign refuses", async () => {
    const { service, tx, redemption, counterCalls } = setup("REDEEMED", false);
    const released = await service.release(tx as never, "PHYSICAL:o1", { reason: "REFUND", refund: true });
    expect(released).toBe(0);
    expect(redemption.status).toBe("REDEEMED");
    expect(counterCalls.length).toBe(0);
    expect(tx.promoRedemption.updateMany).not.toHaveBeenCalled();
  });
});
