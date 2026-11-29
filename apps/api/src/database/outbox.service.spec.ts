import { OutboxService } from "./outbox.service";

describe("OutboxService", () => {
  const prisma = {
    outboxEvent: {
      upsert: jest.fn(),
    },
  } as any;
  let service: OutboxService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OutboxService(prisma);
  });

  it("persists an event with its idempotency key", async () => {
    prisma.outboxEvent.upsert.mockResolvedValue({ id: "event-1", dedupeKey: "order:1:created" });

    const result = await service.enqueue({
      eventType: "ORDER_CREATED",
      aggregateType: "ORDER",
      aggregateId: "order-1",
      dedupeKey: "order:1:created",
      payload: { orderId: "order-1" },
    });

    expect(result.id).toBe("event-1");
    expect(prisma.outboxEvent.upsert).toHaveBeenCalledWith({
      where: { dedupeKey: "order:1:created" },
      create: expect.objectContaining({
        eventType: "ORDER_CREATED",
        aggregateType: "ORDER",
        aggregateId: "order-1",
        dedupeKey: "order:1:created",
      }),
      update: {},
    });
  });

  it("returns the existing row on a repeated dedupe key using a database upsert", async () => {
    const existing = { id: "event-1", dedupeKey: "order:1:created" };
    prisma.outboxEvent.upsert.mockResolvedValue(existing);

    await expect(service.enqueue({
      eventType: "ORDER_CREATED",
      aggregateType: "ORDER",
      aggregateId: "order-1",
      dedupeKey: "order:1:created",
      payload: { orderId: "order-1" },
    })).resolves.toBe(existing);
    expect(prisma.outboxEvent.upsert).toHaveBeenCalledTimes(1);
  });

  it("uses the caller transaction so event and domain write can commit together", async () => {
    const transaction = {
      outboxEvent: { upsert: jest.fn().mockResolvedValue({ id: "event-2" }) },
    } as any;

    await service.enqueue({
      eventType: "ORDER_CREATED",
      aggregateType: "ORDER",
      aggregateId: "order-2",
      dedupeKey: "order:2:created",
      payload: { orderId: "order-2" },
    }, transaction);

    expect(transaction.outboxEvent.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.outboxEvent.upsert).not.toHaveBeenCalled();
  });

  it("rejects empty deduplication keys", async () => {
    await expect(service.enqueue({
      eventType: "ORDER_CREATED",
      aggregateType: "ORDER",
      aggregateId: "order-3",
      dedupeKey: " ",
      payload: {},
    })).rejects.toThrow("Outbox dedupeKey must not be empty.");
  });
});
