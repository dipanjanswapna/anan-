import { ConflictException } from "@nestjs/common";
import { SellerOrdersService } from "./sellers/seller-orders.service";

const AUTH = "Bearer " + "x".repeat(40);

const SESSION = {
  id: "s1",
  userId: "u1",
  user: { role: "SELLER", isActive: true, sellerProfile: { id: "sp1", storeName: "Store", storeSlug: "store", status: "APPROVED", verifiedAt: new Date() } },
};

function harness() {
  const item = {
    id: "so1",
    status: "PENDING_ACCEPTANCE",
    items: [
      { id: "i1", productId: "p1", variantId: null, quantity: 3, cancelledQuantity: 0 },
      { id: "i2", productId: "p2", variantId: null, quantity: 1, cancelledQuantity: 0 },
    ],
    order: { id: "o1", paymentStatus: "UNPAID" },
    shipment: null,
  };
  const state = { sellerOrder: item, siblings: [{ status: "CANCELLED" }] };
  const tx = {
    $executeRaw: jest.fn(async () => 1),
    customerSession: { findFirst: jest.fn(async () => SESSION) },
    sellerOrder: {
      findFirst: jest.fn(async () => item),
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const allowed = (where.status as { in?: string[] } | undefined)?.in ?? [];
        if (allowed.length && !allowed.includes(item.status)) return { count: 0 };
        if (data.status) item.status = data.status as string;
        if (data.rejectionReason) item.order = { ...item.order, rejectionReason: data.rejectionReason } as never;
        return { count: 1 };
      }),
      findMany: jest.fn(async () => state.siblings),
    },
    product: { update: jest.fn(async () => ({})) },
    orderItem: { update: jest.fn(async () => ({})) },
    order: { update: jest.fn(async () => ({})) },
    orderEvent: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    customerSession: { findFirst: jest.fn(async () => SESSION), updateMany: jest.fn(async () => ({ count: 1 })) },
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
  };
  const service = new SellerOrdersService(prisma as never, {} as never, {} as never);
  return { service, tx, item };
}

describe("seller partial-quantity cancellation", () => {
  it("cancels a subset of quantity and keeps the seller order active", async () => {
    const { service, tx } = harness();
    const result = await service.cancelOrder(AUTH, "so1", "reason", [{ orderItemId: "i1", quantity: 1 }]);
    expect(result.sellerOrder).toMatchObject({ partial: true });
    expect(tx.product.update).toHaveBeenCalled();
    expect(tx.orderItem.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "i1" }, data: { cancelledQuantity: { increment: 1 } } }),
    );
  });

  it("full cancellation still cancels the seller order", async () => {
    const { service, tx } = harness();
    const result = await service.cancelOrder(AUTH, "so1", "reason");
    expect(result.sellerOrder).toMatchObject({ status: "CANCELLED" });
    expect(tx.order.update).toHaveBeenCalled();
  });
});
