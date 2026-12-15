import { DeliveryService } from "./delivery.service";

/**
 * COD settlement, booking cooldown, and failure reason rules.
 *
 * These tests use an in-memory fake Prisma client and prove:
 * 1. COD can be settled only after matching remittance.
 * 2. Short remittance flags RECONCILIATION_REQUIRED, never SETTLED.
 * 3. Booking cooldown grows after repeated failures.
 * 4. Courier failure text maps to a stable reason code.
 */

function makeCodService(initialStatus = "REMITTED", expected = 125000n, remitted: bigint | null = 125000n) {
  const row: Record<string, unknown> = {
    id: "cod-1",
    shipmentId: "shipment-1",
    sellerOrderId: "so-1",
    sellerId: "seller-1",
    status: initialStatus,
    expectedAmountPaisa: expected,
    collectedAmountPaisa: expected,
    collectedAt: new Date(),
    remittedAmountPaisa: remitted,
    remittedAt: remitted !== null ? new Date() : null,
    sellerPayablePaisa: null,
    commissionPaisa: null,
    adjustmentPaisa: 0n,
    discrepancyNote: null,
    settledAt: null,
    settledByUserId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    sellerOrder: { seller: { storeName: "Test Store" } },
  };
  const audits: Array<Record<string, unknown>> = [];
  const tx = {
    codSettlement: {
      findUnique: jest.fn(async () => row),
      findUniqueOrThrow: jest.fn(async () => row),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(row, data);
        return row;
      }),
      // Conditional status claim (service now uses updateMany + count check).
      updateMany: jest.fn(async ({ where, data }: { where: { id: string; status: unknown }; data: Record<string, unknown> }) => {
        const allowed = Array.isArray(where.status) ? (where.status as string[]) : [where.status as string];
        if (!allowed.includes(String(row.status))) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
    sellerOrder: {
      findUniqueOrThrow: jest.fn(async () => ({ orderId: "order-1" })),
      findUnique: jest.fn(async () => ({ subtotalPaisa: 100000n, commissionRateBps: 500, platformFundedDiscountPaisa: 0n, status: "DELIVERED" })),
    },
    // The seller ledger holds goods value minus commission. The delivery fee
    // stays out of it, so the COD settlement must match this net, not the
    // buyer's full cash amount.
    sellerLedgerEntry: {
      aggregate: jest.fn(async () => ({ _sum: { amountPaisa: 95000n } })),
      // No ledger row of this order sits inside a seller payout here, so the
      // COD settle guard lets the settlement through.
      count: jest.fn(async () => 0),
    },
    orderEvent: { create: jest.fn(async () => ({})) },
    adminAuditLog: { create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => { audits.push(data); return data; }) },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "session-1", userId: "admin-1", user: { role: "ADMIN" } })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    adminPermission: { findUnique: jest.fn(async () => ({ id: "perm-1" })) },
  };
  const service = new DeliveryService(prisma as never, {} as never, {} as never, {} as never);
  return { service, row, audits, tx };
}

describe("COD reconciliation", () => {
  it("settles only when remitted matches expected, with commission math", async () => {
    const { service, row, audits } = makeCodService();
    const result = await service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "SETTLE" });
    expect(row.status).toBe("SETTLED");
    // 5% of 100000 = 5000; payable follows the ledger (100000 - 5000).
    expect(row.commissionPaisa).toBe(5000n);
    expect(row.sellerPayablePaisa).toBe(95000n);
    expect(result.settlement.status).toBe("SETTLED");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: "COD_SETTLE" });
  });

  it("refuses a settlement whose adjustment exceeds the seller earning", async () => {
    const { service } = makeCodService();
    await expect(service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "SETTLE", adjustmentPaisa: "95001" })).rejects.toThrow("larger than the seller's earning");
  });

  it("refuses to settle before remittance", async () => {
    const { service } = makeCodService("COLLECTED", 125000n, null);
    await expect(service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "SETTLE" })).rejects.toThrow("settled only after remittance");
  });

  it("flags short remittance as RECONCILIATION_REQUIRED, not settled", async () => {
    const { service, row } = makeCodService("COLLECTED", 125000n, null);
    const result = await service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "MARK_REMITTED", remittedAmountPaisa: "100000" });
    expect(row.status).toBe("RECONCILIATION_REQUIRED");
    expect(result.settlement.status).toBe("RECONCILIATION_REQUIRED");
    expect(row.discrepancyNote).toContain("differs from expected");
  });

  it("flags a settled COD record for return refund offset", async () => {
    const { service, row } = makeCodService("SETTLED", 125000n, 125000n);
    await service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "FLAG_RETURN" });
    expect(row.status).toBe("DISPUTED");
    expect(row.discrepancyNote).toContain("return");
  });

  it("refuses plain dispute on a settled record and points to Flag return", async () => {
    const { service } = makeCodService("SETTLED", 125000n, 125000n);
    await expect(service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "FLAG_DISPUTE" })).rejects.toThrow("Flag return");
  });

  it("resolves a disputed settled COD record back to SETTLED", async () => {
    const { service, row } = makeCodService("DISPUTED", 125000n, 125000n);
    row.sellerPayablePaisa = 95000n;
    row.settledAt = new Date();
    row.settledByUserId = "admin-1";
    await service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "RESOLVE" });
    expect(row.status).toBe("SETTLED");
    expect(row.discrepancyNote).toBeNull();
  });

  it("resolves a collected COD record back to COLLECTED", async () => {
    const { service, row } = makeCodService("DISPUTED", 125000n, null);
    await service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "RESOLVE" });
    expect(row.status).toBe("COLLECTED");
  });

  it("rejects RESOLVE when the record is not disputed", async () => {
    const { service } = makeCodService();
    await expect(service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "RESOLVE" })).rejects.toThrow("Only a disputed COD record can be resolved here.");
  });

  it("marks matching remittance as REMITTED", async () => {
    const { service, row } = makeCodService("COLLECTED", 125000n, null);
    await service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "MARK_REMITTED", remittedAmountPaisa: "125000" });
    expect(row.status).toBe("REMITTED");
    expect(row.remittedAmountPaisa).toBe(125000n);
  });
});

describe("booking cooldown", () => {
  it("is zero for the first two failures, 15 minutes after the third, one day after eight", () => {
    const { service } = makeCodService();
    const cooldown = (service as unknown as { bookingCooldownSeconds: (n: number) => number }).bookingCooldownSeconds.bind(service);
    expect(cooldown(1)).toBe(0);
    expect(cooldown(2)).toBe(0);
    expect(cooldown(3)).toBe(15 * 60);
    expect(cooldown(7)).toBe(15 * 60);
    expect(cooldown(8)).toBe(24 * 60 * 60);
  });
});

describe("failure reason mapping", () => {
  it("maps courier free text to stable codes", () => {
    const { service } = makeCodService();
    const map = (service as unknown as { failureReasonFromProviderStatus: (s: string) => string }).failureReasonFromProviderStatus.bind(service);
    expect(map("Customer unavailable")).toBe("CUSTOMER_UNAVAILABLE");
    expect(map("Wrong address")).toBe("WRONG_ADDRESS");
    expect(map("Customer refused parcel")).toBe("CUSTOMER_REFUSED");
    expect(map("Parcel damaged")).toBe("PARCEL_DAMAGED");
    expect(map("Parcel lost in transit")).toBe("PARCEL_LOST");
    expect(map("Delivery delayed")).toBe("DELAYED");
    expect(map("unknown text")).toBe("COURIER_ERROR");
  });

  it("keeps an unknown seller reason as OTHER", () => {
    const { service } = makeCodService();
    const parse = (service as unknown as { parseFailureReason: (s?: string) => string }).parseFailureReason.bind(service);
    expect(parse("WRONG_ADDRESS")).toBe("WRONG_ADDRESS");
    expect(parse("nonsense")).toBe("OTHER");
    expect(parse(undefined)).toBe("OTHER");
  });
});

describe("multi-seller COD expected amount", () => {
  it("splits the order cash due across parcels by share", async () => {
    const tx = {
      sellerOrder: {
        findMany: jest.fn(async () => ([
          { id: "so-a", subtotalPaisa: 30000n, platformFundedDiscountPaisa: 0n, deliveryFeePaisa: 2000n },
          { id: "so-b", subtotalPaisa: 20000n, platformFundedDiscountPaisa: 0n, deliveryFeePaisa: 1000n },
        ])),
      },
    };
    const service = new DeliveryService({} as never, {} as never, {} as never, {} as never);
    const helper = (service as unknown as { codExpectedAmountForSellerOrder: (tx: unknown, so: unknown) => Promise<bigint> }).codExpectedAmountForSellerOrder.bind(service);
    const soA = { id: "so-a", orderId: "order-1", order: { codDuePaisa: 53000n, totalPaisa: 53000n } };
    const soB = { id: "so-b", orderId: "order-1", order: { codDuePaisa: 53000n, totalPaisa: 53000n } };
    const a = await helper(tx, soA);
    const b = await helper(tx, soB);
    expect(a + b).toBe(53000n);
    expect([a, b]).toContain(32000n);
    expect([a, b]).toContain(21000n);
  });
});
