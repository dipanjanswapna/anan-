/**
 * Multiple return requests per seller order.
 *
 * The old schema allowed one ReturnRequest per SellerOrder. These tests prove
 * that several partial requests now work, that claimed units are tracked
 * across live requests, that over-return is refused, that an identical active
 * request is replayed, and that a rejected request frees its quantity.
 */
import { BadRequestException } from "@nestjs/common";
import { CustomerCommerceService } from "./customers/customer-commerce.service";

const AUTH = "Bearer " + "a".repeat(40);
const now = new Date();

type StoredItem = { id: string; orderItemId: string; quantity: number; refundAmountPaisa: bigint };
type StoredRequest = { id: string; sellerOrderId: string; customerId: string; reason: string; details: string | null; status: string; estimatedRefundPaisa: bigint; items: StoredItem[]; createdAt: Date };

function harness(seedRequests: Array<{ status: string; items: Array<{ orderItemId: string; quantity: number }> }> = []) {
  const orderItem = (id: string, productId: string, quantity: number, lineTotal: bigint, discount: bigint) => ({
    id,
    orderId: "o1",
    sellerOrderId: "so1",
    productId,
    variantId: null,
    productNameEn: productId,
    productNameBn: null,
    variantColorName: null,
    variantSize: null,
    variantSku: null,
    quantity,
    unitPricePaisa: lineTotal / BigInt(quantity),
    lineTotalPaisa: lineTotal,
    discountPaisa: discount,
  });
  const items = [
    orderItem("it1", "Product A", 3, 30000n, 3000n),
    orderItem("it2", "Product B", 1, 10000n, 0n),
  ];
  const lineRefund = (orderItemId: string, quantity: number) => {
    const line = items.find((item) => item.id === orderItemId)!;
    return ((line.lineTotalPaisa - line.discountPaisa) * BigInt(quantity)) / BigInt(line.quantity);
  };
  const requests: StoredRequest[] = seedRequests.map((request, index) => ({
    id: `seed-${index}`,
    sellerOrderId: "so1",
    customerId: "u1",
    reason: "DAMAGED",
    details: null,
    status: request.status,
    estimatedRefundPaisa: request.items.reduce((sum, item) => sum + lineRefund(item.orderItemId, item.quantity), 0n),
    items: request.items.map((item, itemIndex) => ({ id: `seed-${index}-${itemIndex}`, ...item, refundAmountPaisa: lineRefund(item.orderItemId, item.quantity) })),
    createdAt: new Date(now.getTime() - 1000 + index),
  }));
  const tx = {
    sellerOrder: {
      findFirst: jest.fn(async () => ({
        id: "so1",
        status: "DELIVERED",
        updatedAt: now,
        order: { id: "o1" },
        items,
        returnRequests: requests.map((request) => ({ ...request, items: request.items.map((item) => ({ ...item })) })),
      })),
    },
    courierShipment: { findUnique: jest.fn(async () => ({ deliveredAt: now })) },
    returnRequest: {
      create: jest.fn(async ({ data }: { data: { items: { create: Array<{ orderItemId: string; quantity: number; refundAmountPaisa: bigint }> } } }) => {
        const created: StoredRequest = {
          id: `rr-${requests.length + 1}`,
          sellerOrderId: "so1",
          customerId: data.items.create.length ? "u1" : "u1",
          reason: "DAMAGED",
          details: null,
          status: "REQUESTED",
          estimatedRefundPaisa: data.items.create.reduce((sum, item) => sum + item.refundAmountPaisa, 0n),
          items: data.items.create.map((item, index) => ({ id: `rr-item-${requests.length + 1}-${index}`, ...item })),
          createdAt: new Date(now.getTime() + requests.length),
        };
        requests.push(created);
        return { ...created, items: created.items.map((item) => ({ ...item })) };
      }),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    returnItem: { deleteMany: jest.fn() },
    orderEvent: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "sess-1", userId: "u1" })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    $transaction: jest.fn(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx)),
  };
  const service = new CustomerCommerceService(prisma as never, {} as never, {} as never, {} as never);
  return { service, requests, tx };
}

describe("multiple return requests per seller order", () => {
  it("creates a second partial return after the first one exists", async () => {
    const { service, requests } = harness();
    const first = await service.requestReturn(AUTH, "so1", { reason: "DAMAGED", items: [{ orderItemId: "it1", quantity: 1 }] });
    expect(first.replayed).toBe(false);
    expect(first.returnRequest.estimatedRefundPaisa).toBe("9000");

    const second = await service.requestReturn(AUTH, "so1", { reason: "OTHER", items: [{ orderItemId: "it1", quantity: 2 }] });
    expect(second.replayed).toBe(false);
    expect(second.returnRequest.estimatedRefundPaisa).toBe("18000");
    expect(requests).toHaveLength(2);
  });

  it("refuses to claim more units than remain after earlier live requests", async () => {
    const { service } = harness([{ status: "REQUESTED", items: [{ orderItemId: "it1", quantity: 1 }] }]);
    await expect(
      service.requestReturn(AUTH, "so1", { reason: "DAMAGED", items: [{ orderItemId: "it1", quantity: 3 }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.requestReturn(AUTH, "so1", { reason: "DAMAGED", items: [{ orderItemId: "it1", quantity: 1 }, { orderItemId: "it2", quantity: 1 }] }),
    ).resolves.toMatchObject({ replayed: false, returnRequest: { estimatedRefundPaisa: "19000" } });
  });

  it("refuses a new request that includes a line whose units are all already claimed", async () => {
    const { service } = harness([{ status: "APPROVED", items: [{ orderItemId: "it2", quantity: 1 }] }]);
    await expect(
      service.requestReturn(AUTH, "so1", { reason: "OTHER", items: [{ orderItemId: "it1", quantity: 1 }, { orderItemId: "it2", quantity: 1 }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("replays an identical open request instead of creating a duplicate", async () => {
    const { service, requests } = harness();
    await service.requestReturn(AUTH, "so1", { reason: "DAMAGED", items: [{ orderItemId: "it1", quantity: 1 }] });
    const replay = await service.requestReturn(AUTH, "so1", { reason: "DAMAGED", items: [{ orderItemId: "it1", quantity: 1 }] });
    expect(replay.replayed).toBe(true);
    expect(replay.returnRequest.id).toBe("rr-1");
    expect(requests).toHaveLength(1);
    expect(replay.returnRequest.items[0].quantity).toBe(1);
  });

  it("lets a rejected request free its quantity for a new request", async () => {
    const { service, requests } = harness([{ status: "REJECTED", items: [{ orderItemId: "it1", quantity: 2 }] }]);
    const result = await service.requestReturn(AUTH, "so1", { reason: "WRONG_ITEM", items: [{ orderItemId: "it1", quantity: 3 }] });
    expect(result.replayed).toBe(false);
    expect(result.returnRequest.estimatedRefundPaisa).toBe("27000");
    expect(requests.filter((request) => request.status !== "REJECTED")).toHaveLength(1);
  });

  it("keeps whole-parcel returns working and refuses a repeat whole return while it is open", async () => {
    const { service, requests } = harness();
    const first = await service.requestReturn(AUTH, "so1", { reason: "NOT_AS_DESCRIBED" });
    expect(first.returnRequest.estimatedRefundPaisa).toBe("37000");
    const replay = await service.requestReturn(AUTH, "so1", { reason: "NOT_AS_DESCRIBED" });
    expect(replay.replayed).toBe(true);
    expect(requests).toHaveLength(1);
  });
});
