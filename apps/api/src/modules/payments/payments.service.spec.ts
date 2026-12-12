import type { PrismaService } from "../../database/prisma.service";
import type { OutboxService } from "../../database/outbox.service";
import type { PromotionsService } from "../promotions/promotions.service";
import type { SslCommerzClient, SslCommerzValidation } from "./sslcommerz.client";
import type { BkashClient } from "./bkash.client";
import { PaymentsService, ipnFingerprint, normalizeIpnPayload } from "./payments.service";

/* eslint-disable @typescript-eslint/no-explicit-any */

type Row = Record<string, any>;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      if ("not" in value) return row[key] !== value.not;
      if (Array.isArray(value.in)) return value.in.includes(row[key]);
      if (Array.isArray(value.notIn)) return !value.notIn.includes(row[key]);
      if ("gt" in value) return row[key] instanceof Date && row[key] > value.gt;
    }
    if (value && typeof value === "object" && "not" in value) return row[key] !== value.not;
    if (value && typeof value === "object" && "notIn" in value) return !value.notIn.includes(row[key]);
    return row[key] === value;
  });
}

function fakePrisma(order: Row) {
  const state = {
    attempts: [] as Row[],
    notifications: [] as Row[],
    events: [] as Row[],
    order,
    productStock: { p1: 5 },
    sellerOrders: order.sellerOrders as Row[],
    attemptSeq: 0,
  };

  const db: any = {
    state,
    paymentAttempt: {
      findFirst: async ({ where }: { where: Row }) => state.attempts.find((attempt) => matches(attempt, where)) ?? null,
      findUnique: async ({ where }: { where: Row }) => state.attempts.find((attempt) => matches(attempt, where)) ?? null,
      create: async ({ data }: { data: Row }) => {
        const row = { id: `attempt-${++state.attemptSeq}`, status: "INITIATED", currency: "BDT", createdAt: new Date(), ...data };
        state.attempts.push(row);
        return row;
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = state.attempts.find((attempt) => matches(attempt, where));
        if (!row) throw new Error("attempt not found");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const rows = state.attempts.filter((attempt) => matches(attempt, where));
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      },
    },
    paymentNotification: {
      findUnique: async ({ where }: { where: Row }) => state.notifications.find((row) => matches(row, where)) ?? null,
      create: async ({ data }: { data: Row }) => {
        if (state.notifications.some((row) => row.fingerprint === data.fingerprint)) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        const row = { id: `notification-${state.notifications.length + 1}`, state: "RECEIVED", receivedAt: new Date(), ...data };
        state.notifications.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const rows = state.notifications.filter((row) => matches(row, where));
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      },
    },
    order: {
      findFirst: async ({ where }: { where: Row }) => (matches(state.order, where) ? state.order : null),
      findUnique: async () => state.order,
      update: async ({ data }: { data: Row }) => Object.assign(state.order, data),
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        if (!matches(state.order, where)) return { count: 0 };
        Object.assign(state.order, data);
        return { count: 1 };
      },
    },
    customerSession: {
      findFirst: async () => ({ id: "session-1", userId: "u1", user: { role: "ADMIN" } }),
      updateMany: async () => ({ count: 1 }),
    },
    // The payer is a verified customer: online payment is allowed.
    user: {
      findUnique: async () => ({ phone: "01711111111", normalizedPhone: "+8801711111111", phoneVerifiedAt: new Date(), role: "ADMIN" }),
      findFirst: async () => ({ id: "admin-1", role: "ADMIN" }),
    },
    sellerOrder: {
      updateMany: async ({ data }: { data: Row }) => {
        state.sellerOrders.forEach((row) => Object.assign(row, data));
        return { count: state.sellerOrders.length };
      },
    },
    orderEvent: { create: async ({ data }: { data: Row }) => { state.events.push(data); return data; } },
    product: {
      update: async ({ where, data }: { where: Row; data: Row }) => {
        state.productStock[where.id as keyof typeof state.productStock] += data.stockOnHand.increment ?? 0;
      },
    },
    productVariant: { updateMany: async () => ({ count: 1 }) },
    $transaction: async (operation: (tx: any) => Promise<unknown>) => operation(db),
  };
  return db;
}

const orderFixture = (): Row => ({
  id: "order1",
  userId: "u1",
  paymentMethod: "SSLCOMMERZ",
  paymentStatus: "UNPAID",
  status: "PENDING_SELLER_ACCEPTANCE",
  totalPaisa: 123456n,
  currency: "BDT",
  addressSnapshot: {
    recipientName: "Rahim",
    phone: "01711111111",
    addressLine: "House 1, Road 2",
    area: "Gulshan",
    district: "Dhaka",
    postalCode: "1212",
  },
  user: { name: "Rahim", email: "rahim@example.com", phone: "01711111111" },
  sellerOrders: [{ id: "so1", status: "PENDING_ACCEPTANCE", items: [{ productId: "p1", variantId: null, quantity: 1 }] }],
});

const validation = (overrides: Partial<SslCommerzValidation> = {}): SslCommerzValidation => ({
  status: "VALID",
  tranId: "ANAN123",
  valId: "V1",
  amountPaisa: 123456n,
  currency: "BDT",
  bankTranId: "B1",
  cardBrand: "VISA",
  riskLevel: 0,
  tranDate: null,
  ...overrides,
});

const ipnPayload = (overrides: Record<string, string> = {}) => ({
  tran_id: "ANAN123",
  val_id: "V1",
  status: "VALID",
  amount: "1234.56",
  currency: "BDT",
  bank_tran_id: "B1",
  store_id: "testbox",
  risk_level: "0",
  ...overrides,
});

function build(order = orderFixture()) {
  const prisma = fakePrisma(order);
  const outbox = { enqueue: jest.fn().mockResolvedValue({}) };
  const promotions = { commit: jest.fn().mockResolvedValue(undefined), release: jest.fn().mockResolvedValue(1) };
  const client = {
    publicConfig: () => ({ webPublicUrl: "https://anan.example", apiPublicUrl: "https://api.anan.example", isLive: false }),
    storeId: () => "testbox",
    init: jest.fn().mockResolvedValue({ sessionKey: "S1", gatewayUrl: "https://sandbox.sslcommerz.com/gw.php?Q=PAY" }),
    validate: jest.fn().mockResolvedValue(validation()),
  };
  const bkash = {
    publicConfig: () => ({ webPublicUrl: "https://anan.example", apiPublicUrl: "https://api.anan.example", isLive: false, baseURL: "https://checkout.sandbox.bka.sh/v1.2.0-beta" }),
    createPayment: jest.fn().mockResolvedValue({ paymentId: "PAY123", gatewayUrl: "https://checkout.sandbox.bka.sh/v1.2.0-beta?paymentID=PAY123", transactionStatus: "INITIATED" }),
    executePayment: jest.fn().mockImplementation(async (pid: string) => ({
      paymentId: pid, transactionStatus: "COMPLETED", trxId: "TRX9", merchantInvoiceNumber: prisma.state.attempts[0]?.tranId ?? "X", amountPaisa: 123456n, currency: "BDT",
    })),
    queryPayment: jest.fn(),
    refundStatus: jest.fn().mockResolvedValue({ transactionStatus: "COMPLETED", refundTrxId: "R1", amountPaisa: 100n, currency: "BDT" }),
    searchTransaction: jest.fn().mockResolvedValue({ paymentId: "", transactionStatus: "COMPLETED", trxId: "TRX9", merchantInvoiceNumber: "", amountPaisa: 123456n, currency: "BDT" }),
  };
  const service = new PaymentsService(
    prisma as PrismaService,
    outbox as unknown as OutboxService,
    promotions as unknown as PromotionsService,
    client as unknown as SslCommerzClient,
    bkash as unknown as BkashClient,
  );
  return { service, prisma, outbox, promotions, client, bkash, order };
}

function seedAttempt(prisma: any, overrides: Row = {}) {
  const row = {
    id: "attempt-1",
    provider: "BKASH",
    orderId: "order1",
    userId: "u1",
    status: "INITIATED",
    currency: "BDT",
    amountPaisa: 123456n,
    tranId: "ANAN123",
    bkashPaymentId: "PAY123",
    bkashTrxId: null,
    preOrderAdvance: false,
    gatewayUrl: "https://checkout.sandbox.bka.sh/v1.2.0-beta?paymentID=PAY123",
    createdAt: new Date(),
    ...overrides,
  };
  prisma.state.attempts.push(row);
  return row;
}

describe("IPN payload handling", () => {
  it("keeps only bounded scalar fields", () => {
    const normalized = normalizeIpnPayload({ tran_id: "A", status: "VALID", card_no: 123, nested: { a: 1 } });
    expect(normalized).toEqual({ tran_id: "A", status: "VALID", card_no: "123" });
  });

  it("rejects a notification without a transaction reference", () => {
    expect(() => normalizeIpnPayload({ status: "VALID" })).toThrow(/transaction reference/);
  });

  it("fingerprints a callback stably and per validation id", () => {
    const first = ipnFingerprint(normalizeIpnPayload(ipnPayload()));
    const repeat = ipnFingerprint(normalizeIpnPayload(ipnPayload()));
    const second = ipnFingerprint(normalizeIpnPayload(ipnPayload({ val_id: "V2" })));
    expect(first).toBe(repeat);
    expect(first).not.toBe(second);
  });
});

describe("PaymentsService initiation", () => {
  it("charges the stored order total, not anything from the client", async () => {
    const { service, prisma, client } = build();

    const started = await service.initiate("Bearer " + "a".repeat(48), "order1");

    expect(client.init).toHaveBeenCalledWith(
      expect.objectContaining({ amountPaisa: 123456n, tranId: expect.stringMatching(/^ANAN[A-Z0-9]{8,}$/) }),
    );
    expect(started).toMatchObject({ amountPaisa: "123456", currency: "BDT", replayed: false });
    expect(prisma.state.attempts[0]).toMatchObject({ amountPaisa: 123456n, status: "INITIATED", gatewayUrl: started.gatewayUrl });
  });

  it("reuses a live attempt instead of opening a second session", async () => {
    const { service, prisma, client } = build();
    seedAttempt(prisma, { gatewayUrl: "https://sandbox.sslcommerz.com/gw.php?Q=PAY&SESSIONKEY=OLD" });

    const started = await service.initiate("Bearer " + "a".repeat(48), "order1");

    expect(started.replayed).toBe(true);
    expect(client.init).not.toHaveBeenCalled();
    expect(prisma.state.attempts).toHaveLength(1);
  });

  it("refuses a cash-on-delivery order", async () => {
    const order = { ...orderFixture(), paymentMethod: "CASH_ON_DELIVERY" };
    const { service } = build(order);
    await expect(service.initiate("Bearer " + "a".repeat(48), "order1")).rejects.toThrow(/not set up for online payment/);
  });
});

describe("PaymentsService IPN processing", () => {
  it("marks an order paid only after provider validation", async () => {
    const { service, prisma, outbox, promotions, client } = build();
    seedAttempt(prisma);

    const result = await service.handleIpn(ipnPayload());

    expect(result).toEqual({ received: true, paid: true });
    expect(client.validate).toHaveBeenCalledWith("V1");
    expect(prisma.state.order.paymentStatus).toBe("PAID");
    expect(prisma.state.attempts[0].status).toBe("PAID");
    expect(promotions.commit).toHaveBeenCalledWith(expect.anything(), "PHYSICAL:order1");
    expect(outbox.enqueue).toHaveBeenCalledTimes(1);
    expect(prisma.state.events.map((event: Row) => event.eventType)).toContain("PAYMENT_CONFIRMED");
  });

  it("treats a repeated callback as a no-op", async () => {
    const { service, prisma, outbox, client } = build();
    seedAttempt(prisma);
    await service.handleIpn(ipnPayload());
    const second = await service.handleIpn(ipnPayload());

    expect(second).toEqual({ received: true, duplicate: true });
    expect(client.validate).toHaveBeenCalledTimes(1);
    expect(outbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it("never pays an order when the validated amount differs", async () => {
    const { service, prisma, client, outbox } = build();
    seedAttempt(prisma);
    client.validate.mockResolvedValue(validation({ amountPaisa: 100n }));

    const result = await service.handleIpn(ipnPayload());

    expect(result).toEqual({ received: true, rejected: true });
    expect(prisma.state.order.paymentStatus).toBe("UNPAID");
    expect(prisma.state.attempts[0].status).toBe("REVIEW_REQUIRED");
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it("rejects a transaction id that does not match the attempt", async () => {
    const { service, prisma, client } = build();
    seedAttempt(prisma);
    client.validate.mockResolvedValue(validation({ tranId: "SOMEONE_ELSE" }));

    await service.handleIpn(ipnPayload());

    expect(prisma.state.order.paymentStatus).toBe("UNPAID");
    expect(prisma.state.attempts[0].status).toBe("REVIEW_REQUIRED");
  });

  it("holds a risky payment for review without fulfilling it", async () => {
    const { service, prisma } = build();
    seedAttempt(prisma);

    const result = await service.handleIpn(ipnPayload({ risk_level: "1" }));

    expect(result).toEqual({ received: true, review: true });
    expect(prisma.state.order.paymentStatus).toBe("UNPAID");
    expect(prisma.state.attempts[0]).toMatchObject({ status: "REVIEW_REQUIRED", riskLevel: 1 });
  });

  it("cancels an unpaid order and restores stock on a failed payment", async () => {
    const { service, prisma, promotions } = build();
    seedAttempt(prisma);

    await service.handleIpn(ipnPayload({ status: "FAILED", val_id: "" }));

    expect(prisma.state.order.status).toBe("CANCELLED");
    expect(prisma.state.order.paymentStatus).toBe("UNPAID");
    expect(prisma.state.attempts[0].status).toBe("FAILED");
    expect(prisma.state.productStock.p1).toBe(6);
    expect(promotions.release).toHaveBeenCalledWith(expect.anything(), "PHYSICAL:order1", { reason: "PAYMENT_FAILED" });
  });

  it("ignores a callback for an unknown transaction reference", async () => {
    const { service, prisma, client } = build();
    const result = await service.handleIpn(ipnPayload({ tran_id: "UNKNOWN" }));

    expect(result).toEqual({ received: true, ignored: true });
    expect(client.validate).not.toHaveBeenCalled();
    expect(prisma.state.notifications[0].state).toBe("IGNORED");
  });
});

describe("PaymentsService bKash merchant", () => {
  const bkashOrder = () => ({ ...orderFixture(), paymentMethod: "BKASH_MERCHANT" });

  it("starts a hosted payment from the stored order total, never the browser", async () => {
    const { service, bkash, prisma } = build(bkashOrder() as any);

    const started = await service.initiateBkash("Bearer " + "a".repeat(48), "order1");

    expect(bkash.createPayment).toHaveBeenCalledWith(expect.objectContaining({ amountPaisa: 123456n }));
    expect(started).toMatchObject({ gatewayUrl: "https://checkout.sandbox.bka.sh/v1.2.0-beta?paymentID=PAY123", replayed: false });
    expect(prisma.state.attempts[0]).toMatchObject({ bkashPaymentId: "PAY123", status: "INITIATED" });
  });

  it("executes the callback and pays only when bKash confirms completion", async () => {
    const { service, prisma, outbox, promotions } = build(bkashOrder() as any);
    seedAttempt(prisma);

    const result = await service.handleBkashCallback("PAY123", "success");

    expect(result).toMatchObject({ orderId: "order1", paid: true });
    expect(prisma.state.order.paymentStatus).toBe("PAID");
    expect(prisma.state.attempts[0]).toMatchObject({ status: "PAID", bkashTrxId: "TRX9" });
    expect(promotions.commit).toHaveBeenCalledWith(expect.anything(), "PHYSICAL:order1");
    expect(outbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it("holds the payment for review when the amount differs", async () => {
    const { service, prisma, outbox, bkash } = build(bkashOrder() as any);
    seedAttempt(prisma);
    bkash.executePayment.mockResolvedValueOnce({ paymentId: "PAY123", transactionStatus: "COMPLETED", trxId: "TRX9", merchantInvoiceNumber: "ANAN123", amountPaisa: 999n, currency: "BDT" });

    await service.handleBkashCallback("PAY123", "success");

    expect(prisma.state.order.paymentStatus).toBe("UNPAID");
    expect(prisma.state.attempts[0].status).toBe("REVIEW_REQUIRED");
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it("refuses a personal-number bKash order on the merchant route", async () => {
    const { service } = build({ ...orderFixture(), paymentMethod: "BKASH" } as any);
    await expect(service.initiateBkash("Bearer " + "a".repeat(48), "order1")).rejects.toThrow(/not set up for bKash payment/);
  });

  it("reports refund and search results through the client", async () => {
    const { service, prisma, bkash } = build(bkashOrder() as any);
    seedAttempt(prisma, { status: "PAID", bkashTrxId: "TRX9" });

    await expect(service.bkashRefundStatus("Bearer " + "a".repeat(48), "TRX9", "PAY123")).resolves.toMatchObject({ status: "COMPLETED", trxId: "TRX9" });
    await expect(service.bkashSearchTransaction("Bearer " + "a".repeat(48), "TRX9")).resolves.toMatchObject({ status: "COMPLETED", trxId: "TRX9" });
    expect(bkash.refundStatus).toHaveBeenCalledWith("TRX9", "PAY123");
  });
});
