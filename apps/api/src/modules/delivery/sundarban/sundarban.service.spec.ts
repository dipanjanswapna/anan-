import { SundarbanService } from "./sundarban.service";
import { calculateSundarbanCost, normalizeTrackingImportRow, normalizeReturnInput, normalizeCodReconciliationRow } from "./sundarban-rules";

function makePrisma(orders: any[]) {
  const state: any = { batches: [] };
  return {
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
  };
}

describe("SundarbanService", () => {
  it("rejects a batch with more than 200 parcels", async () => {
    const orders = Array.from({ length: 201 }, (_, i) => ({ id: `so${i}`, sellerId: "seller1", subtotalPaisa: BigInt(1000), order: { paymentMethod: "CASH_ON_DELIVERY" }, items: [{ quantity: 1 }] }));
    const prisma = makePrisma(orders) as any;
    const service = new SundarbanService(prisma);
    await expect(service.createBatch("seller1", { sellerOrderIds: orders.map((o) => o.id) })).rejects.toThrow(/at most 200/);
  });

  it("creates a batch within the 200-parcel cap", async () => {
    const orders = Array.from({ length: 2 }, (_, i) => ({ id: `so${i}`, sellerId: "seller1", subtotalPaisa: BigInt(1000), order: { paymentMethod: "PREPAID" }, items: [{ quantity: 2 }] }));
    const prisma = makePrisma(orders) as any;
    const batch = await new SundarbanService(prisma).createBatch("seller1", { sellerOrderIds: orders.map((o) => o.id) });
    expect(batch.totalParcels).toBe(2);
    expect(batch.totalCodPaisa).toBe(BigInt(0));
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
