import { AdminFinanceService, SellerFinanceService } from "./seller-finance.service";

const p2002 = () => Object.assign(new Error("Unique constraint failed"), { code: "P2002" });

function fakeTx() {
  return {
    // The seller balance lock: money writers take it before they read or
    // change the balance, so a refund and a payout cannot interleave.
    $queryRaw: jest.fn(async () => [{ locked: true }]) as jest.Mock,
    $executeRaw: jest.fn(async () => 0) as jest.Mock,
    sellerOrder: { findUnique: jest.fn() },
    sellerLedgerEntry: {
      findFirst: jest.fn(),
      findMany: jest.fn(async () => []) as jest.Mock,
      create: jest.fn(),
      createMany: jest.fn(),
    },
    paymentJournalEntry: { createMany: jest.fn(async () => ({ count: 2 })), findUnique: jest.fn() },
    courierShipment: { findUnique: jest.fn() },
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
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1", subtotalPaisa: 179_800n, platformFundedDiscountPaisa: 0n, commissionRateBps: 250, status: "DELIVERED", deliveryFeePaisa: 0n, shipment: null, deliverySubsidies: [] });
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
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1", subtotalPaisa: 50_000n, commissionRateBps: 0, status: "DELIVERED", deliveryFeePaisa: 0n, shipment: null, deliverySubsidies: [] });
      tx.sellerLedgerEntry.findFirst.mockResolvedValue(null);

      const result = await service.recordDelivered(tx as never, "so-1");

      expect(result).toEqual({ posted: true, commissionPaisa: "0" });
      expect(tx.sellerLedgerEntry.createMany.mock.calls[0][0].data[1].amountPaisa).toBe(0n);
    });

    it("does not post twice for the same seller order", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1", subtotalPaisa: 10_000n, commissionRateBps: 500, status: "DELIVERED", deliveryFeePaisa: 0n, shipment: null, deliverySubsidies: [] });
      tx.sellerLedgerEntry.findFirst.mockResolvedValue({ id: "existing" });

      await expect(service.recordDelivered(tx as never, "so-1")).resolves.toEqual({ posted: false, reason: "already-posted" });
      expect(tx.sellerLedgerEntry.createMany).not.toHaveBeenCalled();
    });
  });

  describe("recordRefund", () => {
    it("reverses the commission snapshot, not the live store rate", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1" });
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
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1" });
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
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1" });
      tx.sellerLedgerEntry.findMany.mockResolvedValue([
        { kind: "SALE", amountPaisa: 100_000n },
        { kind: "COMMISSION", amountPaisa: -2_500n },
      ]);
      tx.sellerLedgerEntry.create.mockRejectedValue(p2002());

      await expect(service.recordRefund(tx as never, "so-1", 10_000n, "RET-1"))
        .resolves.toEqual({ posted: false, reason: "already-posted" });
    });

    it("caps the refundable amount at the delivered sale value", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1" });
      tx.sellerLedgerEntry.findMany.mockResolvedValue([
        { kind: "SALE", amountPaisa: 10_000n },
        { kind: "COMMISSION", amountPaisa: -1_000n },
      ]);

      const result = await service.recordRefund(tx as never, "so-1", 50_000n, "RET-1");

      expect(result).toEqual({ posted: true, netDebitPaisa: "9000", commissionReversedPaisa: "1000" });
    });

    it("caps cumulative partial refunds at the delivered sale value", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1" });
      // First call: only the sale + commission rows are visible.
      // Second call: the first REFUND (net 48,750 for an 50,000 refund at 2.5%) is visible too.
      tx.sellerLedgerEntry.findMany
        .mockResolvedValueOnce([
          { kind: "SALE", amountPaisa: 100_000n },
          { kind: "COMMISSION", amountPaisa: -2_500n },
        ])
        .mockResolvedValueOnce([
          { kind: "SALE", amountPaisa: 100_000n },
          { kind: "COMMISSION", amountPaisa: -2_500n },
          { kind: "REFUND", amountPaisa: -48_750n },
        ]);

      const first = await service.recordRefund(tx as never, "so-1", 50_000n, "RET-1");
      expect(first).toEqual({ posted: true, netDebitPaisa: "48750", commissionReversedPaisa: "1250" });

      // Second refund asks for 80,000 but only 50,000 gross remains, so the
      // net debit must be capped at the remaining seller share.
      const second = await service.recordRefund(tx as never, "so-1", 80_000n, "RET-2");
      expect(second).toEqual({ posted: true, netDebitPaisa: "48750", commissionReversedPaisa: "1250" });
    });

    it("does nothing when the order was never delivered", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1" });
      tx.sellerLedgerEntry.findMany.mockResolvedValue([]);

      await expect(service.recordRefund(tx as never, "so-1", 10_000n, "RET-1"))
        .resolves.toEqual({ posted: false, reason: "no-delivery-ledger" });
      expect(tx.sellerLedgerEntry.create).not.toHaveBeenCalled();
    });
  });

  describe("splits", () => {
    it("reads the ledger snapshot instead of the live order fields", async () => {
      const prisma = {
        sellerOrder: { findMany: jest.fn() },
        sellerLedgerEntry: { findMany: jest.fn() },
        paymentJournalEntry: { findMany: jest.fn(async () => []) },
        $transaction: jest.fn(),
      };
      prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
      prisma.sellerOrder.findMany
        // backfill finds nothing to post
        .mockResolvedValueOnce([])
        // the split rows: the order was edited after delivery
        .mockResolvedValueOnce([{
          id: "so-1",
          orderId: "order-1",
          subtotalPaisa: 74_900n,
          platformFundedDiscountPaisa: 0n,
          deliveryFeePaisa: 0n,
          commissionRateBps: 800,
          updatedAt: new Date("2026-12-10T10:00:00Z"),
          order: { totalPaisa: 74_900n, loyaltyPointsSpent: 0, paymentMethod: "CASH_ON_DELIVERY", createdAt: new Date() },
          shipment: { deliveredAt: new Date("2026-12-10T09:00:00Z"), customerDeliveryChargePaisa: 0n },
        }]);
      prisma.sellerLedgerEntry.findMany.mockResolvedValue([
        { sellerOrderId: "so-1", kind: "SALE", amountPaisa: 74_930n },
        { sellerOrderId: "so-1", kind: "COMMISSION", amountPaisa: -5_992n },
        { sellerOrderId: "so-1", kind: "REFUND", amountPaisa: -1_000n },
      ]);
      prisma.sellerOrder.findMany.mockResolvedValue([]);
      const auth = { seller: jest.fn(async () => ({ id: "seller-1" })) };
      const service = new SellerFinanceService(prisma as never, auth as never);

      const result = await service.splits(undefined);

      expect(result.rows[0]).toEqual(expect.objectContaining({
        sellerBasePaisa: "74930",
        commissionPaisa: "5992",
        sellerPayoutPaisa: "68938",
        refundsPaisa: "1000",
        sellerNetPaisa: "67938",
        commissionReversedPaisa: "0",
        ledgerPosted: true,
      }));
    });

    it("falls back to the order value when no ledger row exists yet", async () => {
      const prisma = {
        sellerOrder: { findMany: jest.fn() },
        sellerLedgerEntry: { findMany: jest.fn(async () => []) },
        paymentJournalEntry: { findMany: jest.fn(async () => []) },
        $transaction: jest.fn(),
      };
      prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
      prisma.sellerOrder.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{
          id: "so-2",
          orderId: "order-2",
          subtotalPaisa: 10_000n,
          platformFundedDiscountPaisa: 0n,
          deliveryFeePaisa: 0n,
          commissionRateBps: 1_000,
          updatedAt: new Date(),
          order: { totalPaisa: 10_000n, loyaltyPointsSpent: 0, paymentMethod: "CASH_ON_DELIVERY", createdAt: new Date() },
          shipment: null,
        }]);
      prisma.sellerOrder.findMany.mockResolvedValue([]);
      const auth = { seller: jest.fn(async () => ({ id: "seller-1" })) };
      const service = new SellerFinanceService(prisma as never, auth as never);

      const result = await service.splits(undefined);

      expect(result.rows[0]).toEqual(expect.objectContaining({ sellerBasePaisa: "10000", commissionPaisa: "1000", ledgerPosted: false }));
    });
  });

  describe("setCourierCost", () => {
    it("writes an audit row with the old and new value", async () => {
      const prisma = {
        courierShipment: {
          findUnique: jest.fn(async () => ({ id: "ship-1", actualCourierChargePaisa: 10_000n, provider: "STEADFAST", sellerOrder: { orderId: "order-1" } })),
          update: jest.fn(async () => ({ sellerOrderId: "so-1", actualCourierChargePaisa: 12_000n })),
        },
        adminAuditLog: { create: jest.fn(async () => ({ id: "audit-1" })) },
        paymentJournalEntry: { findFirst: jest.fn(async () => ({ id: "j-1" })), findUnique: jest.fn(async () => ({ id: "j-1" })), createMany: jest.fn(async () => ({ count: 0 })) },
        $transaction: jest.fn(),
      };
      prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
      const auth = { admin: jest.fn(async () => ({ userId: "admin-1" })) };
      const service = new AdminFinanceService(prisma as never, auth as never);

      const result = await service.setCourierCost(undefined, "so-1", { courierCostPaisa: 12_000 });

      expect(result).toEqual(expect.objectContaining({ courierCostPaisa: "12000", previousPaisa: "10000" }));
      expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: "COURIER_COST_CHANGED",
          targetType: "COURIER_COST",
          targetId: "so-1",
          actorUserId: "admin-1",
          metadata: expect.objectContaining({ oldPaisa: "10000", newPaisa: "12000" }),
        }),
      });
    });

    it("refuses a negative charge", async () => {
      const auth = { admin: jest.fn(async () => ({ userId: "admin-1" })) };
      const service = new AdminFinanceService({} as never, auth as never);

      await expect(service.setCourierCost(undefined, "so-1", { courierCostPaisa: -1 })).rejects.toThrow("Courier cost must be");
    });
  });

  describe("recordSubsidyReversalDebit", () => {
    it("posts one reversal per reference and treats a replay as a no-op", async () => {
      tx.sellerOrder.findUnique.mockResolvedValue({ sellerId: "seller-1", orderId: "order-1" });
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
