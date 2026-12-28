/* eslint-disable @typescript-eslint/no-explicit-any */
import { DeliveryService } from "./delivery.service";

/**
 * Courier webhook replay: a wrong shipment status must not last.
 *
 * Two real gaps are pinned here:
 *  1. A webhook is claimed in `CourierWebhookEvent` before the shipment is
 *     touched. When that apply fails (a transient database conflict, a crash
 *     between the claim and the update) the claim stays unprocessed, and the
 *     courier's retry used to be dropped as a "duplicate" — the shipment kept
 *     the wrong status for good. An unprocessed claim must be retried.
 *  2. A late DELIVERED event for a parcel that already came back must not
 *     mark the seller order delivered or post the delivery earnings, and a
 *     repeated DELIVERED event must not post them twice.
 */

const SECRET = "test-webhook-secret";
const headers = { "x-steadfast-signature": "sig" };

type EventRow = { id: string; processed: boolean; error?: string | null };

function webhookService(options: { apply: jest.Mock }) {
  const rows: EventRow[] = [];
  let createCalls = 0;
  const prisma: any = {
    courierWebhookEvent: {
      create: async ({ data }: any) => {
        createCalls += 1;
        if (createCalls > 1) throw Object.assign(new Error("unique"), { code: "P2002" });
        const row = { id: "evt-1", processed: false, error: data?.error ?? null };
        rows.push(row);
        return row;
      },
      findFirst: async () => (rows[0] ? { ...rows[0] } : null),
      // A finished event is marked processed, so its retry is a duplicate.
      update: async ({ where, data }: any) => {
        const row = rows.find((entry) => entry.id === where.id);
        if (row && typeof data?.processed === "boolean") row.processed = data.processed;
        if (row && "error" in (data ?? {})) row.error = data.error;
        return { count: 1 };
      },
      // Conditional claim takeover (batch-7): only the exact error value read.
      updateMany: async ({ where, data }: any) => {
        const row = rows.find((entry) => entry.id === where.id);
        if (!row || row.processed !== where.processed) return { count: 0 };
        if ("error" in where && (row.error ?? null) !== where.error) return { count: 0 };
        if ("error" in (data ?? {})) row.error = data.error;
        return { count: 1 };
      },
    },
    courierShipment: { findFirst: async () => ({ id: "ship-1" }) },
  };
  const client: any = {
    verifyWebhook: async () => ({ valid: true }),
    parseWebhook: () => ({
      consignment: "C-100",
      merchantOrderId: "M-100",
      update: { providerStatus: "delivered", mapping: "DELIVERED", description: null },
    }),
  };
  const service = new DeliveryService(prisma, client, {} as never, {} as never, {} as never, {} as never);
  (service as any).settings = async () => [];
  jest.spyOn(service, "applyStatusUpdate").mockImplementation(options.apply as never);
  return { service, rows };
}

describe("courier webhook replay", () => {
  const original = process.env.STEADFAST_WEBHOOK_SECRET;
  beforeAll(() => {
    process.env.STEADFAST_WEBHOOK_SECRET = SECRET;
  });
  afterAll(() => {
    if (original === undefined) delete process.env.STEADFAST_WEBHOOK_SECRET;
    else process.env.STEADFAST_WEBHOOK_SECRET = original;
  });

  it("retries an event whose first apply failed instead of losing it as a duplicate", async () => {
    let attempts = 0;
    const apply = jest.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("serialization failure");
      return {} as never;
    });
    const { service } = webhookService({ apply });

    // First delivery: the claim is stored, the apply fails, the courier gets
    // an error so it retries.
    await expect(service.handleWebhook("steadfast", { consignment_id: "C-100", status: "delivered" }, headers))
      .rejects.toThrow();
    expect(apply).toHaveBeenCalledTimes(1);

    // Courier retry, same body: the stored claim is still unprocessed, so the
    // update must be applied now, not reported as an old duplicate.
    const retry = await service.handleWebhook("steadfast", { consignment_id: "C-100", status: "delivered" }, headers);
    expect(retry).toMatchObject({ received: true, matched: true });
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it("still reports a fully processed event as a duplicate", async () => {
    const apply = jest.fn(async () => ({}) as never);
    const { service } = webhookService({ apply });
    const body = { consignment_id: "C-100", status: "delivered" };

    await service.handleWebhook("steadfast", body, headers);
    const second = await service.handleWebhook("steadfast", body, headers);

    expect(second).toMatchObject({ duplicate: true });
    expect(apply).toHaveBeenCalledTimes(1);
  });
});

describe("late courier status", () => {
  function statusService(currentStatus: string) {
    const shipment: Record<string, unknown> = {
      id: "shipment-1",
      status: currentStatus,
      providerStatus: "out for delivery",
      cancelledAt: null,
      shippedAt: new Date(),
      deliveredAt: null,
      sellerOrder: { id: "so-1", orderId: "order-1", subtotalPaisa: 100_000n, sellerId: "seller-1" },
    };
    const updates: Array<Record<string, unknown>> = [];
    const tx = {
      courierShipment: {
        findUnique: jest.fn(async () => shipment),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          updates.push(data);
          if (typeof data.status === "string") shipment.status = data.status;
          return { ...shipment, events: [] };
        }),
      },
      sellerOrder: {
        update: jest.fn(async () => ({})),
        updateMany: jest.fn(async () => ({ count: 0 })),
        findMany: jest.fn(async () => [{ status: String(shipment.status) }]),
        findUnique: jest.fn(async () => ({ orderId: "order-1", items: [] })),
        findUniqueOrThrow: jest.fn(async () => ({ id: "so-1", orderId: "order-1", items: [], order: { userId: "user-1" } })),
      },
      order: { update: jest.fn(async () => ({})) },
      orderEvent: { create: jest.fn(async () => ({})) },
      shipmentEvent: { create: jest.fn(async () => ({})) },
      deliveryFailureAttempt: { create: jest.fn(async () => ({})) },
      sellerNotification: { create: jest.fn(async () => ({})) },
      customerNotification: { createMany: jest.fn(async () => ({ count: 1 })) },
    };
    const prisma: any = {
      $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const finance = { recordDelivered: jest.fn(async () => ({ posted: true })) };
    const service = new DeliveryService(prisma, {} as never, finance as never, {} as never, {} as never, {} as never);
    return { service, shipment, updates, tx, finance };
  }

  it("never posts delivery earnings for a parcel that already came back", async () => {
    const { service, shipment, tx, finance } = statusService("RETURNED");
    await service.applyStatusUpdate("shipment-1", { providerStatus: "delivered", mapping: "DELIVERED" }, "COURIER_WEBHOOK");

    expect(finance.recordDelivered).not.toHaveBeenCalled();
    expect(tx.sellerOrder.update).not.toHaveBeenCalled();
    expect(shipment.status).toBe("RETURNED");
    expect(tx.courierShipment.update.mock.calls[0][0].data.deliveredAt).toBeUndefined();
  });

  it("posts delivery earnings once when a repeated DELIVERED event arrives", async () => {
    const { service, tx, finance } = statusService("OUT_FOR_DELIVERY");
    await service.applyStatusUpdate("shipment-1", { providerStatus: "delivered", mapping: "DELIVERED" }, "COURIER_WEBHOOK");
    expect(finance.recordDelivered).toHaveBeenCalledTimes(1);

    // Second event with a different provider text still maps to DELIVERED.
    await service.applyStatusUpdate("shipment-1", { providerStatus: "delivered (again)", mapping: "DELIVERED" }, "COURIER_WEBHOOK");
    expect(finance.recordDelivered).toHaveBeenCalledTimes(1);
  });
});
