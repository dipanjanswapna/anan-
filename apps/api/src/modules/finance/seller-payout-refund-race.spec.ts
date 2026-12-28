import { ConflictException } from "@nestjs/common";
import { AdminFinanceService, SellerFinanceService } from "./seller-finance.service";

/**
 * Seller payout vs refund race.
 *
 * A refund posts a negative ledger entry. If that entry lands after the
 * payout sweep, the payout amount still holds the pre-refund money, and the
 * old settle guard only compared the payout with the entries it had claimed
 * (the refund was never claimed), so the seller could be paid the refunded
 * money as well. These tests pin the production guards:
 *
 *  - every money movement on a seller balance takes the same seller-scoped
 *    advisory lock, so a refund and a payout request/settle cannot interleave;
 *  - settling (PAID) requires the payout to stay covered by the seller's
 *    whole un-withdrawn balance, so a refund that arrived after the request
 *    blocks the payment instead of paying it twice.
 */

type Row = { id: string; amountPaisa: bigint };

const ADMIN_AUTH = "Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
const adminGate = () => ({ admin: jest.fn(async () => ({ userId: "admin-1", sessionId: "sess-admin" })) }) as never;

/** Minimal Prisma client: one transaction, one fake tx client. */
function prismaWith(tx: unknown) {
  return {
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
  };
}

function auditTx(options: { heldPaisa: bigint; coveragePaisa: bigint; status?: string }) {
  const calls: string[] = [];
  const tx = {
    $executeRaw: jest.fn(async () => {
      calls.push("lock");
      return [{ locked: true }];
    }),
    sellerPayout: {
      findUnique: jest.fn(async () => ({
        id: "po-1",
        sellerId: "seller-1",
        status: options.status ?? "APPROVED",
        amountPaisa: options.heldPaisa,
        method: "BKASH",
        accountReference: "01700000000",
        note: null,
        seller: { storeName: "Test store" },
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: jest.fn(async () => ({
        id: "po-1",
        sellerId: "seller-1",
        status: "PAID",
        amountPaisa: options.heldPaisa,
      })),
    },
    sellerLedgerEntry: {
      // Two reads: the entries held by this payout, then the seller's whole
      // un-withdrawn balance (held + unassigned available entries).
      aggregate: jest.fn(async ({ where }: { where: { OR?: unknown } }) => ({
        _sum: { amountPaisa: where.OR ? options.coveragePaisa : options.heldPaisa },
      })),
    },
    adminAuditLog: { create: jest.fn(async () => ({ id: "audit-1" })) },
    customerSession: { findFirst: jest.fn(async () => ({ userId: "admin-1", user: { role: "ADMIN", isActive: true, isSuperAdmin: true, adminPermissions: [] } })) },
  };
  return { tx, calls };
}

describe("race: seller payout vs refund", () => {
  it("refuses to settle a payout that a later refund has already reduced", async () => {
    // Requested 975.00 taka; a 487.50 taka refund posted after the sweep and
    // was never claimed by the payout.
    const { tx } = auditTx({ heldPaisa: 97_500n, coveragePaisa: 48_750n });
    const service = new AdminFinanceService(prismaWith(tx) as never, adminGate());

    await expect(service.review(ADMIN_AUTH, "po-1", { action: "PAID", payoutReference: "TRX-123456" }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.sellerPayout.updateMany).not.toHaveBeenCalled();
    expect(tx.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("settles when the whole un-withdrawn balance still covers the payout", async () => {
    const { tx, calls } = auditTx({ heldPaisa: 97_500n, coveragePaisa: 97_500n });
    const service = new AdminFinanceService(prismaWith(tx) as never, adminGate());

    const result = await service.review(ADMIN_AUTH, "po-1", { action: "PAID", payoutReference: "TRX-123456" });

    expect(result.payout.status).toBe("PAID");
    expect(tx.sellerPayout.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "po-1", status: "APPROVED" },
    }));
    // The balance lock is taken before the money is read or moved.
    expect(calls[0]).toBe("lock");
  });

  it("locks the seller balance before the payout sweep, so a refund cannot slip between read and claim", async () => {
    const step: string[] = [];
    const tx = {
      $executeRaw: jest.fn(async () => {
        step.push("lock");
        return [{ locked: true }];
      }),
      sellerPayout: {
        count: jest.fn(async () => 0),
        create: jest.fn(async () => ({ id: "po-1", amountPaisa: 50_000n })),
      },
      customerSession: {
        findFirst: jest.fn(async () => ({
          userId: "seller-user-1",
          user: { role: "SELLER", isActive: true, sellerProfile: { id: "seller-1", status: "APPROVED", verified: true } },
        })),
      },
      sellerLedgerEntry: {
        findMany: jest.fn(async (): Promise<Row[]> => {
          step.push("sweep");
          return [{ id: "e1", amountPaisa: 50_000n }];
        }),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const auth = { seller: jest.fn(async () => ({ id: "seller-1", sessionId: "sess-seller" })) };
    const service = new SellerFinanceService(prismaWith(tx) as never, auth as never);

    const result = await service.requestPayout(undefined, { method: "BKASH", accountReference: "01700000000" });

    expect(result.payout.id).toBe("po-1");
    // Session lock first, then the seller-balance lock, then the sweep.
    expect(step).toEqual(["lock", "lock", "sweep"]);
  });

  it("locks the seller balance before a refund debits it", async () => {
    const step: string[] = [];
    const tx = {
      $executeRaw: jest.fn(async () => {
        step.push("lock");
        return [{ locked: true }];
      }),
      sellerOrder: {
        findUnique: jest.fn(async () => ({ sellerId: "seller-1", orderId: "order-1" })),
      },
      sellerLedgerEntry: {
        findMany: jest.fn(async () => {
          step.push("rows");
          return [
            { kind: "SALE", amountPaisa: 100_000n },
            { kind: "COMMISSION", amountPaisa: -2_500n },
          ];
        }),
        create: jest.fn(async () => ({ id: "refund-1" })),
      },
      paymentJournalEntry: { createMany: jest.fn(async () => ({ count: 2 })) },
    };
    const service = new SellerFinanceService({} as never, {} as never);

    const result = await service.recordRefund(tx as never, "so-1", 10_000n, "RET-1");

    expect(result).toEqual(expect.objectContaining({ posted: true }));
    expect(step).toEqual(["lock", "rows"]);
  });
});
