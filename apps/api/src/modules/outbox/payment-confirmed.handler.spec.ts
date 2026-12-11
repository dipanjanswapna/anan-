import { OUTBOX_EVENT_TYPES, OutboxEventEnvelope, OutboxHandlerRegistry } from "./outbox-handler.registry";
import { PaymentConfirmedOutboxHandler } from "./payment-confirmed.handler";

describe("PaymentConfirmedOutboxHandler", () => {
  const prisma = { adminNotification: { upsert: jest.fn() } } as any;
  const registry = new OutboxHandlerRegistry();
  const handler = new PaymentConfirmedOutboxHandler(prisma, registry);

  const envelope = (payload: unknown): OutboxEventEnvelope => ({
    id: "event-2",
    eventType: OUTBOX_EVENT_TYPES.PAYMENT_CONFIRMED,
    aggregateType: "ORDER",
    aggregateId: "order-1",
    dedupeKey: "payment-confirmed:order-1",
    attempts: 1,
    payload: payload as never,
  });

  const validPayload = {
    orderId: "order-1",
    attemptId: "attempt-1",
    tranId: "TRAN-1",
    amountPaisa: "249000",
    currency: "BDT",
  };

  beforeEach(() => jest.clearAllMocks());

  it("registers itself in the constructor so the dispatcher never dead-letters it", () => {
    expect(registry.has(OUTBOX_EVENT_TYPES.PAYMENT_CONFIRMED)).toBe(true);
    expect(registry.get(OUTBOX_EVENT_TYPES.PAYMENT_CONFIRMED)).toBeDefined();
  });

  it("writes one idempotent Admin notification with the amount and transaction id", async () => {
    prisma.adminNotification.upsert.mockResolvedValue({ id: "notification-2" });

    await handler.handle(envelope(validPayload));
    await handler.handle(envelope(validPayload));

    expect(prisma.adminNotification.upsert).toHaveBeenCalledTimes(2);
    expect(prisma.adminNotification.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dedupeKey: "payment-confirmed:order-1" },
        create: expect.objectContaining({
          type: "PAYMENT_CONFIRMED",
          targetType: "ORDER",
          targetId: "order-1",
          dedupeKey: "payment-confirmed:order-1",
          message: expect.stringContaining("৳2,490.00"),
        }),
        update: {},
      }),
    );
    expect(prisma.adminNotification.upsert.mock.calls[0][0].create.message).toContain("TRAN-1");
  });

  it("rejects a payload whose order does not match the aggregate", async () => {
    await expect(handler.handle(envelope({ ...validPayload, orderId: "other-order" })))
      .rejects.toThrow("does not match payload order");
    expect(prisma.adminNotification.upsert).not.toHaveBeenCalled();
  });

  it("rejects malformed payloads so the event retries then dead-letters", async () => {
    await expect(handler.handle(envelope({ ...validPayload, amountPaisa: "-1" })))
      .rejects.toThrow("invalid amountPaisa");
    await expect(handler.handle(envelope({ ...validPayload, attemptId: "  " })))
      .rejects.toThrow("missing attemptId");
    await expect(handler.handle(envelope({ ...validPayload, currency: "USD" })))
      .rejects.toThrow("unsupported currency");
    await expect(handler.handle(envelope("not-an-object"))).rejects.toThrow("must be a JSON object");
    expect(prisma.adminNotification.upsert).not.toHaveBeenCalled();
  });
});
