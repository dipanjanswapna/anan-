/**
 * Stock restoration vs cancel race (Item 9, follow-up).
 *
 * The audit traced this pair to the shared invariant: a restore (put the
 * reserved stock back) may only be kept when the state transition it
 * belongs to actually happened. `SellerOrdersService.cancelOrder()` used
 * to write the seller order status with an unconditional update, so a
 * cancel that lost a race (the seller order moved on between the read
 * and the write) still restored stock.
 *
 * The fake tx below emulates the database primitives: the read sees a
 * PENDING_ACCEPTANCE seller order, but the conditional claim matches
 * zero rows because the order moved on. A test fails when the service
 * stops requiring the claim before trusting the restore.
 */
import { ConflictException } from "@nestjs/common";
import { SellerOrdersService } from "./sellers/seller-orders.service";

const AUTH = "Bearer " + "x".repeat(40);

const SESSION = {
  id: "s1",
  userId: "u1",
  user: {
    role: "SELLER",
    isActive: true,
    sellerProfile: { id: "sp1", storeName: "Store", storeSlug: "store", status: "APPROVED", verifiedAt: new Date() },
  },
};

function harness({ claimCount }: { claimCount: number }) {
  const item = {
    id: "so1",
    status: "PENDING_ACCEPTANCE",
    items: [{ productId: "p1", variantId: null, quantity: 1 }],
    order: { id: "o1", paymentStatus: "UNPAID" },
    shipment: null,
  };
  const tx = {
    $executeRaw: jest.fn(async () => 1),
    customerSession: { findFirst: jest.fn(async () => SESSION) },
    sellerOrder: {
      findFirst: jest.fn(async () => item),
      // The race: the row moved on (for example the seller accepted it
      // first), so the conditional claim matches zero rows.
      updateMany: jest.fn(async () => ({ count: claimCount })),
      findMany: jest.fn(async () => []),
    },
    product: { update: jest.fn(async () => ({})) },
    order: { update: jest.fn(async () => ({})) },
    orderEvent: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => SESSION),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
  };
  const service = new SellerOrdersService(prisma as never, {} as never, {} as never);
  return { service, tx };
}

describe("seller cancel restore race", () => {
  it("a cancel that loses the race throws and does not complete", async () => {
    const { service } = harness({ claimCount: 0 });
    await expect(service.cancelOrder(AUTH, "so1", "customer changed mind")).rejects.toBeInstanceOf(ConflictException);
  });

  it("a cancel that wins the race cancels the seller order", async () => {
    const { service, tx } = harness({ claimCount: 1 });
    await expect(service.cancelOrder(AUTH, "so1", "customer changed mind")).resolves.toEqual({
      sellerOrder: { id: "so1", status: "CANCELLED" },
      message: "Order cancelled and stock restored.",
    });
    expect(tx.sellerOrder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: "so1" }) }),
    );
    expect(tx.product.update).toHaveBeenCalled();
  });
});
