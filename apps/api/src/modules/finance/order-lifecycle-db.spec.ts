import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { DeliveryService } from "../delivery/delivery.service";
import { SellerFinanceService } from "./seller-finance.service";
import { PrismaService } from "../../database/prisma.service";

/**
 * Real PostgreSQL verification for OL-15, OL-16 and OL-17.
 *
 * Runs only when DATABASE_URL points at a local test database (CI provides a
 * migrated localhost service). It never connects to a remote database.
 */
const databaseUrl = process.env.DATABASE_URL ?? "";
const isLocalDatabase = /(localhost|127\.0\.0\.1)(:|\/)/.test(databaseUrl);
const describeDb = isLocalDatabase ? describe : describe.skip;

describeDb("order lifecycle DB integration (OL-15/16/17)", () => {
  const prisma = new PrismaClient();
  const tag = randomUUID().slice(0, 8);
  const fakeAuth = { seller: async () => ({ id: "unused" }), admin: async () => ({ userId: "unused" }) };
  const finance = new SellerFinanceService(prisma as unknown as PrismaService, fakeAuth as never);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedOrder(options: { paymentMethod?: "SSLCOMMERZ" | "CASH_ON_DELIVERY"; suffix?: string } = {}) {
    const suffix = options.suffix ?? randomUUID().slice(0, 6);
    const sellerUser = await prisma.user.create({
      data: { email: `seller-${tag}-${suffix}@example.com`, name: "Test Seller", role: "SELLER" },
    });
    const seller = await prisma.sellerProfile.create({
      data: { userId: sellerUser.id, storeName: `Test Store ${tag}-${suffix}`, storeSlug: `test-store-${tag}-${suffix}` },
    });
    const buyer = await prisma.user.create({
      data: { email: `buyer-${tag}-${suffix}@example.com`, name: "Test Buyer", role: "CUSTOMER" },
    });
    const order = await prisma.order.create({
      data: {
        userId: buyer.id,
        idempotencyKey: `idem-${tag}-${suffix}`,
        subtotalPaisa: 100000n,
        totalPaisa: options.paymentMethod === "CASH_ON_DELIVERY" ? 110000n : 100000n,
        paymentMethod: options.paymentMethod ?? "SSLCOMMERZ",
        paymentStatus: "PAID",
        addressSnapshot: { name: "Test Buyer" },
      },
    });
    const sellerOrder = await prisma.sellerOrder.create({
      data: {
        orderId: order.id,
        sellerId: seller.id,
        status: "DELIVERED",
        subtotalPaisa: 100000n,
        commissionRateBps: 500,
        platformFundedDiscountPaisa: 0n,
        deliveryFeePaisa: 0n,
      },
    });
    return { sellerUser, seller, buyer, order, sellerOrder };
  }

  it("OL-17: posts SALE + COMMISSION once and the DB unique key blocks a duplicate", async () => {
    const row = await seedOrder();
    const first = await finance.recordDelivered(prisma, row.sellerOrder.id);
    const second = await finance.recordDelivered(prisma, row.sellerOrder.id);
    expect(first).toEqual(expect.objectContaining({ posted: true }));
    expect(second).toEqual(expect.objectContaining({ posted: false, reason: "already-posted" }));
    const entries = await prisma.sellerLedgerEntry.findMany({ where: { sellerOrderId: row.sellerOrder.id } });
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => entry.kind === "COMMISSION")?.amountPaisa).toBe(-5000n);

    await expect(
      prisma.sellerLedgerEntry.create({
        data: {
          sellerId: row.seller.id,
          sellerOrderId: row.sellerOrder.id,
          kind: "SALE",
          reference: "delivery",
          amountPaisa: 100000n,
          description: "duplicate",
          availableAt: new Date(),
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("OL-17: concurrent delivery for one order never double-posts", async () => {
    const row = await seedOrder();
    await Promise.allSettled([
      prisma.$transaction((tx) => finance.recordDelivered(tx, row.sellerOrder.id), { isolationLevel: "Serializable" }),
      prisma.$transaction((tx) => finance.recordDelivered(tx, row.sellerOrder.id), { isolationLevel: "Serializable" }),
    ]);
    const entries = await prisma.sellerLedgerEntry.findMany({ where: { sellerOrderId: row.sellerOrder.id } });
    expect(entries).toHaveLength(2);
  });

  it("OL-15: multiple partial refunds post once, cap at the paid amount, and match ledger and journal", async () => {
    const row = await seedOrder();
    await finance.recordDelivered(prisma, row.sellerOrder.id);

    const first = await prisma.$transaction((tx) => finance.recordRefund(tx, row.sellerOrder.id, 30000n, "RET-1"));
    const second = await prisma.$transaction((tx) => finance.recordRefund(tx, row.sellerOrder.id, 40000n, "RET-2"));
    const duplicate = await prisma.$transaction((tx) => finance.recordRefund(tx, row.sellerOrder.id, 30000n, "RET-1"));
    const third = await prisma.$transaction((tx) => finance.recordRefund(tx, row.sellerOrder.id, 50000n, "RET-3"));
    const overCap = await prisma.$transaction((tx) => finance.recordRefund(tx, row.sellerOrder.id, 1000n, "RET-4"));

    expect(first).toEqual(expect.objectContaining({ posted: true, refundPaisa: "30000" }));
    expect(second).toEqual(expect.objectContaining({ posted: true, refundPaisa: "40000" }));
    expect(duplicate).toEqual(expect.objectContaining({ posted: false, reason: "already-posted" }));
    expect(third).toEqual(expect.objectContaining({ posted: true, refundPaisa: "30000" }));
    expect(overCap).toEqual(expect.objectContaining({ posted: false, reason: "refund-cap-reached" }));

    const refundRows = await prisma.sellerLedgerEntry.findMany({ where: { sellerOrderId: row.sellerOrder.id, kind: "REFUND" } });
    const journalRows = await prisma.paymentJournalEntry.findMany({ where: { sellerOrderId: row.sellerOrder.id } });
    const sum = (kind: string) => journalRows.filter((entry) => entry.kind === kind).reduce((total, entry) => total + entry.amountPaisa, 0n);
    const ledgerNet = refundRows.reduce((total, entry) => total - entry.amountPaisa, 0n);

    expect(refundRows).toHaveLength(3);
    expect(sum("REFUND_TO_CUSTOMER")).toBe(100000n);
    expect(sum("REFUND_FROM_SELLER")).toBe(ledgerNet);
    expect(sum("COMMISSION_REVERSED")).toBe(5000n);
    expect(sum("REFUND_FROM_SELLER") + sum("COMMISSION_REVERSED")).toBe(sum("REFUND_TO_CUSTOMER"));
    expect(journalRows.filter((entry) => entry.kind === "REFUND_TO_CUSTOMER")).toHaveLength(3);
  });

  it("OL-17: concurrent partial refunds with different references both post once", async () => {
    const row = await seedOrder();
    await finance.recordDelivered(prisma, row.sellerOrder.id);
    const results = await Promise.all([
      prisma.$transaction((tx) => finance.recordRefund(tx, row.sellerOrder.id, 20000n, "C-1")),
      prisma.$transaction((tx) => finance.recordRefund(tx, row.sellerOrder.id, 20000n, "C-2")),
    ]);
    expect(results.every((result) => result.posted === true)).toBe(true);
    const journal = await prisma.paymentJournalEntry.aggregate({
      where: { sellerOrderId: row.sellerOrder.id, kind: "REFUND_TO_CUSTOMER" },
      _sum: { amountPaisa: true },
    });
    expect(journal._sum.amountPaisa).toBe(40000n);
  });

  it("OL-16: COD delivery does not imply collection, short remittance is flagged, and settle derives seller payable from the ledger", async () => {
    const admin = await prisma.user.create({
      data: { email: `admin-${tag}@example.com`, name: "Test Admin", role: "ADMIN", isSuperAdmin: true },
    });
    const fakeAccess = { require: async () => ({ userId: admin.id }) };
    const delivery = new DeliveryService(
      prisma as unknown as PrismaService,
      {} as never,
      finance,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      fakeAccess as never,
    );
    const row = await seedOrder({ paymentMethod: "CASH_ON_DELIVERY", suffix: "cod" });
    await finance.recordDelivered(prisma, row.sellerOrder.id);
    const cod = await prisma.codSettlement.create({
      data: { sellerOrderId: row.sellerOrder.id, sellerId: row.seller.id, status: "EXPECTED", expectedAmountPaisa: 110000n },
    });
    expect(cod.status).toBe("EXPECTED");
    expect(cod.collectedAmountPaisa).toBeNull();
    expect(cod.remittedAmountPaisa).toBeNull();

    const collected = await delivery.reconcileCod("Bearer x", cod.id, { action: "MARK_COLLECTED", note: "rider collected" });
    expect(collected.settlement).toEqual(expect.objectContaining({ status: "COLLECTED", collectedAmountPaisa: "110000" }));

    const short = await delivery.reconcileCod("Bearer x", cod.id, { action: "MARK_REMITTED", remittedAmountPaisa: "100000", note: "short remit" });
    expect(short.settlement).toEqual(expect.objectContaining({ status: "RECONCILIATION_REQUIRED", remittedAmountPaisa: "100000" }));

    const matched = await delivery.reconcileCod("Bearer x", cod.id, { action: "MARK_REMITTED", remittedAmountPaisa: "110000" });
    expect(matched.settlement.status).toBe("REMITTED");

    const settled = await delivery.reconcileCod("Bearer x", cod.id, { action: "SETTLE", note: "matched bank statement" });
    expect(settled.settlement).toEqual(expect.objectContaining({ status: "SETTLED", commissionPaisa: "5000", sellerPayablePaisa: "95000" }));

    await expect(delivery.reconcileCod("Bearer x", cod.id, { action: "SETTLE" })).rejects.toThrow(/settled|conflict|already/i);
    expect(await prisma.adminAuditLog.count({ where: { targetType: "CodSettlement", targetId: cod.id, action: "COD_SETTLE" } })).toBe(1);
  });

  it("OL-16: concurrent COD settle succeeds once and writes one audit row", async () => {
    const admin = await prisma.user.create({
      data: { email: `admin2-${tag}@example.com`, name: "Test Admin 2", role: "ADMIN", isSuperAdmin: true },
    });
    const fakeAccess = { require: async () => ({ userId: admin.id }) };
    const delivery = new DeliveryService(
      prisma as unknown as PrismaService,
      {} as never,
      finance,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      fakeAccess as never,
    );
    const row = await seedOrder({ paymentMethod: "CASH_ON_DELIVERY", suffix: "cod2" });
    await finance.recordDelivered(prisma, row.sellerOrder.id);
    const cod = await prisma.codSettlement.create({
      data: {
        sellerOrderId: row.sellerOrder.id,
        sellerId: row.seller.id,
        status: "REMITTED",
        expectedAmountPaisa: 110000n,
        collectedAmountPaisa: 110000n,
        collectedAt: new Date(),
        remittedAmountPaisa: 110000n,
        remittedAt: new Date(),
      },
    });
    const settled = await Promise.allSettled([
      delivery.reconcileCod("Bearer x", cod.id, { action: "SETTLE" }),
      delivery.reconcileCod("Bearer x", cod.id, { action: "SETTLE" }),
    ]);
    expect(settled.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.adminAuditLog.count({ where: { targetType: "CodSettlement", targetId: cod.id, action: "COD_SETTLE" } })).toBe(1);
  });
});
