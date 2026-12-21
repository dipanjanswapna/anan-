/**
 * Item-quantity cancellation before seller acceptance.
 *
 * The fake tx below emulates the database primitives the service relies on:
 * conditional seller-order/item writes, order totals updates, parent status
 * aggregation reads and stock restore increments. Assertions check the
 * persisted state, so a service that stops guarding or re-pricing fails.
 */
import { BadRequestException } from "@nestjs/common";
import { CustomerCommerceService } from "./customers/customer-commerce.service";

const AUTH = "Bearer " + "x".repeat(40);

type StateItem = {
  id: string;
  sellerOrderId: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  lineTotalPaisa: bigint;
  discountPaisa: bigint;
  cancelledQuantity: number;
};

type StateSellerOrder = {
  id: string;
  orderId: string;
  status: string;
  subtotalPaisa: bigint;
  platformFundedDiscountPaisa: bigint;
  deliveryFeePaisa: bigint;
  items: StateItem[];
};

type StateOrder = {
  id: string;
  userId: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  subtotalPaisa: bigint;
  discountPaisa: bigint;
  deliveryFeePaisa: bigint;
  loyaltyDiscountPaisa: bigint;
  loyaltyPointsSpent: number;
  totalPaisa: bigint;
};

function buildState(overrides: { so1Status?: string; so1Quantity?: number } = {}) {
  const order: StateOrder = {
    id: "o1",
    userId: "u1",
    status: "PENDING_SELLER_ACCEPTANCE",
    paymentStatus: "UNPAID",
    paymentMethod: "CASH_ON_DELIVERY",
    subtotalPaisa: 40000n,
    discountPaisa: 3000n,
    deliveryFeePaisa: 12000n,
    loyaltyDiscountPaisa: 0n,
    loyaltyPointsSpent: 0,
    totalPaisa: 49000n,
  };
  const sellerOrders: StateSellerOrder[] = [
    {
      id: "so1",
      orderId: "o1",
      status: overrides.so1Status ?? "PENDING_ACCEPTANCE",
      subtotalPaisa: 27000n,
      platformFundedDiscountPaisa: 0n,
      deliveryFeePaisa: 6000n,
      items: [
        {
          id: "it1",
          sellerOrderId: "so1",
          productId: "p1",
          variantId: "v1",
          quantity: overrides.so1Quantity ?? 3,
          lineTotalPaisa: 30000n,
          discountPaisa: 3000n,
          cancelledQuantity: 0,
        },
      ],
    },
    {
      id: "so2",
      orderId: "o1",
      status: "PENDING_ACCEPTANCE",
      subtotalPaisa: 10000n,
      platformFundedDiscountPaisa: 0n,
      deliveryFeePaisa: 6000n,
      items: [
        {
          id: "it2",
          sellerOrderId: "so2",
          productId: "p2",
          variantId: null,
          quantity: 1,
          lineTotalPaisa: 10000n,
          discountPaisa: 0n,
          cancelledQuantity: 0,
        },
      ],
    },
  ];
  return { order, sellerOrders };
}

function harness(options: { so1Status?: string } = {}) {
  const state = buildState(options);
  const allItems = () => state.sellerOrders.flatMap((sellerOrder) => sellerOrder.items);
  const tx = {
    order: {
      findFirst: jest.fn(async () =>
        state.order.id ? { ...state.order, sellerOrders: state.sellerOrders.map((so) => ({ ...so, items: so.items.map((item) => ({ ...item })) })) } : null,
      ),
      findUnique: jest.fn(async () => ({ status: state.order.status, paymentMethod: state.order.paymentMethod, paymentStatus: state.order.paymentStatus })),
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        if (where.id !== state.order.id) return { count: 0 };
        const allowed = (where.status as { in?: string[] } | undefined)?.in;
        if (allowed && !allowed.includes(state.order.status)) return { count: 0 };
        if (data.status) state.order.status = data.status as string;
        return { count: 1 };
      }),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.order, data);
        return state.order;
      }),
    },
    sellerOrder: {
      findMany: jest.fn(async ({ where }: { where: { orderId: string } }) =>
        state.sellerOrders.filter((so) => so.orderId === where.orderId).map((so) => ({ status: so.status })),
      ),
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const allowed = (where.status as { in?: string[] } | undefined)?.in ?? [];
        const rows = state.sellerOrders.filter(
          (so) => so.orderId === where.orderId && so.id === where.id && allowed.includes(so.status),
        );
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
      }),
    },
    orderItem: {
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const rows = allItems().filter(
          (item) => item.id === where.id && item.sellerOrderId === where.sellerOrderId && item.quantity === where.quantity,
        );
        for (const item of rows) {
          const increment = (data.cancelledQuantity as { increment?: number } | undefined)?.increment ?? 0;
          item.quantity = data.quantity as number;
          item.lineTotalPaisa = data.lineTotalPaisa as bigint;
          item.discountPaisa = data.discountPaisa as bigint;
          item.cancelledQuantity += increment;
        }
        return { count: rows.length };
      }),
    },
    product: { update: jest.fn(async () => ({})) },
    productVariant: { updateMany: jest.fn(async () => ({ count: 1 })) },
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
  const loyalty = { refundSpend: jest.fn(async () => ({})) };
  const service = new CustomerCommerceService(prisma as never, {} as never, promotions as never, loyalty as never);
  return { service, state, tx, promotions, loyalty };
}

describe("item-quantity cancellation", () => {
  it("cancels part of a line, restores only those units and re-prices the order", async () => {
    const { service, state, tx, promotions } = harness();
    const result = await service.cancelOrder(AUTH, "o1", { items: [{ orderItemId: "it1", quantity: 2 }] });

    expect(result).toEqual({
      cancelled: true,
      replayed: false,
      partial: true,
      cancelledSellerOrderIds: [],
      cancelledItems: [{ orderItemId: "it1", quantity: 2 }],
      message: "Selected items were cancelled and their reserved stock restored.",
    });
    const line = state.sellerOrders[0].items[0];
    expect(line).toMatchObject({
      quantity: 1,
      lineTotalPaisa: 10000n,
      discountPaisa: 1000n,
      cancelledQuantity: 2,
    });
    expect(state.sellerOrders[0]).toMatchObject({
      status: "PENDING_ACCEPTANCE",
      subtotalPaisa: 9000n,
      deliveryFeePaisa: 6000n,
    });
    expect(state.order).toMatchObject({
      status: "PENDING_SELLER_ACCEPTANCE",
      subtotalPaisa: 20000n,
      discountPaisa: 1000n,
      deliveryFeePaisa: 12000n,
      totalPaisa: 31000n,
    });
    expect(tx.productVariant.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "v1", productId: "p1" }, data: { stockOnHand: { increment: 2 } } }),
    );
    expect(tx.product.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { stockOnHand: { increment: 2 } } });
    expect(promotions.release).not.toHaveBeenCalled();
    expect(tx.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventType: "CUSTOMER_PARTIAL_CANCELLED", metadata: expect.objectContaining({ cancelledQuantity: 2 }) }) }),
    );
  });

  it("closes a seller order when all its units are cancelled and drops its delivery fee", async () => {
    const { service, state } = harness();
    const result = await service.cancelOrder(AUTH, "o1", { items: [{ orderItemId: "it1", quantity: 3 }] });

    expect(result).toMatchObject({ partial: true, cancelledSellerOrderIds: ["so1"] });
    expect(state.sellerOrders[0]).toMatchObject({ status: "CANCELLED", subtotalPaisa: 0n, deliveryFeePaisa: 0n });
    expect(state.order).toMatchObject({
      status: "PENDING_SELLER_ACCEPTANCE",
      subtotalPaisa: 10000n,
      discountPaisa: 0n,
      deliveryFeePaisa: 6000n,
      totalPaisa: 16000n,
    });
  });

  it("cancels the whole order when every remaining unit is cancelled", async () => {
    const { service, state, promotions } = harness();
    const result = await service.cancelOrder(AUTH, "o1", {
      items: [
        { orderItemId: "it1", quantity: 3 },
        { orderItemId: "it2", quantity: 1 },
      ],
    });

    expect(result).toMatchObject({
      cancelled: true,
      partial: false,
      cancelledSellerOrderIds: ["so1", "so2"],
      cancelledItems: [
        { orderItemId: "it1", quantity: 3 },
        { orderItemId: "it2", quantity: 1 },
      ],
    });
    expect(state.order.status).toBe("CANCELLED");
    expect(state.sellerOrders.every((so) => so.status === "CANCELLED")).toBe(true);
    expect(promotions.release).toHaveBeenCalledWith(expect.anything(), "PHYSICAL:o1", { reason: "ORDER_CANCELLED" });
  });

  it("refuses over-ordered, zero, duplicate and foreign lines", async () => {
    const { service } = harness();
    await expect(service.cancelOrder(AUTH, "o1", { items: [{ orderItemId: "it1", quantity: 4 }] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.cancelOrder(AUTH, "o1", { items: [{ orderItemId: "it1", quantity: 0 }] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.cancelOrder(AUTH, "o1", { items: [{ orderItemId: "it1", quantity: 1.5 }] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.cancelOrder(AUTH, "o1", {
        items: [
          { orderItemId: "it1", quantity: 1 },
          { orderItemId: "it1", quantity: 1 },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.cancelOrder(AUTH, "o1", { items: [{ orderItemId: "foreign", quantity: 1 }] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.cancelOrder(AUTH, "o1", { items: [] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.cancelOrder(AUTH, "o1", { sellerOrderIds: ["so1"], items: [{ orderItemId: "it1", quantity: 1 }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("refuses item cancellation once the seller accepted the seller order", async () => {
    const { service, state } = harness({ so1Status: "ACCEPTED" });
    await expect(service.cancelOrder(AUTH, "o1", { items: [{ orderItemId: "it1", quantity: 1 }] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(state.sellerOrders[0].items[0]).toMatchObject({ quantity: 3, cancelledQuantity: 0 });
  });

  it("still cancels one waiting seller order by id when another seller already accepted", async () => {
    const { service, state } = harness({ so1Status: "ACCEPTED" });
    const result = await service.cancelOrder(AUTH, "o1", { sellerOrderIds: ["so2"] });
    expect(result).toMatchObject({ partial: true, cancelledSellerOrderIds: ["so2"] });
    expect(state.sellerOrders[1].status).toBe("CANCELLED");
    expect(state.sellerOrders[0].status).toBe("ACCEPTED");
    expect(state.order).toMatchObject({ subtotalPaisa: 30000n, discountPaisa: 3000n, deliveryFeePaisa: 6000n, totalPaisa: 33000n });
  });
});
