import { ConflictException } from "@nestjs/common";
import { AdminNotificationsService } from "./admin-notifications.service";

const AUTH = "Bearer " + "x".repeat(40);

const ADMIN_SESSION_ROW = {
  id: "sess1",
  user: { id: "admin1", role: "ADMIN", isSuperAdmin: false, adminPermissions: [] },
};

function harness(paymentStatus: string) {
  const request = {
    id: "rr1",
    status: "ITEM_RECEIVED",
    items: [],
    sellerOrder: {
      id: "so1",
      orderId: "o1",
      status: "DELIVERED",
      subtotalPaisa: 1000n,
      platformFundedDiscountPaisa: 0n,
      deliveryFeePaisa: 0n,
      seller: { storeName: "Store" },
      order: { userId: "u1", loyaltyPointsSpent: 0, paymentMethod: "COD", paymentStatus, totalPaisa: 1000n, deliveryFeePaisa: 0n },
    },
  };
  const tx = {
    $executeRaw: jest.fn(async () => 1),
    customerSession: {
      findFirst: jest.fn(async () => ({
        userId: "admin1",
        user: { role: "ADMIN", isActive: true, isSuperAdmin: true, adminPermissions: [] },
      })),
    },
    returnRequest: {
      findUnique: jest.fn(async () => request),
      update: jest.fn(async () => request),
      aggregate: jest.fn(async () => ({ _sum: { refundAmountPaisa: null } })),
    },
    codSettlement: { updateMany: jest.fn(async () => ({ count: 0 })) },
    deliverySubsidy: { findFirst: jest.fn(async () => null) },
    deliverySubsidyReversal: { findUnique: jest.fn(async () => null) },
    walletTransaction: { create: jest.fn(async () => ({})) },
    sellerOrder: { findMany: jest.fn(async () => [{ id: "so1", status: "DELIVERED", returnRequest: { status: "REFUNDED" } }]) },
    order: { updateMany: jest.fn(async () => ({ count: 1 })) },
    orderEvent: { create: jest.fn(async () => ({})) },
    adminAuditLog: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => ADMIN_SESSION_ROW),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    returnRequest: { findUnique: jest.fn(async () => request) },
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
  };
  const finance = { recordRefund: jest.fn(async () => ({ posted: true, refundPaisa: "500" })), recordSubsidyReversalDebit: jest.fn(async () => ({})) };
  const loyalty = { clawBackForRefund: jest.fn(async () => ({})) };
  const promotions = { release: jest.fn(async () => ({})) };
  const service = new AdminNotificationsService(prisma as never, promotions as never, finance as never, loyalty as never);
  return { service, tx };
}

describe("admin return payment guard", () => {
  it("reviewReturn refuses a refund when the order has no captured payment", async () => {
    const { service } = harness("UNPAID");
    await expect(
      service.reviewReturn(AUTH, "rr1", {
        action: "REFUNDED",
        refundReference: "ref-1234",
        refundMethod: "BANK_TRANSFER",
        refundAmountPaisa: "500",
        confirmManualRefund: true,
        notes: "test",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("reviewReturn allows a refund when the order is paid", async () => {
    const { service, tx } = harness("PAID");
    await expect(
      service.reviewReturn(AUTH, "rr1", {
        action: "REFUNDED",
        refundReference: "ref-1234",
        refundMethod: "BANK_TRANSFER",
        refundAmountPaisa: "500",
        confirmManualRefund: true,
        notes: "test",
      }),
    ).resolves.toBeDefined();
  });
});
