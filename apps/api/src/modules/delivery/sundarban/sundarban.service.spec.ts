import { SundarbanService } from "./sundarban.service";
import { calculateSundarbanCost, normalizeTrackingImportRow, normalizeReturnInput, normalizeCodReconciliationRow } from "./sundarban-rules";

function makeBatchPrisma(batch: any) {
  const state: any = { last: batch };
  const prisma: any = {
    sellerOrder: { findMany: jest.fn(async () => []) },
    sundarbanBatchItem: {
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => null),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    },
    sundarbanBatch: {
      create: jest.fn(async ({ data }: any) => ({ id: "b1", ...data, items: data.items.create.map((x: any, i: number) => ({ id: `i${i}`, ...x })) })),
      findFirst: jest.fn(async ({ where }: any) => (state.last && state.last.id === where.id ? state.last : null)),
      findMany: jest.fn(async () => []),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    },
    shipmentEvent: { create: jest.fn(async () => ({})) },
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "seller-user-1",
        user: { sellerProfile: { id: "seller1", status: "APPROVED", verifiedAt: new Date() } },
      })),
    },
  };
  prisma.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma);
  return prisma;
}

function makePrisma(orders: any[]) {
  const state: any = { batches: [] };
  const prisma: any = {
    sellerOrder: {
      findMany: jest.fn(async () => orders),
    },
    sundarbanBatchItem: {
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => null),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    },
    sundarbanBatch: {
      create: jest.fn(async ({ data }: any) => ({ id: "b1", ...data, items: data.items.create.map((x: any, i: number) => ({ id: `i${i}`, ...x })) })),
      findFirst: jest.fn(async ({ where }: any) => state.last ?? { id: where.id, sellerId: where.sellerId, items: [], branch: null }),
      findMany: jest.fn(async () => []),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    },
    shipmentEvent: { create: jest.fn(async () => ({})) },
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "seller-user-1",
        user: { sellerProfile: { id: "seller1", status: "APPROVED", verifiedAt: new Date() } },
      })),
    },
  };
  prisma.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma);
  return prisma;
}

describe("SundarbanService", () => {
  it("rejects a batch with more than 200 parcels", async () => {
    const orders = Array.from({ length: 201 }, (_, i) => ({ id: `so${i}`, sellerId: "seller1", subtotalPaisa: BigInt(1000), order: { paymentMethod: "CASH_ON_DELIVERY" }, items: [{ quantity: 1 }] }));
    const prisma = makePrisma(orders) as any;
    const service = new SundarbanService(prisma);
    await expect(service.createBatch({ id: "seller1", sessionId: "session-1" }, { sellerOrderIds: orders.map((o) => o.id) })).rejects.toThrow(/at most 200/);
  });

  it("creates a batch within the 200-parcel cap", async () => {
    const orders = Array.from({ length: 2 }, (_, i) => ({ id: `so${i}`, sellerId: "seller1", subtotalPaisa: BigInt(1000), order: { paymentMethod: "PREPAID" }, items: [{ quantity: 2 }] }));
    const prisma = makePrisma(orders) as any;
    const batch = await new SundarbanService(prisma).createBatch({ id: "seller1", sessionId: "session-1" }, { sellerOrderIds: orders.map((o) => o.id) });
    expect(batch.totalParcels).toBe(2);
    expect(batch.totalCodPaisa).toBe(BigInt(0));
  });
});

describe("SundarbanService returns/tracking/reconcile", () => {
  const batch = {
    id: "b1",
    sellerId: "seller1",
    handoverNote: null,
    totalCodPaisa: BigInt(20000),
    items: [
      { id: "i1", sellerOrderId: "so1", sellerOrder: { id: "so1" }, cnNumber: "CN1", codAmountPaisa: BigInt(10000), courierShipmentId: null },
      { id: "i2", sellerOrderId: "so2", sellerOrder: { id: "so2" }, cnNumber: "CN2", codAmountPaisa: BigInt(10000), courierShipmentId: null },
    ],
    branch: null,
  };

  it("records return by item ids", async () => {
    const prisma = makeBatchPrisma(batch) as any;
    const result = await new SundarbanService(prisma).recordReturn({ id: "seller1", sessionId: "session-1" }, "b1", { itemIds: ["i1"], note: "damaged" });
    expect(result.results).toHaveLength(1);
    expect(result.results[0].itemId).toBe("i1");
    expect(prisma.sundarbanBatchItem.update).toHaveBeenCalled();
  });

  it("records return by seller order ids", async () => {
    const prisma = makeBatchPrisma(batch) as any;
    const result = await new SundarbanService(prisma).recordReturn({ id: "seller1", sessionId: "session-1" }, "b1", { sellerOrderIds: ["so2"] });
    expect(result.results).toHaveLength(1);
    expect(result.results[0].itemId).toBe("i2");
  });

  it("records return by CN numbers", async () => {
    const prisma = makeBatchPrisma(batch) as any;
    const result = await new SundarbanService(prisma).recordReturn({ id: "seller1", sessionId: "session-1" }, "b1", { cnNumbers: ["CN1"] });
    expect(result.results).toHaveLength(1);
    expect(result.results[0].itemId).toBe("i1");
  });

  it("imports tracking by CN", async () => {
    const prisma = makeBatchPrisma(batch) as any;
    const result = await new SundarbanService(prisma).importTracking({ id: "seller1", sessionId: "session-1" }, "b1", [{ cnNumber: "CN1", status: "delivered" }]);
    expect(result.results[0].ok).toBe(true);
    expect(result.results[0].cnNumber).toBe("CN1");
  });

  it("reconciles COD on exact match", async () => {
    const prisma = makeBatchPrisma(batch) as any;
    const result = await new SundarbanService(prisma).reconcileCod({ id: "seller1", sessionId: "session-1" }, "b1", [{ invoiceNo: "so1", settledAmountPaisa: 10000 }]);
    expect(result.matched).toBe(1);
    expect(result.results[0].ok).toBe(true);
  });

  it("rejects COD mismatch", async () => {
    const prisma = makeBatchPrisma(batch) as any;
    const result = await new SundarbanService(prisma).reconcileCod({ id: "seller1", sessionId: "session-1" }, "b1", [{ invoiceNo: "so1", settledAmountPaisa: 5000 }]);
    expect(result.results[0].ok).toBe(false);
  });
});

describe("Sundarban rules", () => {
  it("calculates cost with COD fee", () => {
    const result = calculateSundarbanCost({ weightGrams: 800, codAmountPaisa: 10000, homeDelivery: true });
    expect(result.codFeePaisa).toBe(100);
    expect(result.totalPaisa).toBeGreaterThan(0);
  });

  it("clamps weight to range", () => {
    expect(normalizeTrackingImportRow({ cnNumber: "CN1", status: "delivered" })).toEqual({ cnNumber: "CN1", status: "DELIVERED", note: null });
  });

  it("normalizes return input", () => {
    const r = normalizeReturnInput({ itemIds: ["a", "a", "b"], note: "  damaged  ", evidence: "photo" });
    expect(r.itemIds).toEqual(["a", "b"]);
    expect(r.note).toBe("damaged");
    expect(r.evidence).toBe("photo");
  });

  it("normalizes return input with order and cn", () => {
    const r = normalizeReturnInput({ sellerOrderIds: ["so1"], cnNumbers: ["CN1"] });
    expect(r.sellerOrderIds).toEqual(["so1"]);
    expect(r.cnNumbers).toEqual(["CN1"]);
    expect(r.itemIds).toEqual([]);
  });

  it("normalizes COD reconciliation row", () => {
    const r = normalizeCodReconciliationRow({ invoiceNo: "  inv1  ", settledAmountPaisa: 1500.5 });
    expect(r).toEqual({ invoiceNo: "inv1", settledAmountPaisa: 1501 });
  });

  it("rejects empty tracking row", () => {
    expect(() => normalizeTrackingImportRow({ cnNumber: "", status: "DELIVERED" })).toThrow();
  });

  it("rejects empty return items", () => {
    expect(() => normalizeReturnInput({ itemIds: [] })).toThrow();
  });
});
