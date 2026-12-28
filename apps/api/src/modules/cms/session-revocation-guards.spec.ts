import { UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { CmsService } from "./cms.service";

/**
 * Batch-4: CMS Admin writes re-check the session inside the writing
 * transaction, and media uploads re-check before the external storage save.
 * The upfront check passes, then the revoke lands.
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
        userId: "admin-1",
        user: {
          id: "admin-1",
          role: "ADMIN",
          isSuperAdmin: false,
          adminPermissions: [{ permission: ADMIN_PERMISSIONS.CONTENT_MANAGE }],
        },
      })),
    },
    ...extra,
  };
}

function makeService(tx: unknown, storage: Record<string, unknown> = {}) {
  const prisma = {
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
  };
  const access = {
    anyOf: jest.fn(async () => ({
      id: "admin-1",
      sessionId: "session-1",
      role: "ADMIN",
      isSuperAdmin: false,
      permissions: [ADMIN_PERMISSIONS.CONTENT_MANAGE],
    })),
  };
  return new CmsService(prisma as never, {} as never, storage as never, access as never);
}

describe("CMS writes refuse a session revoked after the upfront check", () => {
  it("updateSetting writes nothing when revoked; allowed path upserts", async () => {
    const badTx = revokedTx({
      cmsSetting: { upsert: jest.fn(async () => ({})) },
      cmsAuditLog: { create: jest.fn(async () => ({})) },
    });
    await expect(makeService(badTx).updateSetting(TOKEN, "site.seo", { title: "ANAN" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(badTx.cmsSetting.upsert).not.toHaveBeenCalled();

    const goodTx = liveTx({
      cmsSetting: { upsert: jest.fn(async () => ({ key: "site.seo", value: { title: "ANAN" } })) },
      cmsAuditLog: { create: jest.fn(async () => ({})) },
    });
    await expect(makeService(goodTx).updateSetting(TOKEN, "site.seo", { title: "ANAN" })).resolves.toMatchObject({
      key: "site.seo",
    });
    expect(goodTx.cmsSetting.upsert).toHaveBeenCalled();
  });

  it("uploadMedia never reaches storage when revoked before the save", async () => {
    const storage = {
      save: jest.fn(async () => ({ kind: "IMAGE", storageKey: "cms/images/x.jpg", contentType: "image/jpeg", sizeBytes: 3, checksum: "abc" })),
      remove: jest.fn(async () => undefined),
      originalName: jest.fn(() => "x.jpg"),
    };
    const tx = revokedTx({ cmsMediaAsset: { create: jest.fn(async () => ({ id: "asset-1" })) } });
    await expect(
      makeService(tx, storage).uploadMedia(TOKEN, { fileName: "x.jpg", dataUrl: "data:image/jpeg;base64,AAAA" }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(storage.save).not.toHaveBeenCalled();
    expect(tx.cmsMediaAsset.create).not.toHaveBeenCalled();
  });

  it("uploadMedia allowed path saves, then writes the asset row guarded", async () => {
    const storage = {
      save: jest.fn(async () => ({ kind: "IMAGE", storageKey: "cms/images/x.jpg", contentType: "image/jpeg", sizeBytes: 3, checksum: "abc" })),
      remove: jest.fn(async () => undefined),
      originalName: jest.fn(() => "x.jpg"),
    };
    const tx = liveTx({
      cmsMediaAsset: {
        create: jest.fn(async () => ({ id: "asset-1" })),
        update: jest.fn(async () => ({ id: "asset-1", url: "/api/cms/media/asset-1" })),
      },
      cmsAuditLog: { create: jest.fn(async () => ({})) },
    });
    await expect(
      makeService(tx, storage).uploadMedia(TOKEN, { fileName: "x.jpg", dataUrl: "data:image/jpeg;base64,AAAA" }),
    ).resolves.toMatchObject({ id: "asset-1", url: "/api/cms/media/asset-1" });
    expect(storage.save).toHaveBeenCalledTimes(1);
    expect(tx.cmsMediaAsset.create).toHaveBeenCalled();
    expect(storage.remove).not.toHaveBeenCalled();
  });
});
