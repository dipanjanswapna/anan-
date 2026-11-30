import { OutboxService } from "./outbox.service";

describe("OutboxService", () => {
  const prisma = {
    outboxEvent: {
      upsert: jest.fn(),
    },
  } as any;
  let service: OutboxService;

  const event = {
    eventType: "ORDER_PLACED",
    aggregateType: "ORDER",
    aggregateId: "order-1",
    dedupeKey: "order-placed:order-1",
    payload: { orderId: "order-1" },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OutboxService(prisma);
  });

  it("persists an event with its idempotency key", async () => {
    prisma.outboxEvent.upsert.mockResolvedValue({ id: "event-1", dedupeKey: event.dedupeKey });

    const result = await service.enqueue(event);

    expect(result.id).toBe("event-1");
    expect(prisma.outboxEvent.upsert).toHaveBeenCalledWith({
      where: { dedupeKey: event.dedupeKey },
      create: expect.objectContaining({
        eventType: "ORDER_PLACED",
        aggregateType: "ORDER",
        aggregateId: "order-1",
        dedupeKey: "order-placed:order-1",
        payload: { orderId: "order-1" },
      }),
      update: {},
    });
  });

  it("returns the existing event for a repeated dedupe key instead of creating a duplicate", async () => {
    const existing = { id: "event-1", dedupeKey: event.dedupeKey };
    prisma.outboxEvent.upsert.mockResolvedValue(existing);

    await expect(service.enqueue(event)).resolves.toBe(existing);
    expect(prisma.outboxEvent.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { dedupeKey: event.dedupeKey }, update: {} }),
    );
  });

  it("uses the caller transaction so event and domain write can commit together", async () => {
    const transaction = {
      outboxEvent: {
        upsert: jest.fn().mockResolvedValue({ id: "event-2" }),
      },
    } as any;

    await service.enqueue({ ...event, aggregateId: "order-2", dedupeKey: "order-placed:order-2" }, transaction);

    expect(transaction.outboxEvent.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.outboxEvent.upsert).not.toHaveBeenCalled();
  });

  it("rejects empty deduplication keys", async () => {
    await expect(service.enqueue({ ...event, dedupeKey: " " })).rejects.toThrow("Outbox dedupeKey must not be empty.");
  });

  it("rejects blank event types and aggregate identifiers", async () => {
    await expect(service.enqueue({ ...event, eventType: "" })).rejects.toThrow("Outbox eventType must not be empty.");
    await expect(service.enqueue({ ...event, aggregateId: "  " })).rejects.toThrow("Outbox aggregateId must not be empty.");
    expect(prisma.outboxEvent.upsert).not.toHaveBeenCalled();
  });
});
