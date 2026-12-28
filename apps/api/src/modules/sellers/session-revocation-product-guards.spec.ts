import { UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { AdminProductsService } from "./admin-products.service";
import { ProductImagesService } from "./product-images.service";
import { SellerProductsService } from "./seller-products.service";

/**
 * Batch-4: seller product CRUD/media and Admin product review re-check the
 * session inside the writing transaction. The upfront check passes, then
 * the revoke (or suspension / permission removal) lands.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;

function revokedTx<T extends Record<string, unknown>>(extra: T = {} as T) {
  return {
    $executeRaw: jest.fn(async () => 1),
    customerSession: { findFirst: jest.fn(async () => null) },
    ...extra,
  };
}

function liveTx<T extends Record<string, unknown>>(extra: T = {} as T) {
  return {
    $executeRaw: jest.fn(async () => 1),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "user-1",
        user: {
          id: "user-1",
          role: "ADMIN",
          isSuperAdmin: false,
          adminPermissions: [{ permission: ADMIN_PERMISSIONS.CATALOG_MANAGE }],
          sellerProfile: { id: "seller-1", status: "APPROVED", verifiedAt: null },
        },
      })),
    },
    ...extra,
  };
}

const txRunner = (tx: unknown) =>
  jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx));

const upfrontSellerSession = {
  findFirst: jest.fn(async () => ({
    id: "session-1",
    userId: "user-1",
    user: { sellerProfile: { id: "seller-1", storeName: "Shop", storeSlug: "shop" } },
  })),
  updateMany: jest.fn(async () => ({ count: 1 })),
};

const productRow = {
  id: "product-1",
  status: "ARCHIVED",
  pricePaisa: 1000n,
  compareAtPricePaisa: null,
  costPricePaisa: null,
  reviewedAt: null,
  assignedAt: null,
  reviewDueAt: null,
  publishedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  images: [],
  variants: [],
};

describe("seller product writes refuse a session revoked after the upfront check", () => {
  it("archive writes nothing when revoked; allowed path archives", async () => {
    const make = (tx: unknown) => {
      const prisma = {
        $transaction: txRunner(tx),
        customerSession: upfrontSellerSession,
        product: { findFirst: jest.fn(async () => ({ id: "product-1", status: "DRAFT" })) },
      };
      return new SellerProductsService(prisma as never);
    };

    const badTx = revokedTx({ product: { update: jest.fn(async () => productRow) } });
    await expect(make(badTx).archive(TOKEN, "product-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(badTx.product.update).not.toHaveBeenCalled();

    const goodTx = liveTx({
      $queryRaw: jest.fn(async () => []),
      product: {
        update: jest.fn(async () => productRow),
        findUnique: jest.fn(async () => null),
      },
      productChangeLog: { create: jest.fn(async () => ({})) },
      productVersion: { findFirst: jest.fn(async () => null) },
    });
    await expect(make(goodTx).archive(TOKEN, "product-1")).resolves.toMatchObject({
      message: expect.stringContaining("archived"),
    });
    expect(goodTx.product.update).toHaveBeenCalled();
  });

  it("image alt-text update writes nothing when revoked; allowed path updates", async () => {
    const make = (tx: unknown) => {
      const prisma = {
        $transaction: txRunner(tx),
        customerSession: upfrontSellerSession,
        product: {
          findFirst: jest.fn(async () => ({
            id: "product-1",
            status: "DRAFT",
            variants: [],
            _count: { images: 1 },
          })),
        },
        productImage: {
          findFirst: jest.fn(async () => ({ id: "image-1", isPrimary: true, sortOrder: 0 })),
          findMany: jest.fn(async () => []),
        },
      };
      return new ProductImagesService(prisma as never, { get: jest.fn(() => undefined) } as never);
    };

    const badTx = revokedTx({ productImage: { update: jest.fn(async () => ({})) } });
    await expect(
      make(badTx).updateImage(TOKEN, "product-1", "image-1", { action: "alt", altText: "Front view" } as never),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(badTx.productImage.update).not.toHaveBeenCalled();

    const goodTx = liveTx({ productImage: { update: jest.fn(async () => ({})) } });
    await expect(
      make(goodTx).updateImage(TOKEN, "product-1", "image-1", { action: "alt", altText: "Front view" } as never),
    ).resolves.toMatchObject({ message: "Alt text updated." });
    expect(goodTx.productImage.update).toHaveBeenCalled();
  });
});

describe("admin product review refuses a session revoked after the upfront check", () => {
  const make = (tx: unknown) => {
    const prisma = { $transaction: txRunner(tx) };
    const sellerProducts = { recordVersion: jest.fn(async () => undefined) };
    const access = { require: jest.fn(async () => ({ id: "admin-1", sessionId: "session-1" })) };
    return new AdminProductsService(prisma as never, sellerProducts as never, access as never);
  };

  it("review writes nothing when revoked", async () => {
    const tx = revokedTx({
      product: {
        findUnique: jest.fn(async () => null),
        update: jest.fn(async () => ({})),
      },
    });
    await expect(make(tx).review(TOKEN, "product-1", { action: "APPROVE" } as never)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.product.findUnique).not.toHaveBeenCalled();
    expect(tx.product.update).not.toHaveBeenCalled();
  });

  it("review allowed path approves and audits", async () => {
    const tx = liveTx({
      product: {
        findUnique: jest.fn(async () => ({
          id: "product-1",
          status: "PENDING_APPROVAL",
          nameEn: "Panjabi",
          createdByUserId: "someone-else",
          seller: { id: "seller-1", userId: "user-1" },
          images: [{ isPrimary: true }],
          _count: { images: 1 },
        })),
        update: jest.fn(async () => ({ id: "product-1", status: "APPROVED", productCode: "ANAN-1" })),
      },
      sellerNotification: { create: jest.fn(async () => ({})) },
      productReviewItem: { updateMany: jest.fn(async () => ({ count: 0 })) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
      productChangeLog: { create: jest.fn(async () => ({})) },
    });
    await expect(make(tx).review(TOKEN, "product-1", { action: "APPROVE" } as never)).resolves.toMatchObject({
      product: { status: "APPROVED" },
    });
    expect(tx.product.update).toHaveBeenCalled();
    expect(tx.adminAuditLog.create).toHaveBeenCalled();
  });
});
