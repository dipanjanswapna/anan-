/**
 * Order cancel vs payment callback (Item 9, follow-up).
 *
 * The audit traced this pair to the shared invariants:
 * - A cancel may only transition an order that is still in a cancellable
 *   status; the order status write is now a conditional claim, so a cancel
 *   that loses a race fails instead of overwriting the newer state.
 * - A payment callback may only mark an order paid when the order exists
 *   and is not cancelled; a cancelled order stays cancelled.
 *
 * The fake tx below emulates the database primitives the services rely
 * on: conditional `updateMany` with count semantics and a stale read for
 * `findFirst`. A test fails when the service stops using the guard it
 * claims to use.
 */
import { BadRequestException, ConflictException } from "@nestjs/common";
import { CustomerCommerceService } from "./customers/customer-commerce.service";
import { claimOrderPaymentPaid } from "../database/order-payment";

const AUTH = "Bearer " + "x".repeat(40);

// ---------------------------------------------------------------------------
// claimOrderPaymentPaid
// ---------------------------------------------------------------------------

function orderClaimTx(row: { id: string; status: string; paymentStatus: string } | undefined) {
  return {
    order: {
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        if (!row) return { count: 0 };
        if (where.id !== undefined && row.id !== where.id) return { count: 0 };
        const notPaid = (where.paymentStatus as { not?: string } | undefined)?.not;
        if (notPaid && row.paymentStatus === notPaid) return { count: 0 };
        const notCancelled = (where.status as { not?: string } | undefined)?.not;
        if (notCancelled && row.status === notCancelled) return { count: 0 };
        row.paymentStatus = data.paymentStatus as string;
        return { count: 1 };
      }),
      findUnique: jest.fn(async () => row ?? null),
    },
  };
}

describe("order cancel vs payment callback: payment claim guard", () => {
  it("a cancelled order is never marked paid", async () => {
    const row = { id: "o1", status: "CANCELLED", paymentStatus: "UNPAID" };
    const tx = orderClaimTx(row);
    await expect(claimOrderPaymentPaid(tx as never, "o1")).rejects.toBeInstanceOf(ConflictException);
    expect(row.paymentStatus).toBe("UNPAID");
  });

  it("a live order is marked paid", async () => {
    const row = { id: "o1", status: "PENDING_SELLER_ACCEPTANCE", paymentStatus: "UNPAID" };
    const tx = orderClaimTx(row);
    await expect(claimOrderPaymentPaid(tx as never, "o1")).resolves.toBeUndefined();
    expect(row.paymentStatus).toBe("PAID");
  });

  it("an already paid order is a no-op", async () => {
    const row = { id: "o1", status: "PROCESSING", paymentStatus: "PAID" };
    const tx = orderClaimTx(row);
    await expect(claimOrderPaymentPaid(tx as never, "o1")).resolves.toBeUndefined();
    expect(row.paymentStatus).toBe("PAID");
  });

  it("a missing order fails the claim", async () => {
    const tx = orderClaimTx(undefined);
    await expect(claimOrderPaymentPaid(tx as never, "o1")).rejects.toBeInstanceOf(ConflictException);
  });
});

// ---------------------------------------------------------------------------
// cancelOrder conditional transitions
// ---------------------------------------------------------------------------

function cancelHarness({
  snapshot,
  storeOrder,
  storeSellerOrders,
}: {
  snapshot: Record<string, unknown>;
  storeOrder: { id: string; status: string; paymentStatus: string };
  storeSellerOrders: Array<{ orderId: string; status: string }>;
}) {
  const state = {
    order: storeOrder,
    sellerOrders: storeSellerOrders.map((row) => ({ ...row })),
  };
  const tx = {
    // Session-revocation guard: lock + live-session re-check inside the tx.
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => ({ id: "s1", userId: "u1" })) },
    order: {
      findFirst: jest.fn(async () => snapshot),
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const row = state.order;
        if (where.id !== undefined && row.id !== where.id) return { count: 0 };
        const allowed = (where.status as { in?: string[] } | undefined)?.in;
        if (allowed && !allowed.includes(row.status)) return { count: 0 };
        row.status = data.status as string;
        return { count: 1 };
      }),
      // Emulates the old unconditional order update, so a test can show
      // that the cancel overwrites a newer order status when the service
      // still uses it.
      update: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const row = state.order;
        if (where.id !== undefined && row.id !== where.id) return { count: 1 };
        row.status = data.status as string;
        return { count: 1 };
      }),
    },
    sellerOrder: {
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const allowed = (where.status as { in?: string[] } | undefined)?.in ?? [];
        let count = 0;
        for (const row of state.sellerOrders) {
          if (row.orderId === where.orderId && allowed.includes(row.status)) {
            row.status = data.status as string;
            count += 1;
          }
        }
        return { count };
      }),
    },
    orderEvent: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "s1", userId: "u1" })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
  };
  const promotions = { release: jest.fn(async () => ({})) };
  const service = new CustomerCommerceService(prisma as never, {} as never, promotions as never, {} as never);
  return { service, state };
}

const PENDING_ORDER_SNAPSHOT = {
  id: "o1",
  userId: "u1",
  status: "PENDING_SELLER_ACCEPTANCE",
  paymentStatus: "UNPAID",
  sellerOrders: [{ orderId: "o1", id: "so1", status: "PENDING_ACCEPTANCE", items: [] }],
};

describe("order cancel vs payment callback: cancel transitions", () => {
  it("refuses to cancel an order whose payment is already PAID", async () => {
    const snapshot = { ...PENDING_ORDER_SNAPSHOT, paymentStatus: "PAID" };
    const { service } = cancelHarness({
      snapshot,
      storeOrder: { id: "o1", status: "PENDING_SELLER_ACCEPTANCE", paymentStatus: "PAID" },
      storeSellerOrders: [{ orderId: "o1", status: "PENDING_ACCEPTANCE" }],
    });
    await expect(service.cancelOrder(AUTH, "o1")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("still cancels a pending order and cancels its seller orders", async () => {
    const { service, state } = cancelHarness({
      snapshot: PENDING_ORDER_SNAPSHOT,
      storeOrder: { id: "o1", status: "PENDING_SELLER_ACCEPTANCE", paymentStatus: "UNPAID" },
      storeSellerOrders: [{ orderId: "o1", status: "PENDING_ACCEPTANCE" }],
    });
    await expect(service.cancelOrder(AUTH, "o1")).resolves.toEqual({
      cancelled: true,
      replayed: false,
      message: "Order cancelled and reserved stock restored.",
    });
    expect(state.order.status).toBe("CANCELLED");
    expect(state.sellerOrders[0].status).toBe("CANCELLED");
  });

  it("a cancel that loses a race does not overwrite the order status", async () => {
    // The read (findFirst) saw a cancellable status, but the order moved on
    // (for example a payment callback or seller acceptance committed
    // first). The conditional claim must fail and leave the newer status.
    const { service, state } = cancelHarness({
      snapshot: PENDING_ORDER_SNAPSHOT,
      storeOrder: { id: "o1", status: "PROCESSING", paymentStatus: "UNPAID" },
      storeSellerOrders: [{ orderId: "o1", status: "PENDING_ACCEPTANCE" }],
    });
    await expect(service.cancelOrder(AUTH, "o1")).rejects.toBeInstanceOf(ConflictException);
    expect(state.order.status).toBe("PROCESSING");
  });
});
