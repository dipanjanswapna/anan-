/* eslint-disable @typescript-eslint/no-explicit-any */
import { GatewayRefundService } from "./gateway-refund.service";

/**
 * The refund ledger rules that must never break:
 * - a refund never exceeds what the paid attempt can still return;
 * - a timeout is read back, never sent twice;
 * - COD / personal MFS orders are NOT_ELIGIBLE (manual path stays);
 * - each provider keeps its own identity (bKash trx vs SSLCommerz bank tran).
 */

type Row = Record<string, any>;

function fakePrisma(attempt: Row | null, refunds: Row[] = []) {
  const state = { attempt, refunds } as { attempt: Row | null; refunds: Row[] };
  let seq = refunds.length;
  const matches = (row: Row, where: Row = {}) =>
    Object.entries(where).every(([key, value]) => {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        if ("not" in value) return row[key] !== value.not;
        if (Array.isArray(value.in)) return value.in.includes(row[key]);
        if (Array.isArray(value.notIn)) return !value.notIn.includes(row[key]);
      }
      return row[key] === value;
    });
  const db: any = {
    paymentAttempt: {
      findFirst: async () => state.attempt,
      findUnique: async () => state.attempt,
    },
    gatewayRefund: {
      findUnique: async ({ where }: any) => state.refunds.find((r) => matches(r, where)) ?? null,
      findMany: async ({ where }: any) => state.refunds.filter((r) => matches(r, where)),
      create: async ({ data }: any) => {
        if (state.refunds.some((r) => r.clientReference === data.clientReference)) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        const row = { id: `gr-${++seq}`, status: "INITIATED", providerRefundId: null, failureReason: null, verifiedAt: null, ...data };
        state.refunds.push(row);
        return row;
      },
      updateMany: async ({ where, data }: any) => {
        const rows = state.refunds.filter((r) => matches(r, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
    },
  };
  return { db, state };
}

const bkashAttempt = (): Row => ({
  id: "att-bkash", orderId: "order-1", provider: "BKASH", status: "PAID",
  amountPaisa: 100000n, currency: "BDT", bankTranId: null,
  bkashPaymentId: "pay-123", bkashTrxId: "TRX999", preOrderAdvance: false,
});
const sslAttempt = (): Row => ({
  id: "att-ssl", orderId: "order-1", provider: "SSLCOMMERZ", status: "PAID",
  amountPaisa: 100000n, currency: "BDT", bankTranId: "BANK1",
  bkashPaymentId: null, bkashTrxId: null, preOrderAdvance: false,
});

function bkashFake(over: Partial<Record<string, any>> = {}) {
  return {
    refundTransaction: jest.fn(async () => ({ ok: true, refundTrxId: "RTRX1", message: "ok" })),
    refundStatus: jest.fn(async () => ({ transactionStatus: "COMPLETED", refundTrxId: "RTRX1", amountPaisa: 40000n, currency: "BDT" })),
    ...over,
  };
}
function sslFake(over: Partial<Record<string, any>> = {}) {
  return {
    refund: jest.fn(async () => ({ ok: true, reference: "REFUNDREF1", message: "ok" })),
    refundQuery: jest.fn(async () => ({ status: "SUCCESS", refundStatus: "SUCCESS", refundRefId: "REFUNDREF1", amountPaisa: 40000n, bankTranId: "BANK1" })),
    ...over,
  };
}

describe("GatewayRefundService", () => {
  it("refunds a bKash merchant order through bKash and verifies completion", async () => {
    const { db } = fakePrisma(bkashAttempt());
    const bkash = bkashFake();
    const svc = new GatewayRefundService(db, sslFake() as never, bkash as never);
    const out = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-1", amountPaisa: 40000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("COMPLETED");
    expect(bkash.refundTransaction).toHaveBeenCalledTimes(1);
    expect((bkash.refundTransaction.mock.calls as any)[0][0]).toMatchObject({ paymentId: "pay-123", trxId: "TRX999", amountPaisa: 40000n, sku: expect.stringContaining("ANANRET") });
  });

  it("refunds an SSLCommerz order through its bank transaction and verifies", async () => {
    const { db } = fakePrisma(sslAttempt());
    const ssl = sslFake();
    const svc = new GatewayRefundService(db, ssl as never, bkashFake() as never);
    const out = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-2", amountPaisa: 40000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("COMPLETED");
    expect((ssl.refund.mock.calls as any)[0][0]).toMatchObject({ bankTranId: "BANK1", amountPaisa: 40000n, reference: expect.stringContaining("ANANRET") });
  });

  it("never lets total refunds exceed the paid attempt", async () => {
    const { db, state } = fakePrisma(bkashAttempt(), [
      { id: "gr-old", attemptId: "att-bkash", status: "COMPLETED", amountPaisa: 80000n, clientReference: "ANANRETOLD" },
    ]);
    const bkash = bkashFake();
    const svc = new GatewayRefundService(db, sslFake() as never, bkash as never);
    const out = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-3", amountPaisa: 30000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("FAILED");
    expect(bkash.refundTransaction).not.toHaveBeenCalled();
    expect(state.refunds.some((r) => r.status === "FAILED")).toBe(true);
  });

  it("reuses the same row on retry instead of sending a second refund", async () => {
    const { db, state } = fakePrisma(bkashAttempt());
    const bkash = bkashFake();
    const svc = new GatewayRefundService(db, sslFake() as never, bkash as never);
    await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-4", amountPaisa: 40000n, requestedByUserId: "admin-1" });
    const rowsAfterFirst = state.refunds.length;
    const second = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-4", amountPaisa: 40000n, requestedByUserId: "admin-1" });
    expect(second.status).toBe("COMPLETED");
    expect(state.refunds).toHaveLength(rowsAfterFirst);
    expect(bkash.refundTransaction).toHaveBeenCalledTimes(1);
  });

  it("reads a bKash timeout back instead of sending twice", async () => {
    // The refund DID land; the timeout only hid the answer. Read-back proves it.
    const { BkashError } = await import("./bkash.client");
    const { db } = fakePrisma(bkashAttempt());
    const bkash = bkashFake({
      refundTransaction: jest.fn(async () => { throw new BkashError("bKash timed out.", true); }),
    });
    const svc = new GatewayRefundService(db, sslFake() as never, bkash as never);
    const out = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-5", amountPaisa: 40000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("COMPLETED");
    expect(bkash.refundStatus).toHaveBeenCalled();
  });

  it("marks a timeout REVIEW_REQUIRED when the read-back cannot prove it", async () => {
    const { BkashError } = await import("./bkash.client");
    const { db } = fakePrisma(bkashAttempt());
    const bkash = bkashFake({
      refundTransaction: jest.fn(async () => { throw new BkashError("bKash timed out.", true); }),
      refundStatus: jest.fn(async () => ({ transactionStatus: "Pending", refundTrxId: null, amountPaisa: null, currency: "BDT" })),
    });
    const svc = new GatewayRefundService(db, sslFake() as never, bkash as never);
    const out = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-6", amountPaisa: 40000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("REVIEW_REQUIRED");
  });

  it("says COD / manual orders are not eligible and sends nothing", async () => {
    const { db } = fakePrisma(null);
    const bkash = bkashFake();
    const ssl = sslFake();
    const svc = new GatewayRefundService(db, ssl as never, bkash as never);
    const out = await svc.refundOrder({ orderId: "order-cod", returnRequestId: "ret-7", amountPaisa: 1000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("NOT_ELIGIBLE");
    expect(bkash.refundTransaction).not.toHaveBeenCalled();
    expect(ssl.refund).not.toHaveBeenCalled();
  });

  it("allows a second partial refund of exactly the remaining amount", async () => {
    const { db, state } = fakePrisma(bkashAttempt(), [
      { id: "gr-a", attemptId: "att-bkash", status: "COMPLETED", amountPaisa: 40000n, clientReference: "ANANRETA" },
    ]);
    const bkash = bkashFake({
      refundStatus: jest.fn(async () => ({ transactionStatus: "COMPLETED", refundTrxId: "RTRX2", amountPaisa: 60000n, currency: "BDT" })),
    });
    const svc = new GatewayRefundService(db, sslFake() as never, bkash as never);
    const out = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-b", amountPaisa: 60000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("COMPLETED");
    expect(bkash.refundTransaction).toHaveBeenCalledTimes(1);
    const total = state.refunds
      .filter((r) => r.status === "COMPLETED")
      .reduce((sum: bigint, r: any) => sum + r.amountPaisa, 0n);
    expect(total).toBe(100000n);
  });

  it("refuses a third partial refund once the payment is fully returned", async () => {
    const { db, state } = fakePrisma(bkashAttempt(), [
      { id: "gr-a", attemptId: "att-bkash", status: "COMPLETED", amountPaisa: 40000n, clientReference: "ANANRETA" },
      { id: "gr-b", attemptId: "att-bkash", status: "ACCEPTED", amountPaisa: 60000n, clientReference: "ANANRETB" },
    ]);
    const bkash = bkashFake();
    const svc = new GatewayRefundService(db, sslFake() as never, bkash as never);
    const out = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-c", amountPaisa: 1000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("FAILED");
    expect(bkash.refundTransaction).not.toHaveBeenCalled();
    expect(state.refunds.some((r) => r.status === "FAILED")).toBe(true);
  });

  it("flags a partial refund whose confirmed amount is different", async () => {
    const { db } = fakePrisma(bkashAttempt());
    const bkash = bkashFake({
      refundStatus: jest.fn(async () => ({ transactionStatus: "COMPLETED", refundTrxId: "RTRX9", amountPaisa: 90000n, currency: "BDT" })),
    });
    const svc = new GatewayRefundService(db, sslFake() as never, bkash as never);
    const out = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-amt", amountPaisa: 40000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("REVIEW_REQUIRED");
  });

  it("refuses to change the amount on the same return", async () => {
    const { db } = fakePrisma(sslAttempt());
    const ssl = sslFake({ refundQuery: jest.fn(async () => ({ status: "PENDING", refundStatus: "PENDING", refundRefId: "R", amountPaisa: null, bankTranId: "BANK1" })) });
    const svc = new GatewayRefundService(db, ssl as never, bkashFake() as never);
    await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-same", amountPaisa: 20000n, requestedByUserId: "admin-1" });
    await expect(
      svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-same", amountPaisa: 30000n, requestedByUserId: "admin-1" }),
    ).rejects.toThrow(/different amount/i);
  });

  it("stops at REVIEW_REQUIRED when bKash proof is missing on the attempt", async () => {
    const attempt = { ...bkashAttempt(), bkashTrxId: null };
    const { db } = fakePrisma(attempt);
    const bkash = bkashFake();
    const svc = new GatewayRefundService(db, sslFake() as never, bkash as never);
    const out = await svc.refundOrder({ orderId: "order-1", returnRequestId: "ret-8", amountPaisa: 40000n, requestedByUserId: "admin-1" });
    expect(out.status).toBe("REVIEW_REQUIRED");
    expect(bkash.refundTransaction).not.toHaveBeenCalled();
  });
});
