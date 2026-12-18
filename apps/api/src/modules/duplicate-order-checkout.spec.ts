/**
 * Duplicate order submission (Item 9): the checkout idempotency key must
 * replay the original order. A sequential retry, a concurrent duplicate
 * that reaches the in-transaction replay lookup, and a duplicate that
 * loses the idempotency unique race (P2002) must all return the
 * existing order with replayed: true and must never create a second
 * order.
 */
import { CustomerCommerceService } from "./customers/customer-commerce.service";

const AUTH = "Bearer " + "x".repeat(40);

function existingOrder() {
  return {
    id: "order-1",
    userId: "user-1",
    idempotencyKey: "idem-1",
    status: "PENDING_SELLER_ACCEPTANCE",
    paymentMethod: "CASH_ON_DELIVERY",
    paymentStatus: "UNPAID",
    subtotalPaisa: 5000n,
    totalPaisa: 5000n,
    discountPaisa: 0n,
    deliveryFeePaisa: 0n,
    sellerOrders: [],
  };
}

function p2002Error() {
  return Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
}

function makeHarness({
  preCheck = null,
  postCreate = null,
  txReplay = null,
  txError = null,
}: {
  preCheck?: unknown;
  postCreate?: unknown;
  txReplay?: unknown;
  txError?: unknown;
}) {
  let orderReads = 0;
  const orderFindUnique = jest.fn(async () => (orderReads++ === 0 ? preCheck : postCreate));
  const tx = {
    // Checkout re-checks the session inside its transaction, behind the
    // per-session lock every revoke takes (see session-revocation-write.spec).
    $queryRaw: jest.fn(async () => [{ locked: true }]),
    $executeRaw: jest.fn(async () => 0),
    customerSession: { findFirst: jest.fn(async () => ({ userId: "user-1" })) },
    order: {
      findUnique: jest.fn(async () => txReplay ?? null),
      create: jest.fn(async () => ({ id: "order-new" })),
    },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "sess-1", userId: "user-1" })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    user: {
      findUnique: jest.fn(async () => ({ phoneVerifiedAt: new Date() })),
    },
    order: {
      findUnique: orderFindUnique,
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      if (txError) throw txError;
      return fn(tx);
    }),
  };
  const service = new CustomerCommerceService(prisma as never, {} as never, {} as never);
  return { service, tx };
}

const INPUT = { idempotencyKey: "idem-1", addressId: "addr-1" };

describe("duplicate order submission: checkout idempotency replay", () => {
  it("a sequential retry with the same idempotency key replays the existing order", async () => {
    const existing = existingOrder();
    const { service, tx } = makeHarness({ preCheck: existing });
    const result = await service.checkout(AUTH, INPUT);
    expect(result.replayed).toBe(true);
    expect(result.order.id).toBe("order-1");
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it("a concurrent duplicate that reaches the in-transaction replay is reported as a replay", async () => {
    const existing = existingOrder();
    const { service, tx } = makeHarness({ preCheck: null, txReplay: existing });
    const result = await service.checkout(AUTH, INPUT);
    expect(result.replayed).toBe(true);
    expect(result.order.id).toBe("order-1");
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it("a duplicate that loses the idempotency unique race (P2002) is reported as a replay", async () => {
    const existing = existingOrder();
    const { service, tx } = makeHarness({ preCheck: null, postCreate: existing, txError: p2002Error() });
    const result = await service.checkout(AUTH, INPUT);
    expect(result.replayed).toBe(true);
    expect(result.order.id).toBe("order-1");
    expect(tx.order.create).not.toHaveBeenCalled();
  });
});
