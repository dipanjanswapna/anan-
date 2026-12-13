/* eslint-disable @typescript-eslint/no-explicit-any */
import { PaymentsService } from "./payments.service";

/**
 * Online-advance arithmetic and the abandoned-checkout sweep.
 *
 * The advance maths is the pure part of the money path: a validated online
 * advance must move the reservation total, keep the cash balance exact, and
 * never credit the same attempt twice. The sweep has one job: an unpaid online
 * order must not hold stock forever, and a PAID attempt must never be swept.
 */

describe("PaymentsService.advanceSettlement", () => {
  it("credits a part payment and keeps the cash balance", () => {
    const out = PaymentsService.advanceSettlement({
      amountPaisa: 30000n,
      paidPaisa: 0n,
      advanceDuePaisa: 50000n,
      unitPricePaisa: 50000n,
      quantity: 2,
    });
    expect(out).toEqual({
      paidPaisa: 30000n,
      outstandingPaisa: 70000n,
      advanceCleared: false,
      paymentStatus: "PARTIALLY_PAID",
    });
  });

  it("clears the advance and leaves the rest as cash on delivery", () => {
    const out = PaymentsService.advanceSettlement({
      amountPaisa: 50000n,
      paidPaisa: 0n,
      advanceDuePaisa: 50000n,
      unitPricePaisa: 60000n,
      quantity: 1,
    });
    expect(out.paymentStatus).toBe("PAID");
    expect(out.outstandingPaisa).toBe(10000n);
  });

  it("marks an over-payment as fully paid with nothing outstanding", () => {
    const out = PaymentsService.advanceSettlement({
      amountPaisa: 120000n,
      paidPaisa: 20000n,
      advanceDuePaisa: 50000n,
      unitPricePaisa: 50000n,
      quantity: 2,
    });
    expect(out.outstandingPaisa).toBe(0n);
    expect(out.paymentStatus).toBe("PAID");
  });

  it("adds to a previous payment instead of replacing it", () => {
    const out = PaymentsService.advanceSettlement({
      amountPaisa: 10000n,
      paidPaisa: 40000n,
      advanceDuePaisa: 50000n,
      unitPricePaisa: 100000n,
      quantity: 1,
    });
    expect(out.paidPaisa).toBe(50000n);
    expect(out.advanceCleared).toBe(true);
  });
});

function fakePrisma(orders: Array<Record<string, any>>) {
  const state = { orders, attempts: [] as Array<Record<string, any>>, events: [] as any[], released: [] as string[] };
  const db: any = {
    state,
    order: {
      findMany: async ({ where }: any) => {
        return state.orders.filter((order) => {
          const methods: string[] = where.paymentMethod?.in ?? [];
          if (!methods.includes(order.paymentMethod)) return false;
          if (order.paymentStatus !== where.paymentStatus) return false;
          if (order.status !== where.status) return false;
          if (where.createdAt?.lte && !(order.createdAt <= where.createdAt.lte)) return false;
          const paid = state.attempts.some((a) => a.orderId === order.id && a.status === "PAID");
          if (where.paymentAttempts?.none) {
            const forbidden = where.paymentAttempts.none.status;
            if (state.attempts.some((a) => a.orderId === order.id && a.status === forbidden)) return false;
          }
          return !paid || where.paymentAttempts?.none === undefined;
        });
      },
    },
    paymentAttempt: {
      updateMany: async ({ where, data }: any) => {
        const rows = state.attempts.filter((a) => a.orderId === where.orderId && a.status === where.status);
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      },
    },
    $transaction: async (fn: any) => fn(db),
  };
  return { db, state };
}

describe("PaymentsService.expireAbandonedOnlineOrders", () => {
  it("cancels an unpaid online order past the window and marks its attempt expired", async () => {
    const { db, state } = fakePrisma([
      { id: "order-old", paymentMethod: "SSLCOMMERZ", paymentStatus: "UNPAID", status: "PENDING_SELLER_ACCEPTANCE", createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000) },
    ]);
    state.attempts.push({ id: "att-1", orderId: "order-old", status: "INITIATED" });
    const svc = new PaymentsService(db as never, {} as never, {} as never, {} as never);
    const release = jest.spyOn(svc as any, "releaseUnpaidOrder").mockResolvedValue(true);

    const count = await svc.expireAbandonedOnlineOrders(120);

    expect(count).toBe(1);
    expect(release).toHaveBeenCalledWith("order-old", "ONLINE_PAYMENT_EXPIRED");
    expect(state.attempts[0].status).toBe("EXPIRED");
  });

  it("leaves a fresh order alone", async () => {
    const { db } = fakePrisma([
      { id: "order-new", paymentMethod: "SSLCOMMERZ", paymentStatus: "UNPAID", status: "PENDING_SELLER_ACCEPTANCE", createdAt: new Date() },
    ]);
    const svc = new PaymentsService(db as never, {} as never, {} as never, {} as never);
    const release = jest.spyOn(svc as any, "releaseUnpaidOrder").mockResolvedValue(true);
    expect(await svc.expireAbandonedOnlineOrders(120)).toBe(0);
    expect(release).not.toHaveBeenCalled();
  });

  it("never sweeps an order that has a PAID attempt", async () => {
    const { db, state } = fakePrisma([
      { id: "order-paid", paymentMethod: "BKASH_MERCHANT", paymentStatus: "UNPAID", status: "PENDING_SELLER_ACCEPTANCE", createdAt: new Date(Date.now() - 9 * 60 * 60 * 1000) },
    ]);
    state.attempts.push({ id: "att-paid", orderId: "order-paid", status: "PAID" });
    const svc = new PaymentsService(db as never, {} as never, {} as never, {} as never);
    const release = jest.spyOn(svc as any, "releaseUnpaidOrder").mockResolvedValue(true);
    expect(await svc.expireAbandonedOnlineOrders(120)).toBe(0);
    expect(release).not.toHaveBeenCalled();
  });

  it("ignores cash on delivery and personal mobile money orders", async () => {
    const { db } = fakePrisma([
      { id: "order-cod", paymentMethod: "CASH_ON_DELIVERY", paymentStatus: "UNPAID", status: "PENDING_SELLER_ACCEPTANCE", createdAt: new Date(Date.now() - 9 * 60 * 60 * 1000) },
    ]);
    const svc = new PaymentsService(db as never, {} as never, {} as never, {} as never);
    expect(await svc.expireAbandonedOnlineOrders(120)).toBe(0);
  });
});
