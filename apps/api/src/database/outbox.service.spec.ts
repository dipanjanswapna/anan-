import { OutboxService } from "./outbox.service";

describe("OutboxService", () => {
  const prisma = {
    outboxEvent: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
  } as any;
  let service: OutboxService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OutboxService(prisma);
  });

  it("persists an event with its idempotency key", async () => {
    prisma.outboxEvent.findUnique.mockResolvedValue(null);
    prisma.outboxEvent.create.mockResolvedValue({ id: "event-1", dedupeKey: "order:1:created" });

    const result = await service.enqueue({
      eventType: "ORDER_CREATED",
      aggregateType: "ORDER",
      aggregateId: "order-1",
      dedupeKey: "order:1:created",
      payload: { orderId: "order-1" },
    });

    expect(result.id).toBe("event-1");
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: "ORDER_CREATED",
        aggregateType: "ORDER",
        aggregateId: "order-1",
        dedupeKey: "order:1:created",
      }),
    });
  });

  it("returns the existing event for a repeated dedupe key", async () => {
    const existing = { id: "event-1", dedupeKey: "order:1:created" };
    prisma.outboxEvent.findUnique.mockResolvedValue(existing);

    await expect(service.enqueue({
      eventType: "ORDER_CREATED",
      aggregateType: "ORDER",
      aggregateId: "order-1",
      dedupeKey: "order:1:created",
      payload: { orderId: "order-1" },
    })).resolves.toBe(existing);

    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it("uses the caller transaction so event and domain write can commit together", async () => {
    const transaction = {
      outboxEvent: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "event-2" }),
      },
    } as any;

    await service.enqueue({
      eventType: "ORDER_CREATED",
      aggregateType: "ORDER",
      aggregateId: "order-2",
      dedupeKey: "order:2:created",
      payload: { orderId: "order-2" },
    }, transaction);

    expect(transaction.outboxEvent.create).toHaveBeenCalledTimes(1);
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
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
