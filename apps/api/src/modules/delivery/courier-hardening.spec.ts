/* eslint-disable @typescript-eslint/no-explicit-any */
import { CourierClient } from "./courier-client";
import { DeliveryService } from "./delivery.service";

/**
 * Batch-7 courier hardening (mock providers only, no live calls).
 * Pins four real gaps found in audit:
 *  1. Intermediate courier statuses never landed on CourierShipment.status,
 *     so stale events after OUT_FOR_DELIVERY looked "forward", a repeated
 *     DELIVERY_FAILED poll re-counted the failure, and DELIVERY_FAILED /
 *     RETURNED after DELIVERED flipped or notified against a terminal parcel.
 *  2. A successful booking retry after a recorded failure was discarded
 *     (the failure row has a provider, and the success transaction returned
 *     it untouched), a cancelled parcel could never be rebooked, and two
 *     concurrent bookings both called the provider (duplicate parcel/COD).
 *  3. Concurrent duplicate webhooks (non-Paperfly) both took over the same
 *     unprocessed claim and applied twice.
 *  4. RouteXpress provider calls had no timeout, so a hung courier hung the
 *     seller request (and any retry could double-book).
 */

const AUTH = `Bearer ${"a".repeat(48)}`;

function applyData(row: any, data: any) {
  for (const [key, value] of Object.entries(data ?? {})) {
    if (key === "events") continue;
    if (value && typeof value === "object" && "increment" in (value as any)) {
      row[key] = (row[key] ?? 0) + (value as any).increment;
    } else {
      row[key] = value;
    }
  }
  return row;
}

// ---------------------------------------------------------------- status
function statusService(currentStatus: string, providerStatus = "out for delivery") {
  const shipment: any = {
    id: "shipment-1",
    status: currentStatus,
    providerStatus,
    provider: "PAPERFLY",
    courierName: "Paperfly",
    cancelledAt: null,
    shippedAt: null,
    deliveredAt: null,
    failedAttemptCount: 0,
    sellerOrder: {
      id: "so-1", orderId: "order-1", subtotalPaisa: 100_000n, sellerId: "seller-1",
      order: { id: "order-1", userId: "user-1", paymentMethod: "CASH_ON_DELIVERY", user: { phone: "01712345678" } },
    },
  };
  const tx: any = {
    $executeRaw: jest.fn(async () => 1),
    courierShipment: {
      findUnique: jest.fn(async () => shipment),
      update: jest.fn(async ({ data }: any) => { applyData(shipment, data); return { ...shipment, events: [] }; }),
    },
    sellerOrder: {
      update: jest.fn(async () => ({})),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findMany: jest.fn(async () => [{ status: "SHIPPED" }]),
    },
    order: { update: jest.fn(async () => ({})) },
    orderEvent: { create: jest.fn(async () => ({})) },
    deliveryFailureAttempt: { create: jest.fn(async () => ({})) },
    sellerNotification: { create: jest.fn(async () => ({})) },
    customerNotification: { createMany: jest.fn(async () => ({ count: 1 })) },
  };
  const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const finance = { recordDelivered: jest.fn(async () => ({ posted: true })) };
  const service = new DeliveryService(prisma, {} as never, finance as never, {} as never, {} as never, {} as never);
  return { service, shipment, tx, finance };
}

describe("courier status monotonicity", () => {
  it("persists intermediate statuses and drops a stale step after OUT_FOR_DELIVERY", async () => {
    const { service, shipment, tx } = statusService("LABEL_CREATED", "booked");
    await service.applyStatusUpdate("shipment-1", { providerStatus: "picked", mapping: "PICKED_UP" }, "COURIER_WEBHOOK");
    expect(shipment.status).toBe("PICKED_UP");
    await service.applyStatusUpdate("shipment-1", { providerStatus: "out", mapping: "OUT_FOR_DELIVERY" }, "COURIER_WEBHOOK");
    expect(shipment.status).toBe("OUT_FOR_DELIVERY");

    const eventsBefore = tx.orderEvent.create.mock.calls.length;
    const notesBefore = tx.sellerNotification.create.mock.calls.length;
    await service.applyStatusUpdate("shipment-1", { providerStatus: "picked again", mapping: "PICKED_UP" }, "COURIER_WEBHOOK");
    expect(shipment.status).toBe("OUT_FOR_DELIVERY");
    expect(tx.orderEvent.create.mock.calls.length).toBe(eventsBefore);
    expect(tx.sellerNotification.create.mock.calls.length).toBe(notesBefore);
  });

  it("counts one failed attempt once, then allows a reattempt back out for delivery", async () => {
    const { service, shipment, tx } = statusService("OUT_FOR_DELIVERY");
    await service.applyStatusUpdate("shipment-1", { providerStatus: "customer unavailable", mapping: "DELIVERY_FAILED" }, "COURIER_WEBHOOK");
    expect(shipment.status).toBe("DELIVERY_FAILED");
    expect(shipment.failedAttemptCount).toBe(1);

    // Tracking poll repeats the same failure word: no second attempt row.
    await service.applyStatusUpdate("shipment-1", { providerStatus: "customer unavailable", mapping: "DELIVERY_FAILED" }, "COURIER_STATUS_REFRESHED");
    expect(shipment.failedAttemptCount).toBe(1);
    expect(tx.deliveryFailureAttempt.create).toHaveBeenCalledTimes(1);

    await service.applyStatusUpdate("shipment-1", { providerStatus: "out again", mapping: "OUT_FOR_DELIVERY" }, "COURIER_WEBHOOK");
    expect(shipment.status).toBe("OUT_FOR_DELIVERY");

    // A genuinely new failure after the reattempt counts again.
    await service.applyStatusUpdate("shipment-1", { providerStatus: "customer unavailable", mapping: "DELIVERY_FAILED" }, "COURIER_WEBHOOK");
    expect(shipment.failedAttemptCount).toBe(2);
  });

  it("never flips or re-notifies a terminal parcel (RETURNED/FAILED after DELIVERED)", async () => {
    const { service, shipment, tx, finance } = statusService("DELIVERED", "delivered");
    await service.applyStatusUpdate("shipment-1", { providerStatus: "returned to merchant", mapping: "RETURNED" }, "COURIER_WEBHOOK");
    expect(shipment.status).toBe("DELIVERED");
    await service.applyStatusUpdate("shipment-1", { providerStatus: "customer unavailable", mapping: "DELIVERY_FAILED" }, "COURIER_WEBHOOK");
    expect(shipment.status).toBe("DELIVERED");
    expect(shipment.failedAttemptCount).toBe(0);
    expect(tx.deliveryFailureAttempt.create).not.toHaveBeenCalled();
    expect(tx.sellerNotification.create).not.toHaveBeenCalled();
    expect(tx.customerNotification.createMany).not.toHaveBeenCalled();
    expect(finance.recordDelivered).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- booking
function bookingService(initialShipment: any, book: jest.Mock) {
  const state: any = { shipment: initialShipment, cod: null as any, attempts: [] as any[] };
  const pickup = {
    id: "pickup-1", label: "Shop", contactName: "Seller", phone: "01712345678",
    addressLine: "House 1, Dhaka", area: "Dhanmondi", upazila: "Dhanmondi",
    district: "Dhaka", division: "Dhaka", postalCode: "1205",
    isDefault: true, isActive: true, verificationStatus: "VERIFIED", createdAt: new Date(),
  };
  const sellerOrder = () => ({
    id: "so-1234567890", sellerId: "seller-1", status: "PROCESSING",
    parcelReadyAt: new Date(), deliveryFeePaisa: 6000n, parcelWeightGrams: 500,
    parcelLengthCm: null, parcelWidthCm: null, parcelHeightCm: null, billableWeightGrams: 500,
    shipment: state.shipment ? { ...state.shipment } : null,
    items: [{ productNameEn: "Widget", quantity: 1, cancelledQuantity: 0 }],
    order: {
      id: "order-1", status: "CONFIRMED", paymentMethod: "CASH_ON_DELIVERY",
      paymentStatus: "UNPAID", totalPaisa: 106_000n, codDuePaisa: 106_000n,
      addressSnapshotVersion: 1,
      addressSnapshot: {
        recipientName: "Rahim Uddin", phone: "01712345678", addressLine: "House 12, Road 4, Dhanmondi",
        area: "Dhanmondi", upazila: "Dhanmondi", district: "Dhaka", division: "Dhaka", postalCode: "1205",
        geo: { divisionId: 3, districtId: 18, upazilaId: 155, postcodeId: 1205 },
      },
      user: { name: "Rahim Uddin", phone: "01712345678" },
    },
  });
  const tx: any = {
    $executeRaw: jest.fn(async () => 1),
    customerSession: {
      findFirst: jest.fn(async () => ({
        userId: "user-seller",
        user: { sellerProfile: { id: "seller-1", status: "APPROVED", verifiedAt: null } },
      })),
    },
    courierShipment: {
      findUnique: jest.fn(async () => (state.shipment ? { ...state.shipment } : null)),
      create: jest.fn(async ({ data }: any) => {
        if (state.shipment) throw Object.assign(new Error("unique"), { code: "P2002" });
        state.shipment = applyData({ id: "shipment-1", bookingAttempts: 0, events: [] }, data);
        return { ...state.shipment, events: [] };
      }),
      upsert: jest.fn(async ({ create, update }: any) => {
        if (!state.shipment) state.shipment = applyData({ id: "shipment-1", bookingAttempts: 0 }, create);
        else applyData(state.shipment, update);
        return { ...state.shipment, events: [] };
      }),
      update: jest.fn(async ({ data }: any) => { applyData(state.shipment, data); return { ...state.shipment, events: [] }; }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        if (!state.shipment || state.shipment.id !== where.id) return { count: 0 };
        if ("lastBookingError" in where && (state.shipment.lastBookingError ?? null) !== where.lastBookingError) return { count: 0 };
        applyData(state.shipment, data);
        return { count: 1 };
      }),
    },
    sellerOrder: { update: jest.fn(async () => ({})) },
    sellerPickupAddress: { update: jest.fn(async () => ({})) },
    orderEvent: { create: jest.fn(async () => ({})) },
    adminNotification: { create: jest.fn(async () => ({})) },
    courierBookingAttempt: { create: jest.fn(async ({ data }: any) => { state.attempts.push(data); return data; }) },
    codSettlement: {
      findUnique: jest.fn(async () => state.cod),
      upsert: jest.fn(async ({ create, update }: any) => {
        if (!state.cod) state.cod = { id: "cod-1", ...create };
        else applyData(state.cod, update);
        return state.cod;
      }),
    },
  };
  const prisma: any = {
    $transaction: jest.fn(async (fn: any) => fn(tx)),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1", userId: "user-seller",
        user: { sellerProfile: { id: "seller-1", storeName: "Shop" } },
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    sellerOrder: { findFirst: jest.fn(async () => sellerOrder()) },
    sellerCourierPreferences: { findUnique: jest.fn(async () => null) },
    sellerPickupAddress: { findMany: jest.fn(async () => [pickup]) },
    cmsSetting: { findUnique: jest.fn(async () => null) },
    courierBookingAttempt: { findFirst: jest.fn(async () => null) },
  };
  const client: any = { book };
  const sellerCouriers: any = { bookingKey: () => "booking-key-1", accountCredentials: () => null };
  const permissions: any = {
    resolveBookingAccount: jest.fn(async () => ({ choice: { accountType: "CENTRAL" }, account: null })),
  };
  const service = new DeliveryService(prisma, client, {} as never, sellerCouriers, permissions, {} as never);
  (service as any).settings = async () => [];
  return { service, state };
}

const booked = (tracking: string) => ({
  consignmentId: tracking, trackingNumber: tracking, trackingUrl: null,
  codAmountPaisa: 106_000n, deliveryChargePaisa: 6000n, providerStatus: "booked", raw: {},
});

describe("courier booking claim / retry", () => {
  it("persists a successful retry after a recorded booking failure", async () => {
    const failedRow = {
      id: "shipment-1", sellerOrderId: "so-1234567890", provider: "PAPERFLY",
      trackingNumber: "", status: "LABEL_CREATED", bookingAttempts: 1,
      lastBookingError: "provider refused", cancelledAt: null,
    };
    const book = jest.fn(async () => booked("PF-200"));
    const { service, state } = bookingService(failedRow, book);
    const result: any = await service.bookDelivery(AUTH, "so-1234567890", "paperfly");
    expect(book).toHaveBeenCalledTimes(1);
    expect(state.shipment.trackingNumber).toBe("PF-200");
    expect(result.shipment.trackingNumber).toBe("PF-200");
    expect(state.cod?.expectedAmountPaisa).toBe(106_000n);
  });

  it("allows rebooking after a cancelled booking and resets the parcel state", async () => {
    const cancelledRow = {
      id: "shipment-1", sellerOrderId: "so-1234567890", provider: "PAPERFLY",
      trackingNumber: "PF-OLD", status: "DELIVERY_FAILED", bookingAttempts: 1,
      lastBookingError: null, cancelledAt: new Date(), failureReason: "OTHER",
    };
    const book = jest.fn(async () => booked("PF-NEW"));
    const { service, state } = bookingService(cancelledRow, book);
    const result: any = await service.bookDelivery(AUTH, "so-1234567890", "paperfly");
    expect(book).toHaveBeenCalledTimes(1);
    expect(state.shipment.trackingNumber).toBe("PF-NEW");
    expect(state.shipment.cancelledAt).toBeNull();
    expect(state.shipment.status).toBe("LABEL_CREATED");
    expect(result.replayed).toBeUndefined();
  });

  it("calls the provider once for two concurrent bookings of one parcel", async () => {
    let release!: (value: unknown) => void;
    const book = jest.fn(() => new Promise((resolve) => { release = resolve; }));
    const { service, state } = bookingService(null, book as never);
    const first = service.bookDelivery(AUTH, "so-1234567890", "paperfly");
    // Let the first booking reach the provider, then start the duplicate.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = service.bookDelivery(AUTH, "so-1234567890", "paperfly");
    const settled = Promise.allSettled([first, second]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    release(booked("PF-300"));
    const [firstResult, secondResult] = await settled;
    expect(book).toHaveBeenCalledTimes(1);
    expect(firstResult.status).toBe("fulfilled");
    // The duplicate is refused with a conflict (or replayed), never booked.
    if (secondResult.status === "rejected") {
      expect(String((secondResult.reason as Error)?.message ?? "")).toMatch(/already|wait|progress/i);
    }
    expect(state.shipment.trackingNumber).toBe("PF-300");
  });

  it("does not overwrite a collected/settled COD record on rebooking", async () => {
    const cancelledRow = {
      id: "shipment-1", sellerOrderId: "so-1234567890", provider: "PAPERFLY",
      trackingNumber: "PF-OLD", status: "DELIVERY_FAILED", bookingAttempts: 1,
      lastBookingError: null, cancelledAt: new Date(),
    };
    const book = jest.fn(async () => booked("PF-NEW2"));
    const { service, state } = bookingService(cancelledRow, book);
    state.cod = {
      id: "cod-1", shipmentId: "shipment-1", sellerOrderId: "so-1234567890", sellerId: "seller-1",
      status: "SETTLED", expectedAmountPaisa: 90_000n, accountType: "CENTRAL",
    };
    await service.bookDelivery(AUTH, "so-1234567890", "paperfly");
    expect(state.cod.status).toBe("SETTLED");
    expect(state.cod.expectedAmountPaisa).toBe(90_000n);
  });
});

// ---------------------------------------------------------------- webhook claim
describe("courier webhook concurrent claim", () => {
  const original = process.env.STEADFAST_WEBHOOK_SECRET;
  beforeAll(() => { process.env.STEADFAST_WEBHOOK_SECRET = "test-webhook-secret"; });
  afterAll(() => {
    if (original === undefined) delete process.env.STEADFAST_WEBHOOK_SECRET;
    else process.env.STEADFAST_WEBHOOK_SECRET = original;
  });

  it("applies a concurrent duplicate webhook only once (non-Paperfly)", async () => {
    const rows: any[] = [];
    const prisma: any = {
      courierWebhookEvent: {
        create: async ({ data }: any) => {
          if (rows.length) throw Object.assign(new Error("unique"), { code: "P2002" });
          const row = { id: "evt-1", processed: false, createdAt: new Date(), error: null, ...data };
          rows.push(row);
          return row;
        },
        findFirst: async () => (rows[0] ? { ...rows[0] } : null),
        update: async ({ where, data }: any) => {
          const row = rows.find((entry) => entry.id === where.id);
          if (row) Object.assign(row, data);
          return row;
        },
        updateMany: async ({ where, data }: any) => {
          const row = rows.find((entry) => entry.id === where.id);
          if (!row || row.processed !== where.processed) return { count: 0 };
          if ("error" in where && (row.error ?? null) !== where.error) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        },
      },
      courierShipment: { findFirst: async () => ({ id: "ship-1" }) },
    };
    let release!: () => void;
    const apply = jest.fn(() => new Promise((resolve) => { release = () => resolve({} as never); }));
    const client: any = {
      verifyWebhook: async () => ({ valid: true }),
      parseWebhook: () => ({
        consignment: "C-100", merchantOrderId: "M-100",
        update: { providerStatus: "delivered", mapping: "DELIVERED", description: null },
      }),
    };
    const service = new DeliveryService(prisma, client, {} as never, {} as never, {} as never, {} as never);
    (service as any).settings = async () => [];
    jest.spyOn(service, "applyStatusUpdate").mockImplementation(apply as never);
    const body = { consignment_id: "C-100", status: "delivered" };
    const headers = { "x-steadfast-signature": "sig" };

    const first = service.handleWebhook("steadfast", body, headers);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await service.handleWebhook("steadfast", body, headers);
    expect(second).toMatchObject({ duplicate: true });
    release();
    await first;
    expect(apply).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------- timeout
describe("courier provider timeout", () => {
  const original = process.env.COURIER_PROVIDER_TIMEOUT_MS;
  beforeAll(() => { process.env.COURIER_PROVIDER_TIMEOUT_MS = "25"; });
  afterAll(() => {
    if (original === undefined) delete process.env.COURIER_PROVIDER_TIMEOUT_MS;
    else process.env.COURIER_PROVIDER_TIMEOUT_MS = original;
  });

  it("fails a hung booking as BOOKING_UNKNOWN instead of hanging", async () => {
    const client = new CourierClient({ get: () => undefined } as never, {} as never);
    (client as any).buildClient = async () => ({ createOrder: () => new Promise(() => undefined) });
    await expect(client.book("REDX", {
      merchantOrderId: "ANAN-1", recipientName: "Rahim", recipientPhone: "01712345678",
      recipientAddress: "House 12, Dhaka", codAmountPaisa: 100_000n, itemDescription: "Widget",
      itemQuantity: 1, storeId: "1", storeName: "Shop", deliveryAreaId: 1, deliveryAreaName: "Dhaka",
    })).rejects.toThrow(/BOOKING_UNKNOWN/);
  });

  it("fails a hung status refresh with a timeout error", async () => {
    const client = new CourierClient({ get: () => undefined } as never, {} as never);
    (client as any).buildClient = async () => ({
      statusByInvoice: () => new Promise(() => undefined),
      getOrderStatus: () => new Promise(() => undefined),
    });
    await expect(client.fetchStatus("STEADFAST", "C-1", "ANAN-1")).rejects.toThrow(/timed out|timeout/i);
  });
});
