import { UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { ReviewsService } from "./reviews.service";

/**
 * KI-116 representative review writes: upfront checks pass, then the
 * session is revoked before the writing transaction. Customer create and
 * admin moderation must refuse before any write mock is touched; live
 * sessions still write.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;

function txRunner(tx: unknown) {
  return jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx));
}

function revokedTx<T extends Record<string, unknown>>(extra: T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => null) },
    ...extra,
  };
}

function liveTx<T extends Record<string, unknown>>(extra: T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "user-1",
        user: {
          id: "user-1",
          role: "ADMIN",
          isSuperAdmin: false,
          adminPermissions: [{ permission: ADMIN_PERMISSIONS.CATALOG_MANAGE }],
        },
      })),
    },
    ...extra,
  };
}

function customerPrisma(tx: unknown) {
  return {
    $transaction: txRunner(tx),
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1" })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    product: { findFirst: jest.fn(async () => ({ id: "product-1" })) },
    orderItem: {
      findFirst: jest.fn(async () => ({
        orderId: "order-1",
        sellerOrderId: "seller-order-1",
        sellerOrder: { updatedAt: new Date() },
      })),
    },
    productReview: {
      aggregate: jest.fn(async () => ({ _avg: { rating: 5 }, _count: { _all: 1 } })),
      groupBy: jest.fn(async () => [{ rating: 5, _count: { _all: 1 } }]),
    },
  };
}

const REVIEW_ROW = {
  id: "review-1",
  rating: 5,
  title: null,
  body: "Good",
  createdAt: new Date(),
  verifiedPurchaseAt: new Date(),
  user: { name: "Buyer" },
};

describe("review write session guards (KI-116)", () => {
  it("customer create refuses a revoked session, creates nothing", async () => {
    const tx = revokedTx({ productReview: { create: jest.fn(async () => REVIEW_ROW) } });
    const service = new ReviewsService(customerPrisma(tx) as never);
    await expect(
      service.create(TOKEN, "product-1", { rating: 5, body: "Good" } as never),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.productReview.create).not.toHaveBeenCalled();
  });

  it("customer create allowed path still creates", async () => {
    const tx = liveTx({ productReview: { create: jest.fn(async () => REVIEW_ROW) } });
    const service = new ReviewsService(customerPrisma(tx) as never);
    await expect(
      service.create(TOKEN, "product-1", { rating: 5, body: "Good" } as never),
    ).resolves.toMatchObject({ review: { id: "review-1" } });
    expect(tx.productReview.create).toHaveBeenCalled();
  });

  it("admin moderation refuses a revoked session, writes nothing", async () => {
    const tx = revokedTx({
      productReview: { update: jest.fn(async () => ({ id: "review-1", status: "HIDDEN" })) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      productReview: {
        findUnique: jest.fn(async () => ({ id: "review-1", productId: "product-1" })),
      },
    };
    const access = {
      require: jest.fn(async () => ({
        id: "admin-1",
        role: "ADMIN",
        isSuperAdmin: false,
        permissions: [ADMIN_PERMISSIONS.CATALOG_MANAGE],
        sessionId: "session-1",
      })),
    };
    const service = new ReviewsService(prisma as never, access as never);
    await expect(
      service.moderate(TOKEN, "review-1", { action: "HIDE" } as never),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.productReview.update).not.toHaveBeenCalled();
    expect(tx.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("admin moderation allowed path still writes", async () => {
    const tx = liveTx({
      productReview: { update: jest.fn(async () => ({ id: "review-1", status: "HIDDEN" })) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      productReview: {
        findUnique: jest.fn(async () => ({ id: "review-1", productId: "product-1" })),
      },
    };
    const access = {
      require: jest.fn(async () => ({
        id: "admin-1",
        role: "ADMIN",
        isSuperAdmin: false,
        permissions: [ADMIN_PERMISSIONS.CATALOG_MANAGE],
        sessionId: "session-1",
      })),
    };
    const service = new ReviewsService(prisma as never, access as never);
    await expect(
      service.moderate(TOKEN, "review-1", { action: "HIDE" } as never),
    ).resolves.toMatchObject({ review: { status: "HIDDEN" } });
    expect(tx.productReview.update).toHaveBeenCalled();
  });
});
