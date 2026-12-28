import { BadRequestException } from "@nestjs/common";
import { CustomerCommerceService } from "./customers/customer-commerce.service";

const AUTH = "Bearer " + "x".repeat(40);

const SESSION = { id: "s1", userId: "u1" };

function harness(paymentStatus: string) {
  const sellerOrder = {
    id: "so1",
    status: "DELIVERED",
    order: { id: "o1", paymentStatus },
    returnRequest: null,
    items: [{ id: "i1", quantity: 2 }],
  };
  const tx = {
    // Session-revocation guard: lock + live-session re-check inside the tx.
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => ({ id: "s1", userId: "u1" })) },
    sellerOrder: {
      findFirst: jest.fn(async () => sellerOrder),
    },
    courierShipment: { findUnique: jest.fn(async () => ({ deliveredAt: new Date() })) },
    returnRequest: { create: jest.fn(async () => ({ id: "r1", items: [] })) },
    orderEvent: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "s1", userId: "u1", user: { role: "CUSTOMER", isActive: true } })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
  };
  // CustomerCommerceService constructor needs prisma; other deps optional
  const service = new CustomerCommerceService(prisma as never, {} as never, {} as never, {} as never);
  return { service, tx };
}

describe("customer return paid-order guard", () => {
  it("requestReturn refuses an unpaid delivered order", async () => {
    const { service } = harness("UNPAID");
    await expect(service.requestReturn(AUTH, "so1", { reason: "DAMAGED" })).rejects.toBeInstanceOf(BadRequestException);
  });
  it("requestReturn allows a paid delivered order", async () => {
    const { service } = harness("PAID");
    await expect(service.requestReturn(AUTH, "so1", { reason: "DAMAGED" })).resolves.toBeDefined();
  });
});
