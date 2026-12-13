import { OUTBOX_EVENT_TYPES, OutboxEventEnvelope, OutboxHandlerRegistry } from "./outbox-handler.registry";
import { OrderPlacedOutboxHandler } from "./order-placed.handler";

describe("OrderPlacedOutboxHandler", () => {
  const prisma = { adminNotification: { upsert: jest.fn() } } as any;
  const registry = new OutboxHandlerRegistry();
  const customerNotification = { notifyOrderPlaced: jest.fn().mockResolvedValue(undefined) } as any;
  const handler = new OrderPlacedOutboxHandler(prisma, registry, customerNotification);

  const envelope = (payload: unknown): OutboxEventEnvelope => ({
    id: "event-1",
    eventType: OUTBOX_EVENT_TYPES.ORDER_PLACED,
    aggregateType: "ORDER",
    aggregateId: "order-1",
    dedupeKey: "order-placed:order-1",
    attempts: 1,
    payload: payload as never,
  });

  beforeEach(() => jest.clearAllMocks());

  it("registers itself in the constructor so the dispatcher can never claim before the handler exists", () => {
    expect(registry.get(OUTBOX_EVENT_TYPES.ORDER_PLACED)).toBeDefined();
  });

  it("writes an idempotent Admin notification with money and counts", async () => {
    prisma.adminNotification.upsert.mockResolvedValue({ id: "notification-1" });

    await handler.handle(envelope({ orderId: "order-1", totalPaisa: "123456", sellerOrderCount: 2, itemCount: 3 }));

    expect(prisma.adminNotification.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dedupeKey: "order-placed:order-1" },
        create: expect.objectContaining({
          type: "ORDER_PLACED",
          targetType: "ORDER",
          targetId: "order-1",
          dedupeKey: "order-placed:order-1",
          message: expect.stringContaining("৳1,234.56"),
        }),
        update: {},
      }),
    );
  });

  it("rejects a payload whose order does not match the aggregate", async () => {
    await expect(
      handler.handle(envelope({ orderId: "other-order", totalPaisa: "100", sellerOrderCount: 1, itemCount: 1 })),
    ).rejects.toThrow("does not match payload order");
    expect(prisma.adminNotification.upsert).not.toHaveBeenCalled();
  });

  it("rejects malformed payloads so the event is retried then dead-lettered", async () => {
    await expect(handler.handle(envelope({ orderId: "order-1", totalPaisa: "-5", sellerOrderCount: 1, itemCount: 1 })))
      .rejects.toThrow("invalid totalPaisa");
    await expect(handler.handle(envelope({ orderId: "order-1", totalPaisa: "100", sellerOrderCount: 0, itemCount: 1 })))
      .rejects.toThrow("invalid sellerOrderCount");
    await expect(handler.handle(envelope("not-an-object"))).rejects.toThrow("must be a JSON object");
    expect(prisma.adminNotification.upsert).not.toHaveBeenCalled();
  });
});
