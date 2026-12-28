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

function harness(paymentStatus: string) {
  const item = {
    id: "so1",
    status: "PENDING_ACCEPTANCE",
    items: [{ productId: "p1", variantId: null, quantity: 1 }],
    order: { id: "o1", paymentStatus },
    shipment: null,
  };
  const tx = {
    $executeRaw: jest.fn(async () => 1),
    customerSession: { findFirst: jest.fn(async () => SESSION) },
    sellerOrder: {
      findFirst: jest.fn(async () => item),
      updateMany: jest.fn(async () => ({ count: 1 })),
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

describe("seller paid-order cancel/reject guards", () => {
  it("cancelOrder refuses a paid seller order", async () => {
    const { service } = harness("PAID");
    await expect(service.cancelOrder(AUTH, "so1", "reason")).rejects.toBeInstanceOf(ConflictException);
  });
  it("changeOrderStatus reject refuses a paid seller order", async () => {
    const { service } = harness("PAID");
    await expect(service.changeOrderStatus(AUTH, "so1", "reject", "reason")).rejects.toBeInstanceOf(ConflictException);
  });
  it("cancelOrder still works for an unpaid seller order", async () => {
    const { service } = harness("UNPAID");
    await expect(service.cancelOrder(AUTH, "so1", "reason")).resolves.toBeDefined();
  });
});
