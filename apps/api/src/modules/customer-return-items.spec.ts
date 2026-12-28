import { CustomerCommerceService } from "./customers/customer-commerce.service";

const AUTH = "Bearer " + "x".repeat(40);

const SESSION = { id: "s1", userId: "u1" };

function harness() {
  const sellerOrder = {
    id: "so1",
    status: "DELIVERED",
    order: { id: "o1", paymentStatus: "PAID" },
    returnRequest: null,
    items: [
      { id: "i1", quantity: 3 },
      { id: "i2", quantity: 1 },
    ],
  };
  const created = { id: "r1", items: [{ orderItemId: "i1", quantity: 2 }] };
  const tx = {
    // Session-revocation guard: lock + live-session re-check inside the tx.
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => ({ id: "s1", userId: "u1" })) },
    sellerOrder: { findFirst: jest.fn(async () => sellerOrder) },
    courierShipment: { findUnique: jest.fn(async () => ({ deliveredAt: new Date() })) },
    returnRequest: { create: jest.fn(async ({ data }: { data: unknown }) => ({ id: "r1", items: (data as { items?: { create: unknown[] } }).items?.create ?? [] })) },
    orderEvent: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "s1", userId: "u1", user: { role: "CUSTOMER", isActive: true } })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
  };
  const service = new CustomerCommerceService(prisma as never, {} as never, {} as never, {} as never);
  return { service, tx };
}

describe("customer item-level returns", () => {
  it("creates item lines when supplied", async () => {
    const { service, tx } = harness();
    const result = await service.requestReturn(AUTH, "so1", { reason: "DAMAGED", items: [{ orderItemId: "i1", quantity: 2 }] });
    expect(result.replayed).toBe(false);
    expect(tx.returnRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: { create: [{ orderItemId: "i1", quantity: 2 }] },
        }),
      }),
    );
  });

  it("defaults to full-parcel lines when omitted", async () => {
    const { service, tx } = harness();
    await service.requestReturn(AUTH, "so1", { reason: "DAMAGED" });
    expect(tx.returnRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: { create: [{ orderItemId: "i1", quantity: 3 }, { orderItemId: "i2", quantity: 1 }] },
        }),
      }),
    );
  });
});
