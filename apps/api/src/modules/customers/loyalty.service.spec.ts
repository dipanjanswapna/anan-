import { BadRequestException } from "@nestjs/common";
import { LoyaltyService } from "./loyalty.service";

/**
 * Every movement goes through a Prisma transaction client. These tests drive a
 * hand-written fake so the ledger rules (exactly-once earn, conditional debit,
 * floored clawback/expiry) are asserted without a database.
 */
function fakeTx() {
  return {
    sellerOrder: { updateMany: jest.fn() },
    loyaltyAccount: {
      upsert: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    loyaltyLedger: { create: jest.fn(), findFirst: jest.fn() },
  };
}

describe("LoyaltyService", () => {
  let service: LoyaltyService;
  let tx: ReturnType<typeof fakeTx>;

  beforeEach(() => {
    service = new LoyaltyService();
    tx = fakeTx();
    tx.loyaltyLedger.create.mockResolvedValue({ id: "ledger-1" });
  });

  describe("creditDelivered", () => {
    it("credits points once and writes one ORDER_EARN row", async () => {
      tx.sellerOrder.updateMany.mockResolvedValue({ count: 1 });
      tx.loyaltyAccount.upsert.mockResolvedValue({ id: "acct-1", lifetimeSpendPaisa: 250_000n });

      const result = await service.creditDelivered(tx as never, "so-1", "user-1", 250_000n);

      expect(result).toEqual({ credited: true, points: 25 });
      expect(tx.loyaltyLedger.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ sellerOrderId: "so-1", type: "ORDER_EARN", points: 25, amountPaisa: 250_000n }),
      });
    });

    it("is idempotent: a second delivery for the same seller order credits nothing", async () => {
      tx.sellerOrder.updateMany.mockResolvedValue({ count: 0 });

      const result = await service.creditDelivered(tx as never, "so-1", "user-1", 250_000n);

      expect(result).toEqual({ credited: false, points: 0 });
      expect(tx.loyaltyAccount.upsert).not.toHaveBeenCalled();
      expect(tx.loyaltyLedger.create).not.toHaveBeenCalled();
    });

    it("marks the order as credited but writes no zero-point ledger row", async () => {
      tx.sellerOrder.updateMany.mockResolvedValue({ count: 1 });
      tx.loyaltyAccount.upsert.mockResolvedValue({ id: "acct-1", lifetimeSpendPaisa: 5_000n });

      const result = await service.creditDelivered(tx as never, "so-1", "user-1", 5_000n);

      expect(result).toEqual({ credited: true, points: 0 });
      expect(tx.loyaltyLedger.create).not.toHaveBeenCalled();
    });
  });

  describe("spendForOrder", () => {
    it("rejects a non-positive or non-integer spend", async () => {
      await expect(service.spendForOrder(tx as never, "user-1", "order-1", 0)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.spendForOrder(tx as never, "user-1", "order-1", 1.5)).rejects.toBeInstanceOf(BadRequestException);
    });

    it("rejects a spend when the member has no account or too few points", async () => {
      tx.loyaltyAccount.findUnique.mockResolvedValue(null);
      await expect(service.spendForOrder(tx as never, "user-1", "order-1", 10)).rejects.toThrow("no loyalty points");

      tx.loyaltyAccount.findUnique.mockResolvedValue({ id: "acct-1", pointsBalance: 5 });
      await expect(service.spendForOrder(tx as never, "user-1", "order-1", 10)).rejects.toThrow("enough points");
    });

    it("rejects when the conditional debit loses a race", async () => {
      tx.loyaltyAccount.findUnique.mockResolvedValue({ id: "acct-1", pointsBalance: 500 });
      tx.loyaltyAccount.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.spendForOrder(tx as never, "user-1", "order-1", 200)).rejects.toThrow("enough points");
      expect(tx.loyaltyLedger.create).not.toHaveBeenCalled();
    });

    it("debits the balance and writes a negative ORDER_REDEEM row", async () => {
      tx.loyaltyAccount.findUnique.mockResolvedValue({ id: "acct-1", pointsBalance: 500 });
      tx.loyaltyAccount.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.spendForOrder(tx as never, "user-1", "order-1", 200);

      expect(result).toEqual({ valuePaisa: 20_000n });
      expect(tx.loyaltyAccount.updateMany).toHaveBeenCalledWith({
        where: { id: "acct-1", pointsBalance: { gte: 200 } },
        data: { pointsBalance: { decrement: 200 } },
      });
      expect(tx.loyaltyLedger.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: "ORDER_REDEEM", points: -200, amountPaisa: 20_000n }),
      });
    });
  });

  describe("refundSpend", () => {
    it("does nothing for a zero spend", async () => {
      await expect(service.refundSpend(tx as never, "user-1", "order-1", 0)).resolves.toEqual({ refunded: false, points: 0 });
      expect(tx.loyaltyLedger.create).not.toHaveBeenCalled();
    });

    it("does nothing when the account is missing", async () => {
      tx.loyaltyAccount.findUnique.mockResolvedValue(null);
      await expect(service.refundSpend(tx as never, "user-1", "order-1", 50)).resolves.toEqual({ refunded: false, points: 0 });
    });

    it("returns the spent points and writes ORDER_REDEEM_REFUND", async () => {
      tx.loyaltyAccount.findUnique.mockResolvedValue({ id: "acct-1" });
      tx.loyaltyAccount.update.mockResolvedValue({ pointsBalance: 750 });

      const result = await service.refundSpend(tx as never, "user-1", "order-1", 250);

      expect(result).toEqual({ refunded: true, points: 250, balance: 750 });
      expect(tx.loyaltyLedger.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: "ORDER_REDEEM_REFUND", points: 250, amountPaisa: 25_000n }),
      });
    });
  });

  describe("clawBackForRefund", () => {
    it("does nothing for a zero refund or a missing earn row", async () => {
      await expect(service.clawBackForRefund(tx as never, "so-1", 0n, "ret-1"))
        .resolves.toEqual({ clawedPoints: 0, spendClawedPaisa: 0n });

      tx.loyaltyLedger.findFirst.mockResolvedValueOnce(null);
      await expect(service.clawBackForRefund(tx as never, "so-1", 5_000n, "ret-1"))
        .resolves.toEqual({ clawedPoints: 0, spendClawedPaisa: 0n });
    });

    it("is idempotent for a replayed return request", async () => {
      tx.loyaltyLedger.findFirst
        .mockResolvedValueOnce({ points: 100, accountId: "acct-1", userId: "user-1", amountPaisa: 100_000n })
        .mockResolvedValueOnce({ id: "expiry-row" });

      await expect(service.clawBackForRefund(tx as never, "so-1", 50_000n, "ret-1"))
        .resolves.toEqual({ clawedPoints: 0, spendClawedPaisa: 0n });
      expect(tx.loyaltyLedger.create).not.toHaveBeenCalled();
    });

    it("claws back a proportional share and never goes below the balance", async () => {
      tx.loyaltyLedger.findFirst
        .mockResolvedValueOnce({ points: 100, accountId: "acct-1", userId: "user-1", amountPaisa: 100_000n })
        .mockResolvedValueOnce(null);
      tx.loyaltyAccount.findUnique
        .mockResolvedValueOnce({ id: "acct-1", pointsBalance: 40, lifetimeSpendPaisa: 100_000n })
        .mockResolvedValueOnce({ lifetimeSpendPaisa: 50_000n });

      const result = await service.clawBackForRefund(tx as never, "so-1", 50_000n, "ret-1");

      expect(result).toEqual({ clawedPoints: 40, spendClawedPaisa: 50_000n });
      expect(tx.loyaltyAccount.update).toHaveBeenCalledWith({
        where: { id: "acct-1" },
        data: { pointsBalance: { decrement: 40 }, lifetimeSpendPaisa: { decrement: 50_000n } },
      });
      expect(tx.loyaltyLedger.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: "REFUND_CLAWBACK", points: -40 }),
      });
    });

    it("floors the lifetime-spend clawback at zero when the refund exceeds it", async () => {
      tx.loyaltyLedger.findFirst
        .mockResolvedValueOnce({ points: 10, accountId: "acct-1", userId: "user-1", amountPaisa: 10_000n })
        .mockResolvedValueOnce(null);
      tx.loyaltyAccount.findUnique
        .mockResolvedValueOnce({ id: "acct-1", pointsBalance: 10, lifetimeSpendPaisa: 3_000n })
        .mockResolvedValueOnce({ lifetimeSpendPaisa: 0n });

      const result = await service.clawBackForRefund(tx as never, "so-1", 10_000n, "ret-1");

      expect(result.spendClawedPaisa).toBe(3_000n);
      expect(tx.loyaltyAccount.update).toHaveBeenCalledWith({
        where: { id: "acct-1" },
        data: expect.objectContaining({ lifetimeSpendPaisa: { decrement: 3_000n } }),
      });
    });
  });

  describe("expireEarnedPoints", () => {
    const earn = { accountId: "acct-1", userId: "user-1", sellerOrderId: "so-1", points: 30 };

    it("does not expire a row that already has a POINT_EXPIRY row", async () => {
      tx.loyaltyLedger.findFirst.mockResolvedValue({ id: "expiry-1" });

      await expect(service.expireEarnedPoints(tx as never, earn, 24)).resolves.toEqual({ expired: false, points: 0 });
      expect(tx.loyaltyAccount.update).not.toHaveBeenCalled();
      expect(tx.loyaltyLedger.create).not.toHaveBeenCalled();
    });

    it("does nothing when the account was deleted", async () => {
      tx.loyaltyLedger.findFirst.mockResolvedValue(null);
      tx.loyaltyAccount.findUnique.mockResolvedValue(null);

      await expect(service.expireEarnedPoints(tx as never, earn, 24)).resolves.toEqual({ expired: false, points: 0 });
    });

    it("expires no more points than the current balance", async () => {
      tx.loyaltyLedger.findFirst.mockResolvedValue(null);
      tx.loyaltyAccount.findUnique.mockResolvedValue({ id: "acct-1", pointsBalance: 20 });

      const result = await service.expireEarnedPoints(tx as never, earn, 24);

      expect(result).toEqual({ expired: true, points: 20 });
      expect(tx.loyaltyAccount.update).toHaveBeenCalledWith({
        where: { id: "acct-1" },
        data: { pointsBalance: { decrement: 20 } },
      });
      expect(tx.loyaltyLedger.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: "POINT_EXPIRY", points: -20, sellerOrderId: "so-1" }),
      });
    });

    it("records an already-consumed row with zero points and no balance change", async () => {
      tx.loyaltyLedger.findFirst.mockResolvedValue(null);
      tx.loyaltyAccount.findUnique.mockResolvedValue({ id: "acct-1", pointsBalance: 0 });

      const result = await service.expireEarnedPoints(tx as never, earn, 24);

      expect(result).toEqual({ expired: true, points: 0 });
      expect(tx.loyaltyAccount.update).not.toHaveBeenCalled();
      expect(tx.loyaltyLedger.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: "POINT_EXPIRY", points: 0 }),
      });
    });
  });
});
