import { DeliveryService } from "./delivery.service";

/**
 * Booking attempt history and out-of-order status protection.
 *
 * These tests use an in-memory fake Prisma client. They prove three rules
 * from the delivery specification:
 * 1. A failed booking attempt is recorded in the append-only history and
 *    never overwrites an earlier failure.
 * 2. Repeated failures raise an Admin operations alert.
 * 3. A late courier event cannot move a shipment backwards.
 */

class FakeShipmentRow {
  id = "shipment-1";
  sellerOrderId = "so-1";
  courierName = "Steadfast";
  trackingNumber = "";
  status = "LABEL_CREATED";
  provider = "STEADFAST";
  sellerCourierAccountId: string | null = null;
  bookingReference = "ANAN-SO1";
  idempotencyKey = "key-1";
  bookingAttempts = 0;
  lastBookingError: string | null = null;
}

function makeService() {
  const shipment = new FakeShipmentRow();
  const attempts: Array<Record<string, unknown>> = [];
  const notifications: Array<Record<string, unknown>> = [];

  const prisma = {
    courierShipment: {
      upsert: jest.fn(async ({ update }: { update: { bookingAttempts: { increment: number }; lastBookingError: string } }) => {
        shipment.bookingAttempts += update.bookingAttempts.increment;
        shipment.lastBookingError = update.lastBookingError;
        return shipment;
      }),
    },
    courierBookingAttempt: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        attempts.push(data);
        return data;
      }),
    },
    adminNotification: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        notifications.push(data);
        return data;
      }),
    },
  };

  const service = new DeliveryService(prisma as never, {} as never, {} as never, {} as never);
  return { service, prisma, shipment, attempts, notifications };
}

describe("recordBookingFailure (append-only attempt history)", () => {
  it("writes one history row per failure and keeps both attempts", async () => {
    const { service, attempts } = makeService();
    const record = (service as unknown as {
      recordBookingFailure: (so: string, p: string, a: string | null, k: string, m: string) => Promise<unknown>;
    }).recordBookingFailure.bind(service);

    await record("so-1", "STEADFAST", "acc-1", "key-1", "provider timeout");
    await record("so-1", "STEADFAST", "acc-1", "key-1", "provider rejected address");

    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toMatchObject({ success: false, attemptNumber: 1, provider: "STEADFAST", failureMessage: "provider timeout" });
    expect(attempts[1]).toMatchObject({ success: false, attemptNumber: 2, failureMessage: "provider rejected address" });
  });

  it("alerts Admin operations only from the third failure", async () => {
    const { service, notifications } = makeService();
    const record = (service as unknown as {
      recordBookingFailure: (so: string, p: string, a: string | null, k: string, m: string) => Promise<unknown>;
    }).recordBookingFailure.bind(service);

    await record("so-1", "STEADFAST", null, "key-1", "fail 1");
    await record("so-1", "STEADFAST", null, "key-1", "fail 2");
    expect(notifications).toHaveLength(0);

    await record("so-1", "STEADFAST", null, "key-1", "fail 3");
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ type: "COURIER_BOOKING_FAILED", targetId: "so-1" });
  });
});

describe("applyStatusUpdate out-of-order protection", () => {
  function makeStatusService(currentStatus: string) {
    const shipment: Record<string, unknown> = {
      id: "shipment-1",
      status: currentStatus,
      providerStatus: "delivered",
      cancelledAt: null,
      shippedAt: new Date(),
      deliveredAt: currentStatus === "DELIVERED" ? new Date() : null,
      sellerOrder: { id: "so-1", orderId: "order-1", subtotalPaisa: 100000n },
    };
    const updates: Array<Record<string, unknown>> = [];
    const events: Array<Record<string, unknown>> = [];

    const tx = {
      courierShipment: {
        findUnique: jest.fn(async () => shipment),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          updates.push(data);
          if (typeof data.status === "string") shipment.status = data.status;
          const created = (data.events as { create?: Record<string, unknown> } | undefined)?.create;
          if (created) events.push(created);
          return { ...shipment, events: [] };
        }),
      },
      sellerOrder: {
        updateMany: jest.fn(async () => ({ count: 0 })),
        update: jest.fn(async () => ({})),
        findMany: jest.fn(async () => [{ status: "DELIVERED" }]),
      },
      order: { update: jest.fn(async () => ({})) },
      orderEvent: { create: jest.fn(async () => ({})) },
    };
    // withSerializableRetry calls prisma.$transaction(fn, options); a
    // passthrough fake that ignores the options is enough here.
    const prisma = {
      $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const service = new DeliveryService(prisma as never, {} as never, {} as never, {} as never);
    return { service, shipment, updates, events, tx };
  }

  it("does not move a DELIVERED shipment backwards on a late IN_TRANSIT event", async () => {
    const { service, shipment, updates } = makeStatusService("DELIVERED");
    await service.applyStatusUpdate("shipment-1", { providerStatus: "in transit", mapping: "IN_TRANSIT", description: "late event" }, "COURIER_WEBHOOK");
    expect(shipment.status).toBe("DELIVERED");
    const statusWrites = updates.filter((u) => typeof u.status === "string");
    expect(statusWrites).toHaveLength(0);
  });

  it("does not let DELIVERY_FAILED override a confirmed delivery", async () => {
    const { service, shipment } = makeStatusService("DELIVERED");
    await service.applyStatusUpdate("shipment-1", { providerStatus: "failed", mapping: "DELIVERY_FAILED", description: "late failure" }, "COURIER_WEBHOOK");
    expect(shipment.status).toBe("DELIVERED");
  });
});
