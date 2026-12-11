import { SellerFinanceService } from "./seller-finance.service";

const p2002 = () => Object.assign(new Error("Unique constraint failed"), { code: "P2002" });

function fakeTx() {
  return {
    sellerOrder: { findUnique: jest.fn() },
    sellerLedgerEntry: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      createMany: jest.fn(),
    },
  };
}

describe("SellerFinanceService commission ledger", () => {
  let service: SellerFinanceService;
  let tx: ReturnType<typeof fakeTx>;

  beforeEach(() => {
    tx = fakeTx();
    service = new SellerFinanceService({} as never, {} as never);
    tx.sellerLedgerEntry.create.mockResolvedValue({ id: "ledger-1" });
    tx.sellerLedgerEntry.createMany.mockResolvedValue({ count: 2 });
  });

  describe("recordDelivered", () => {
    it("posts the sale and the rounded snapshot commission under the delivery reference", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", subtotalPaisa: 179_800n, platformFundedDiscountPaisa: 0n, commissionRateBps: 250, status: "DELIVERED" });
      tx.sellerLedgerEntry.findFirst.mockResolvedValue(null);

      const result = await service.recordDelivered(tx as never, "so-1");

      expect(result).toEqual({ posted: true, commissionPaisa: "4495" });
      const rows = tx.sellerLedgerEntry.createMany.mock.calls[0][0].data;
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual(expect.objectContaining({ kind: "SALE", reference: "delivery", amountPaisa: 179_800n }));
      expect(rows[1]).toEqual(expect.objectContaining({ kind: "COMMISSION", reference: "delivery", amountPaisa: -4_495n }));
    });

    it("adds a platform-funded discount back to the commission base", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({
        sellerId: "seller-1", subtotalPaisa: 90_000n, platformFundedDiscountPaisa: 10_000n, commissionRateBps: 1_000, status: "DELIVERED",
      });
      tx.sellerLedgerEntry.findFirst.mockResolvedValue(null);

      const result = await service.recordDelivered(tx as never, "so-1");

      // Seller earns the full ৳1,000; commission is 10% of 100,000 paisa.
      expect(result).toEqual({ posted: true, commissionPaisa: "10000" });
      const rows = tx.sellerLedgerEntry.createMany.mock.calls[0][0].data;
      expect(rows[0].amountPaisa).toBe(100_000n);
      expect(rows[1].amountPaisa).toBe(-10_000n);
      expect(rows[0].description).toContain("10000 paisa platform-funded discount");
    });

    it("charges no commission at a 0% store and still posts both rows", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", subtotalPaisa: 50_000n, commissionRateBps: 0, status: "DELIVERED" });
      tx.sellerLedgerEntry.findFirst.mockResolvedValue(null);

      const result = await service.recordDelivered(tx as never, "so-1");

      expect(result).toEqual({ posted: true, commissionPaisa: "0" });
      expect(tx.sellerLedgerEntry.createMany.mock.calls[0][0].data[1].amountPaisa).toBe(0n);
    });

    it("does not post twice for the same seller order", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", subtotalPaisa: 10_000n, commissionRateBps: 500, status: "DELIVERED" });
      tx.sellerLedgerEntry.findFirst.mockResolvedValue({ id: "existing" });

      await expect(service.recordDelivered(tx as never, "so-1")).resolves.toEqual({ posted: false, reason: "already-posted" });
      expect(tx.sellerLedgerEntry.createMany).not.toHaveBeenCalled();
    });
  });

  describe("recordRefund", () => {
    it("reverses the commission snapshot, not the live store rate", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1" });
      tx.sellerLedgerEntry.findMany.mockResolvedValue([
        { kind: "SALE", amountPaisa: 100_000n },
        { kind: "COMMISSION", amountPaisa: -2_500n },
      ]);

      const result = await service.recordRefund(tx as never, "so-1", 50_000n, "RET-1");

      expect(result).toEqual({ posted: true, netDebitPaisa: "48750", commissionReversedPaisa: "1250" });
      expect(tx.sellerLedgerEntry.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ kind: "REFUND", reference: "RET-1", amountPaisa: -48_750n }),
      });
    });

    it("posts each partial refund under its own reference", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1" });
      tx.sellerLedgerEntry.findMany.mockResolvedValue([
        { kind: "SALE", amountPaisa: 100_000n },
        { kind: "COMMISSION", amountPaisa: -2_500n },
      ]);

      await service.recordRefund(tx as never, "so-1", 20_000n, "RET-1");
      await service.recordRefund(tx as never, "so-1", 30_000n, "RET-2");

      expect(tx.sellerLedgerEntry.create).toHaveBeenCalledTimes(2);
      expect(tx.sellerLedgerEntry.create.mock.calls[0][0].data.reference).toBe("RET-1");
      expect(tx.sellerLedgerEntry.create.mock.calls[1][0].data.reference).toBe("RET-2");
    });

    it("is a no-op when the same reference is replayed", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1" });
      tx.sellerLedgerEntry.findMany.mockResolvedValue([
        { kind: "SALE", amountPaisa: 100_000n },
        { kind: "COMMISSION", amountPaisa: -2_500n },
      ]);
      tx.sellerLedgerEntry.create.mockRejectedValue(p2002());

      await expect(service.recordRefund(tx as never, "so-1", 10_000n, "RET-1"))
        .resolves.toEqual({ posted: false, reason: "already-posted" });
    });

    it("caps the refundable amount at the delivered sale value", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1" });
      tx.sellerLedgerEntry.findMany.mockResolvedValue([
        { kind: "SALE", amountPaisa: 10_000n },
        { kind: "COMMISSION", amountPaisa: -1_000n },
      ]);

      const result = await service.recordRefund(tx as never, "so-1", 50_000n, "RET-1");

      expect(result).toEqual({ posted: true, netDebitPaisa: "9000", commissionReversedPaisa: "1000" });
    });

    it("does nothing when the order was never delivered", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1" });
      tx.sellerLedgerEntry.findMany.mockResolvedValue([]);

      await expect(service.recordRefund(tx as never, "so-1", 10_000n, "RET-1"))
        .resolves.toEqual({ posted: false, reason: "no-delivery-ledger" });
      expect(tx.sellerLedgerEntry.create).not.toHaveBeenCalled();
    });
  });

  describe("recordSubsidyReversalDebit", () => {
    it("posts one reversal per reference and treats a replay as a no-op", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1" });
      tx.sellerLedgerEntry.create.mockRejectedValueOnce(p2002());

      await expect(service.recordSubsidyReversalDebit(tx as never, "so-1", 500n, "RET-1"))
        .resolves.toEqual({ posted: false, reason: "already-posted" });
      expect(tx.sellerLedgerEntry.create.mock.calls[0][0].data).toEqual(expect.objectContaining({
        kind: "ADJUSTMENT",
        reference: "RET-1",
        amountPaisa: -500n,
      }));
    });
  });
});
