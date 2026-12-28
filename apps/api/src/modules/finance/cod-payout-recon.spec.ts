import { ConflictException } from "@nestjs/common";
import { DeliveryService } from "../delivery/delivery.service";
import { SellerFinanceService } from "./seller-finance.service";

/**
 * COD collected vs settlement reconciliation.
 *
 * Cash-on-delivery earnings are paid to the seller from the courier
 * remittance (the COD settlement screen records that manual transfer). The
 * seller ledger also receives the same SALE/COMMISSION rows on delivery, so
 * the payout path used to pay the same earnings a second time and the two
 * totals never agreed.
 *
 * These tests pin the production rules:
 *  1. a payout sweep never pays SALE/COMMISSION rows of a COD order;
 *     REFUND/ADJUSTMENT rows still count, so a clawback still lands;
 *  2. the seller's available/pending balance uses the same rule;
 *  3. COD settlement refuses when the parcel's earnings are already held by
 *     a payout, so the cash cannot go out twice.
 *
 * The fake client evaluates the Prisma where-object the service passes, so a
 * broken filter makes a test fail instead of passing on a mock that returns
 * whatever the test wants.
 */

type LedgerRow = {
  id: string;
  sellerId: string;
  sellerOrderId: string | null;
  payoutId: string | null;
  kind: string;
  amountPaisa: bigint;
  availableAt: Date;
  sellerOrder?: { order?: { paymentMethod: string } } | null;
};

const PAST = new Date("2020-01-01T00:00:00Z");

/** Small Prisma where evaluator: OR/AND, is, not, in, lte, gt, equality. */
function evalWhere(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const [key, condition] of Object.entries(where)) {
    if (condition === undefined) continue;
    if (key === "OR") {
      if (!(condition as Record<string, unknown>[]).some((clause) => evalWhere(row, clause))) return false;
      continue;
    }
    if (key === "AND") {
      if (!(condition as Record<string, unknown>[]).every((clause) => evalWhere(row, clause))) return false;
      continue;
    }
    const value = row[key];
    if (condition === null) {
      if (value !== null && value !== undefined) return false;
      continue;
    }
    if (typeof condition !== "object") {
      if (value !== condition) return false;
      continue;
    }
    const clause = condition as Record<string, unknown>;
    if ("is" in clause) {
      if (clause.is === null) {
        if (value !== null && value !== undefined) return false;
      } else if (!value || !evalWhere(value as Record<string, unknown>, clause.is as Record<string, unknown>)) {
        return false;
      }
      continue;
    }
    if ("not" in clause) {
      const negated = clause.not as unknown;
      if (typeof negated === "object" && negated !== null) {
        if (value && evalWhere(value as Record<string, unknown>, negated as Record<string, unknown>)) return false;
      } else if (value === negated) {
        return false;
      }
      continue;
    }
    if ("in" in clause) {
      if (!(clause.in as unknown[]).includes(value)) return false;
      continue;
    }
    if ("lte" in clause) {
      if (!(value instanceof Date) || value.getTime() > (clause.lte as Date).getTime()) return false;
      continue;
    }
    if ("gt" in clause) {
      if (!(value instanceof Date) || value.getTime() <= (clause.gt as Date).getTime()) return false;
      continue;
    }
    return false;
  }
  return true;
}

function ledgerFixture(): LedgerRow[] {
  return [
    {
      id: "e-online-sale",
      sellerId: "seller-1",
      sellerOrderId: "so-online",
      payoutId: null,
      kind: "SALE",
      amountPaisa: 50_000n,
      availableAt: PAST,
      sellerOrder: { order: { paymentMethod: "SSLCOMMERZ" } },
    },
    {
      id: "e-online-commission",
      sellerId: "seller-1",
      sellerOrderId: "so-online",
      payoutId: null,
      kind: "COMMISSION",
      amountPaisa: -2_500n,
      availableAt: PAST,
      sellerOrder: { order: { paymentMethod: "SSLCOMMERZ" } },
    },
    {
      id: "e-cod-sale",
      sellerId: "seller-1",
      sellerOrderId: "so-cod",
      payoutId: null,
      kind: "SALE",
      amountPaisa: 30_000n,
      availableAt: PAST,
      sellerOrder: { order: { paymentMethod: "CASH_ON_DELIVERY" } },
    },
    {
      id: "e-cod-refund",
      sellerId: "seller-1",
      sellerOrderId: "so-cod",
      payoutId: null,
      kind: "REFUND",
      amountPaisa: -5_000n,
      availableAt: PAST,
      sellerOrder: { order: { paymentMethod: "CASH_ON_DELIVERY" } },
    },
  ];
}

describe("race: COD collected vs seller payout reconciliation", () => {
  it("pays only non-COD earnings; a COD refund debit still counts", async () => {
    const rows = ledgerFixture();
    const created: Array<Record<string, unknown>> = [];
    const claimed: string[] = [];
    const tx = {
      $queryRaw: jest.fn(async () => [{ locked: true }]),
      $executeRaw: jest.fn(async () => 0),
      customerSession: {
        findFirst: jest.fn(async () => ({
          userId: "seller-user-1",
          user: { role: "SELLER", isActive: true, sellerProfile: { id: "seller-1", status: "APPROVED", verifiedAt: new Date() } },
        })),
      },
      sellerPayout: {
        count: jest.fn(async () => 0),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          created.push(data);
          return { id: "po-1", ...data };
        }),
      },
      sellerLedgerEntry: {
        findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
          rows.filter((row) => evalWhere(row as unknown as Record<string, unknown>, where))),
        updateMany: jest.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
          claimed.push(...where.id.in);
          return { count: where.id.in.length };
        }),
      },
    };
    const auth = { seller: jest.fn(async () => ({ id: "seller-1", sessionId: "sess-seller" })) };
    const service = new SellerFinanceService({ $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)) } as never, auth as never);

    await service.requestPayout(undefined, { method: "BKASH", accountReference: "01700000000" });

    // 500.00 sale − 25.00 commission − 50.00 COD clawback = 425.00 taka.
    expect(created[0].amountPaisa).toBe(42_500n);
    expect(claimed.sort()).toEqual(["e-cod-refund", "e-online-commission", "e-online-sale"]);
  });

  it("reports an available balance that leaves COD cash out", async () => {
    const rows = ledgerFixture();
    const prisma: Record<string, unknown> = {
      $queryRaw: jest.fn(async () => []),
      $executeRaw: jest.fn(async () => 0),
      sellerOrder: {
        findMany: jest.fn(async () => []),
        count: jest.fn(async () => 1),
        groupBy: jest.fn(async () => []),
      },
      sellerLedgerEntry: {
        findMany: jest.fn(async () => []),
        groupBy: jest.fn(async () => []),
        aggregate: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
          const matched = rows.filter((row) => evalWhere(row as unknown as Record<string, unknown>, where));
          return { _sum: { amountPaisa: matched.reduce((total, row) => total + row.amountPaisa, 0n) } };
        }),
      },
      sellerPayout: { findMany: jest.fn(async () => []) },
      sellerProfile: { findUnique: jest.fn(async () => ({ commissionRateBps: 0 })) },
      commissionPolicy: { findUnique: jest.fn(async () => ({ defaultRateBps: 0 })) },
      sellerNotification: { findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
    };
    prisma.$transaction = jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(prisma));
    const auth = { seller: jest.fn(async () => ({ id: "seller-1", sessionId: "sess-seller" })) };
    const service = new SellerFinanceService(prisma as never, auth as never);

    const result = await service.summary(undefined);

    // Online 475.00 plus the COD refund clawback −50.00; COD sale 300.00 is paid
    // by the COD settlement, so it is not available for a payout.
    expect(result.summary.availablePaisa).toBe("42500");
    expect(result.summary.pendingPaisa).toBe("0");
  });

  it("refuses to settle COD when the earnings are already held in a payout", async () => {
    const row: Record<string, unknown> = {
      id: "cod-1",
      shipmentId: "shipment-1",
      sellerOrderId: "so-1",
      sellerId: "seller-1",
      status: "REMITTED",
      expectedAmountPaisa: 125_000n,
      collectedAmountPaisa: 125_000n,
      collectedAt: new Date(),
      remittedAmountPaisa: 125_000n,
      remittedAt: new Date(),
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
    const tx = {
      // Session-revocation guard (batch 4): advisory lock + live admin session.
      $executeRaw: jest.fn(async () => 0),
      customerSession: {
        findFirst: jest.fn(async () => ({
          userId: "admin-1",
          user: { id: "admin-1", role: "ADMIN", isSuperAdmin: true, adminPermissions: [] },
        })),
      },
      codSettlement: {
        findUnique: jest.fn(async () => row),
        updateMany: jest.fn(async () => ({ count: 1 })),
        findUniqueOrThrow: jest.fn(async () => row),
      },
      sellerLedgerEntry: {
        count: jest.fn(async ({ where }: { where: { payoutId?: { not: null } } }) =>
          where.payoutId ? 1 : 0),
        aggregate: jest.fn(async () => ({ _sum: { amountPaisa: 95_000n } })),
      },
      sellerOrder: {
        findUnique: jest.fn(async () => ({ subtotalPaisa: 100_000n, commissionRateBps: 500, platformFundedDiscountPaisa: 0n, status: "DELIVERED" })),
        findUniqueOrThrow: jest.fn(async () => ({ orderId: "order-1" })),
      },
      adminAuditLog: { create: jest.fn(async () => ({})) },
      orderEvent: { create: jest.fn(async () => ({})) },
      paymentJournalEntry: { createMany: jest.fn(async () => ({ count: 2 })), findUnique: jest.fn(async () => ({ id: "j-1" })) },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
      customerSession: {
        findFirst: jest.fn(async () => ({ id: "session-1", userId: "admin-1", user: { role: "ADMIN" } })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      adminPermission: { findUnique: jest.fn(async () => ({ id: "perm-1" })) },
    };
    const service = new DeliveryService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never);

    await expect(service.reconcileCod("Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "cod-1", { action: "SETTLE" }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.codSettlement.updateMany).not.toHaveBeenCalled();
  });
});
