import { CustomerCommerceService } from "./customers/customer-commerce.service";

const AUTH = "Bearer " + "x".repeat(40);

const SESSION = { id: "s1", userId: "u1", user: { role: "CUSTOMER", isActive: true } };

function harness() {
  const item1 = { id: "i1", productId: "p1", variantId: null, quantity: 3, cancelledQuantity: 0 };
  const item2 = { id: "i2", productId: "p2", variantId: null, quantity: 1, cancelledQuantity: 0 };
  const snapshot = {
    id: "o1",
    userId: "u1",
    status: "PENDING_SELLER_ACCEPTANCE",
    paymentStatus: "UNPAID",
    sellerOrders: [{ orderId: "o1", id: "so1", status: "PENDING_ACCEPTANCE", items: [item1, item2] }],
    loyaltyPointsSpent: 0,
  };
  const state = {
    order: { id: "o1", status: "PENDING_SELLER_ACCEPTANCE", paymentStatus: "UNPAID" },
    sellerOrders: [{ orderId: "o1", id: "so1", status: "PENDING_ACCEPTANCE" }],
    items: [item1, item2],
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
    product: { update: jest.fn(async () => ({})) },
    orderItem: { update: jest.fn(async () => ({})) },
    orderEvent: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "s1", userId: "u1", user: { role: "CUSTOMER", isActive: true } })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
  };
  const promotions = { release: jest.fn(async () => ({})) };
  const service = new CustomerCommerceService(prisma as never, {} as never, promotions as never, {} as never);
  return { service, tx, state, item1 };
}

describe("customer partial-quantity cancellation", () => {
  it("cancels a subset of quantity and keeps the order active", async () => {
    const { service, tx } = harness();
    const result = await service.cancelOrder(AUTH, "o1", { items: [{ orderItemId: "i1", quantity: 1 }] });
    expect(result).toMatchObject({ cancelled: false, partial: true });
    expect(tx.product.update).toHaveBeenCalled();
    expect(tx.orderItem.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "i1" }, data: { cancelledQuantity: { increment: 1 } } }),
    );
    // order should not be cancelled
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("full cancellation still cancels the order", async () => {
    const { service, tx } = harness();
    const result = await service.cancelOrder(AUTH, "o1");
    expect(result).toMatchObject({ cancelled: true, replayed: false });
    expect(tx.order.updateMany).toHaveBeenCalled();
  });
});
