import { customerPaidForSellerOrder, deliveryEntries, readProofs, refundEntries, solveRefund } from "./payment-journal";

const total = (entries: Array<{ entryKey: string; amountPaisa: bigint }>) => entries.reduce((sum, entry) => sum + entry.amountPaisa, 0n);

describe("payment journal", () => {
  describe("deliveryEntries", () => {
    it("splits one payment into seller, courier and ANAN earnings", () => {
      const entries = deliveryEntries("so-1", {
        orderId: "order-1",
        subtotalPaisa: 7_400_000n,
        customerDeliveryPaisa: 6_000n,
        platformSubsidyPaisa: 0n,
        sellerPayoutPaisa: 6_890_800n,
        courierCostPaisa: 14_000n,
      });

      const byKind = Object.fromEntries(entries.map((entry) => [entry.kind, entry.amountPaisa]));
      expect(byKind.CUSTOMER_PAYMENT).toBe(7_406_000n);
      expect(byKind.SELLER_PAYOUT).toBe(6_890_800n);
      expect(byKind.COURIER_COST).toBe(14_000n);
      expect(byKind.PLATFORM_EARNING).toBe(501_200n);
      // Total in equals total out: nothing is created or lost.
      const intoPlatform = byKind.CUSTOMER_PAYMENT;
      const outOfPlatform = byKind.SELLER_PAYOUT + byKind.COURIER_COST + byKind.PLATFORM_EARNING;
      expect(intoPlatform).toBe(outOfPlatform);
    });

    it("leaves courier cost unknown when a booking has no charge, and still balances", () => {
      const entries = deliveryEntries("so-2", {
        orderId: "order-1",
        subtotalPaisa: 10_000n,
        customerDeliveryPaisa: 0n,
        platformSubsidyPaisa: 0n,
        sellerPayoutPaisa: 9_000n,
        courierCostPaisa: null,
      });

      expect(entries.some((entry) => entry.kind === "COURIER_COST")).toBe(false);
      const intoPlatform = entries.find((entry) => entry.kind === "CUSTOMER_PAYMENT")!.amountPaisa;
      const outOfPlatform = entries
        .filter((entry) => entry.fromAccount === "PLATFORM")
        .reduce((sum, entry) => sum + entry.amountPaisa, 0n);
      expect(intoPlatform).toBe(outOfPlatform);
    });

    it("subtracts a platform delivery subsidy from what the customer paid", () => {
      const entries = deliveryEntries("so-3", {
        orderId: "order-1",
        subtotalPaisa: 100_000n,
        customerDeliveryPaisa: 0n,
        platformSubsidyPaisa: 6_000n,
        sellerPayoutPaisa: 90_000n,
        courierCostPaisa: 8_000n,
      });

      const customer = entries.find((entry) => entry.kind === "CUSTOMER_PAYMENT")!;
      expect(customer.amountPaisa).toBe(100_000n);
    });

    it("keeps platform-funded discount in the customer payment", () => {
      const entries = deliveryEntries("so-3b", {
        orderId: "order-1",
        subtotalPaisa: 90_000n,
        platformFundedDiscountPaisa: 10_000n,
        customerDeliveryPaisa: 7_000n,
        platformSubsidyPaisa: 3_000n,
        sellerPayoutPaisa: 90_000n,
        courierCostPaisa: 6_000n,
      });
      const customer = entries.find((entry) => entry.kind === "CUSTOMER_PAYMENT")!;
      expect(customer.amountPaisa).toBe(107_000n);
      expect(customerPaidForSellerOrder({ subtotalPaisa: 90_000n, platformFundedDiscountPaisa: 10_000n, customerDeliveryPaisa: 7_000n })).toBe(107_000n);
    });

    it("uses one unique key per movement", () => {
      const entries = deliveryEntries("so-4", {
        orderId: "order-1",
        subtotalPaisa: 100n,
        customerDeliveryPaisa: 0n,
        platformSubsidyPaisa: 0n,
        sellerPayoutPaisa: 90n,
        courierCostPaisa: 5n,
      });
      expect(new Set(entries.map((entry) => entry.entryKey)).size).toBe(entries.length);
    });
  });

  describe("refundEntries", () => {
    it("pays the customer back with the seller and earnings share", () => {
      const entries = refundEntries({
        sellerOrderId: "so-1",
        orderId: "order-1",
        reference: "RET-1",
        refundPaisa: 50_000n,
        sellerDebitPaisa: 48_750n,
        commissionReversedPaisa: 1_250n,
      });

      expect(total(entries.filter((entry) => entry.toAccount === "CUSTOMER"))).toBe(50_000n);
      expect(total(entries.filter((entry) => entry.fromAccount === "SELLER"))).toBe(48_750n);
      expect(total(entries.filter((entry) => entry.fromAccount === "EARNINGS"))).toBe(1_250n);
      // Platform pays out exactly what it takes back from seller and earnings.
      expect(48_750n + 1_250n).toBe(50_000n);
    });

    it("adds no earnings row when the refund carries no commission", () => {
      const entries = refundEntries({
        sellerOrderId: "so-1",
        orderId: "order-1",
        reference: "RET-2",
        refundPaisa: 10_000n,
        sellerDebitPaisa: 10_000n,
        commissionReversedPaisa: 0n,
      });
      expect(entries).toHaveLength(2);
    });
  });

  describe("solveRefund", () => {
    it("recovers a full refund from the seller debit alone", () => {
      expect(solveRefund(6_890_800n, 7_490_000n, 599_200n)).toEqual({ refundPaisa: 7_490_000n, commissionReversedPaisa: 599_200n });
    });

    it("recovers a half refund with the same rounding as the ledger", () => {
      const { refundPaisa, commissionReversedPaisa } = solveRefund(48_750n, 100_000n, 2_500n);
      expect(refundPaisa).toBe(50_000n);
      expect(refundPaisa - commissionReversedPaisa).toBe(48_750n);
    });

    it("copes with a zero sale value", () => {
      expect(solveRefund(500n, 0n, 0n)).toEqual({ refundPaisa: 500n, commissionReversedPaisa: 0n });
    });
  });

  describe("readProofs", () => {
    const prisma = (rows: unknown[], order: unknown) => ({
      paymentJournalEntry: { findMany: jest.fn(async () => rows) },
      sellerOrder: { findMany: jest.fn(async () => [order]) },
    }) as never;

    const order = {
      id: "so-1",
      orderId: "order-1",
      platformFundedDiscountPaisa: 0n,
      subtotalPaisa: 100_000n,
      deliveryFeePaisa: 0n,
      shipment: { customerDeliveryChargePaisa: 0n, actualCourierChargePaisa: 10_000n },
      deliverySubsidies: [],
      ledgerEntries: [
        { kind: "SALE", amountPaisa: 100_000n },
        { kind: "COMMISSION", amountPaisa: -10_000n },
      ],
    };
    const frozen = [
      { sellerOrderId: "so-1", fromAccount: "CUSTOMER", toAccount: "PLATFORM", amountPaisa: 100_000n },
      { sellerOrderId: "so-1", fromAccount: "PLATFORM", toAccount: "SELLER", amountPaisa: 90_000n },
      { sellerOrderId: "so-1", fromAccount: "PLATFORM", toAccount: "COURIER", amountPaisa: 10_000n },
    ];

    it("marks a matching proof as checked", async () => {
      const proofs = await readProofs(prisma(frozen, order), ["so-1"]);
      expect(proofs.get("so-1")).toEqual(expect.objectContaining({
        posted: true,
        balanced: true,
        drifted: false,
        customerPaidPaisa: "100000",
        sellerPayoutPaisa: "90000",
        courierCostPaisa: "10000",
        ananEarnedPaisa: "0",
      }));
    });

    it("catches a ledger change made after the proof was frozen", async () => {
      const changed = {
        ...order,
        ledgerEntries: [
          { kind: "SALE", amountPaisa: 100_000n },
          { kind: "COMMISSION", amountPaisa: -8_000n },
        ],
      };
      const proofs = await readProofs(prisma(frozen, changed), ["so-1"]);
      expect(proofs.get("so-1")?.drifted).toBe(true);
      expect(proofs.get("so-1")?.expected.sellerPayoutPaisa).toBe("92000");
      // The frozen seller share stays what the seller was told.
      expect(proofs.get("so-1")?.sellerPayoutPaisa).toBe("90000");
    });

    it("catches a courier cost typed after delivery that has no journal row", async () => {
      const proofs = await readProofs(prisma(frozen.slice(0, 2), order), ["so-1"]);
      expect(proofs.get("so-1")?.drifted).toBe(true);
      expect(proofs.get("so-1")?.courierCostPaisa).toBe("0");
      expect(proofs.get("so-1")?.expected.courierCostPaisa).toBe("10000");
    });

    it("reports no proof for an order that predates the journal", async () => {
      const proofs = await readProofs(prisma([], order), ["so-1"]);
      expect(proofs.get("so-1")).toEqual(expect.objectContaining({ posted: false, balanced: false, drifted: false }));
    });

    it("tracks reversed commission from the journal and flags a missing reversal row", async () => {
      const refundedOrder = {
        ...order,
        ledgerEntries: [
          { kind: "SALE", amountPaisa: 100_000n },
          { kind: "COMMISSION", amountPaisa: -10_000n },
          { kind: "REFUND", amountPaisa: -48_750n },
        ],
      };
      const refundProof = [
        ...frozen,
        { sellerOrderId: "so-1", kind: "REFUND_TO_CUSTOMER", fromAccount: "PLATFORM", toAccount: "CUSTOMER", amountPaisa: 54_167n },
        { sellerOrderId: "so-1", kind: "REFUND_FROM_SELLER", fromAccount: "SELLER", toAccount: "PLATFORM", amountPaisa: 48_750n },
        { sellerOrderId: "so-1", kind: "COMMISSION_REVERSED", fromAccount: "EARNINGS", toAccount: "PLATFORM", amountPaisa: 5_417n },
      ];
      const proofs = await readProofs(prisma(refundProof, refundedOrder), ["so-1"]);
      expect(proofs.get("so-1")).toEqual(expect.objectContaining({
        commissionReversedPaisa: "5417",
        expected: expect.objectContaining({ commissionReversedPaisa: "5417", refundedPaisa: "54167" }),
        drifted: false,
      }));

      const withoutCommissionRow = refundProof.filter((row) => (row as { kind?: string }).kind !== "COMMISSION_REVERSED");
      const missing = await readProofs(prisma(withoutCommissionRow, refundedOrder), ["so-1"]);
      expect(missing.get("so-1")?.commissionReversedPaisa).toBe("0");
      expect(missing.get("so-1")?.expected.commissionReversedPaisa).toBe("5417");
      expect(missing.get("so-1")?.drifted).toBe(true);
    });
  });
});
