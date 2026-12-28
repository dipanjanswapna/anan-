import { UnauthorizedException } from "@nestjs/common";
import { CustomerCommerceService } from "./customer-commerce.service";

/**
 * KI-116 cart/wishlist writes: the upfront customer-session check passes,
 * then the session is revoked before the writing transaction. Each write
 * must refuse before any cart/wishlist mock is touched; a live session
 * still writes. Checkout/cancel/return guards are covered elsewhere and
 * are not re-tested here.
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
      findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1" })),
    },
    ...extra,
  };
}

function prismaWith(tx: unknown) {
  return {
    $transaction: txRunner(tx),
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1" })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    product: {
      findFirst: jest.fn(async () => ({
        id: "product-1",
        nameEn: "Saree",
        nameBn: "শাড়ি",
        slug: "saree",
        pricePaisa: 10000n,
        compareAtPricePaisa: null,
        stockOnHand: 5,
        seller: { storeName: "Shop", storeSlug: "shop" },
      })),
    },
  };
}

function service(tx: unknown) {
  return new CustomerCommerceService(prismaWith(tx) as never, {} as never, {} as never);
}

describe("cart/wishlist write session guards (KI-116)", () => {
  it("add cart item refuses a revoked session, writes nothing", async () => {
    const tx = revokedTx({
      product: { findFirst: jest.fn(async () => null) },
      cartItem: { create: jest.fn(async () => ({})), update: jest.fn(async () => ({})) },
    });
    await expect(
      service(tx).addCartItem(TOKEN, "product-1", { quantity: 1 } as never),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.product.findFirst).not.toHaveBeenCalled();
    expect(tx.cartItem.create).not.toHaveBeenCalled();
  });

  it("add cart item allowed path still writes", async () => {
    const tx = liveTx({
      product: {
        findFirst: jest.fn(async () => ({
          stockOnHand: 5,
          _count: { variants: 0 },
          preOrderCampaign: null,
        })),
      },
      cartItem: {
        findFirst: jest.fn(async () => null),
        create: jest.fn(async () => ({ id: "cart-1", quantity: 1 })),
        update: jest.fn(async () => ({})),
      },
    });
    await expect(
      service(tx).addCartItem(TOKEN, "product-1", { quantity: 1 } as never),
    ).resolves.toMatchObject({ message: "Added to your cart." });
    expect(tx.cartItem.create).toHaveBeenCalled();
  });

  it("remove cart item refuses a revoked session, deletes nothing", async () => {
    const tx = revokedTx({
      cartItem: { deleteMany: jest.fn(async () => ({ count: 1 })) },
    });
    await expect(service(tx).removeCartItem(TOKEN, "product-1")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.cartItem.deleteMany).not.toHaveBeenCalled();
  });

  it("add wishlist item refuses a revoked session, writes nothing", async () => {
    const tx = revokedTx({
      wishlistItem: { upsert: jest.fn(async () => ({})) },
    });
    await expect(service(tx).addWishlistItem(TOKEN, "product-1")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.wishlistItem.upsert).not.toHaveBeenCalled();
  });

  it("add wishlist item allowed path still writes", async () => {
    const tx = liveTx({
      wishlistItem: { upsert: jest.fn(async () => ({})) },
    });
    await expect(service(tx).addWishlistItem(TOKEN, "product-1")).resolves.toMatchObject({
      saved: true,
    });
    expect(tx.wishlistItem.upsert).toHaveBeenCalled();
  });

  it("remove wishlist item refuses a revoked session, deletes nothing", async () => {
    const tx = revokedTx({
      wishlistItem: { deleteMany: jest.fn(async () => ({ count: 1 })) },
    });
    await expect(service(tx).removeWishlistItem(TOKEN, "product-1")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.wishlistItem.deleteMany).not.toHaveBeenCalled();
  });

  it("remove wishlist item allowed path still deletes", async () => {
    const tx = liveTx({
      wishlistItem: { deleteMany: jest.fn(async () => ({ count: 1 })) },
    });
    await expect(service(tx).removeWishlistItem(TOKEN, "product-1")).resolves.toMatchObject({
      removed: true,
    });
    expect(tx.wishlistItem.deleteMany).toHaveBeenCalled();
  });
});
