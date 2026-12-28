import { UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { MediaAssetService } from "./media-asset.service";

/**
 * KI-116 representative media writes: the controller's upfront
 * CATALOG_MANAGE check passes, then the session is revoked before the
 * writing transaction. The in-transaction guard must refuse before any
 * write mock is touched; a live permitted session still writes. The seller
 * variant covers the store-logo direct-upload actor.
 */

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

function liveAdminTx<T extends Record<string, unknown>>(extra: T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "admin-1",
        user: {
          id: "admin-1",
          role: "ADMIN",
          isSuperAdmin: false,
          adminPermissions: [{ permission: ADMIN_PERMISSIONS.CATALOG_MANAGE }],
          sellerProfile: { id: "seller-1", status: "APPROVED", verifiedAt: new Date() },
        },
      })),
    },
    ...extra,
  };
}

const ADMIN_GUARD = { kind: "admin", sessionId: "session-1" } as const;
const SELLER_GUARD = { kind: "seller", sessionId: "session-1" } as const;
const REGISTER_INPUT = {
  storageKey: "media/test.jpg",
  contentType: "image/jpeg",
  sizeBytes: 1024,
  fileName: "test.jpg",
};

describe("media write session guards (KI-116)", () => {
  it("admin register refuses a revoked session, creates nothing", async () => {
    const tx = revokedTx({ mediaAsset: { create: jest.fn(async () => ({})) } });
    const prisma = { $transaction: txRunner(tx) };
    const service = new MediaAssetService(prisma as never, {} as never, {} as never);
    await expect(service.registerAsset(REGISTER_INPUT, ADMIN_GUARD)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.mediaAsset.create).not.toHaveBeenCalled();
  });

  it("admin register allowed path still creates", async () => {
    const tx = liveAdminTx({
      mediaAsset: { create: jest.fn(async () => ({ id: "asset-1" })) },
    });
    const prisma = { $transaction: txRunner(tx) };
    const service = new MediaAssetService(prisma as never, {} as never, {} as never);
    await expect(service.registerAsset(REGISTER_INPUT, ADMIN_GUARD)).resolves.toMatchObject({
      id: "asset-1",
    });
    expect(tx.mediaAsset.create).toHaveBeenCalled();
  });

  it("admin archive refuses a revoked session, updates nothing", async () => {
    const tx = revokedTx({ mediaAsset: { update: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      mediaAsset: { findUnique: jest.fn(async () => ({ id: "asset-1", status: "ACTIVE" })) },
    };
    const service = new MediaAssetService(prisma as never, {} as never, {} as never);
    await expect(service.archive("asset-1", ADMIN_GUARD)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.mediaAsset.update).not.toHaveBeenCalled();
  });

  it("seller register (store upload actor) refuses a revoked/suspended seller", async () => {
    const tx = revokedTx({ mediaAsset: { create: jest.fn(async () => ({})) } });
    const prisma = { $transaction: txRunner(tx) };
    const service = new MediaAssetService(prisma as never, {} as never, {} as never);
    await expect(service.registerAsset(REGISTER_INPUT, SELLER_GUARD)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.mediaAsset.create).not.toHaveBeenCalled();
  });

  it("seller register allowed path still creates", async () => {
    const tx = liveAdminTx({
      mediaAsset: { create: jest.fn(async () => ({ id: "asset-2" })) },
    });
    const prisma = { $transaction: txRunner(tx) };
    const service = new MediaAssetService(prisma as never, {} as never, {} as never);
    await expect(service.registerAsset(REGISTER_INPUT, SELLER_GUARD)).resolves.toMatchObject({
      id: "asset-2",
    });
    expect(tx.mediaAsset.create).toHaveBeenCalled();
  });

  it("track-usage refuses a revoked session, upserts nothing", async () => {
    const tx = revokedTx({ mediaUsage: { upsert: jest.fn(async () => ({})) } });
    const prisma = { $transaction: txRunner(tx) };
    const service = new MediaAssetService(prisma as never, {} as never, {} as never);
    await expect(
      service.trackUsage("asset-1", "PRODUCT", "product-1", "image", ADMIN_GUARD),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.mediaUsage.upsert).not.toHaveBeenCalled();
  });
});
