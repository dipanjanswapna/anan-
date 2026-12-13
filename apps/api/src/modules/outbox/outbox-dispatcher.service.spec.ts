import { OutboxStatus } from "@prisma/client";
import { OutboxDispatcherService } from "./outbox-dispatcher.service";
import { OutboxHandlerRegistry } from "./outbox-handler.registry";

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: "event-1",
    eventType: "ORDER_PLACED",
    aggregateType: "ORDER",
    aggregateId: "order-1",
    payload: { orderId: "order-1" },
    status: OutboxStatus.PROCESSING,
    attempts: 1,
    availableAt: new Date(),
    lockedAt: new Date(),
    lockedBy: "worker",
    processedAt: null,
    lastError: null,
    dedupeKey: "order-placed:order-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as never;
}

describe("OutboxDispatcherService", () => {
  const prisma = {
    $executeRaw: jest.fn(),
    $queryRaw: jest.fn(),
    outboxEvent: { updateMany: jest.fn() },
    adminNotification: { upsert: jest.fn() },
  } as any;
  const config = { get: jest.fn((_key: string, fallback: unknown) => fallback) } as any;
  const registry = { get: jest.fn(), registeredEventTypes: jest.fn(() => ["ORDER_PLACED"]) } as unknown as OutboxHandlerRegistry;
  let service: OutboxDispatcherService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$executeRaw.mockResolvedValue(0);
    prisma.$queryRaw.mockResolvedValue([]);
    prisma.outboxEvent.updateMany.mockResolvedValue({ count: 1 });
    prisma.adminNotification.upsert.mockResolvedValue({ id: "notification-1" });
    service = new OutboxDispatcherService(prisma, config, registry);
  });

  it("does nothing when no event is available", async () => {
    await expect(service.runOnce()).resolves.toEqual({ claimed: 0, processed: 0, retried: 0, deadLettered: 0 });
    expect(prisma.outboxEvent.updateMany).not.toHaveBeenCalled();
  });

  it("dispatches a claimed event and acknowledges it as PROCESSED", async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    (registry.get as jest.Mock).mockReturnValue(handler);
    prisma.$queryRaw.mockResolvedValue([event()]);

    const summary = await service.runOnce();

    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ id: "event-1", eventType: "ORDER_PLACED", attempts: 1 }));
    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: OutboxStatus.PROCESSED }) }),
    );
    expect(summary).toEqual({ claimed: 1, processed: 1, retried: 0, deadLettered: 0 });
  });

  it("returns a failed event to PENDING with backoff before the budget is exhausted", async () => {
    (registry.get as jest.Mock).mockReturnValue(jest.fn().mockRejectedValue(new Error("provider timeout")));
    prisma.$queryRaw.mockResolvedValue([event({ attempts: 2 })]);

    const summary = await service.runOnce();

    const call = prisma.outboxEvent.updateMany.mock.calls[0][0];
    expect(call.data.status).toBe(OutboxStatus.PENDING);
    expect(call.data.lastError).toBe("provider timeout");
    expect(call.data.availableAt.getTime()).toBeGreaterThan(Date.now());
    expect(summary).toEqual({ claimed: 1, processed: 0, retried: 1, deadLettered: 0 });
  });

  it("dead-letters an event once attempts reach the budget", async () => {
    (registry.get as jest.Mock).mockReturnValue(jest.fn().mockRejectedValue(new Error("still failing")));
    prisma.$queryRaw.mockResolvedValue([event({ attempts: 8 })]);

    const summary = await service.runOnce();

    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: OutboxStatus.DEAD_LETTER, lastError: "still failing" }) }),
    );
    expect(summary).toEqual({ claimed: 1, processed: 0, retried: 0, deadLettered: 1 });
  });

  it("dead-letters immediately when no handler is registered for the event type", async () => {
    (registry.get as jest.Mock).mockReturnValue(undefined);
    prisma.$queryRaw.mockResolvedValue([event({ eventType: "UNKNOWN_EVENT" })]);

    const summary = await service.runOnce();

    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: OutboxStatus.DEAD_LETTER,
          lastError: expect.stringContaining("No outbox handler is registered"),
        }),
      }),
    );
    expect(summary.deadLettered).toBe(1);
  });

  it("raises exactly one deduped ops alert when an event dead-letters", async () => {
    (registry.get as jest.Mock).mockReturnValue(jest.fn().mockRejectedValue(new Error("still failing")));
    prisma.$queryRaw.mockResolvedValue([event({ attempts: 8 })]);

    await service.runOnce();

    expect(prisma.adminNotification.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.adminNotification.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dedupeKey: "outbox-dead-letter:event-1" },
        create: expect.objectContaining({
          type: "OUTBOX_DEAD_LETTER",
          targetType: "OUTBOX_EVENT",
          targetId: "event-1",
          dedupeKey: "outbox-dead-letter:event-1",
          message: expect.stringContaining("still failing"),
        }),
        update: {},
      }),
    );
  });

  it("does not raise the alert when the dead-letter write lost its lease", async () => {
    (registry.get as jest.Mock).mockReturnValue(jest.fn().mockRejectedValue(new Error("still failing")));
    prisma.outboxEvent.updateMany.mockResolvedValue({ count: 0 });
    prisma.$queryRaw.mockResolvedValue([event({ attempts: 8 })]);

    await service.runOnce();

    expect(prisma.adminNotification.upsert).not.toHaveBeenCalled();
  });

  it("still dead-letters when the alert write fails", async () => {
    (registry.get as jest.Mock).mockReturnValue(jest.fn().mockRejectedValue(new Error("still failing")));
    prisma.adminNotification.upsert.mockRejectedValue(new Error("notification store down"));
    prisma.$queryRaw.mockResolvedValue([event({ attempts: 8 })]);

    const summary = await service.runOnce();

    expect(summary.deadLettered).toBe(1);
  });

  it("releases expired leases before claiming new work", async () => {
    prisma.$executeRaw.mockResolvedValue(2);
    await service.runOnce();
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it("is safe to call concurrently without double-claiming", async () => {
    let releaseLease: (count: number) => void = () => undefined;
    prisma.$executeRaw.mockImplementation(() => new Promise<number>((resolve) => { releaseLease = resolve; }));
    prisma.$queryRaw.mockResolvedValue([]);

    const first = service.runOnce();
    await Promise.resolve();
    const second = await service.runOnce();
    releaseLease(0);
    await first;

    expect(second).toEqual({ claimed: 0, processed: 0, retried: 0, deadLettered: 0 });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
