import { UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { CategoriesService } from "./categories.service";

/**
 * Batch-4: category writes re-check the Admin session inside the writing
 * transaction. The upfront check passes, then the revoke lands, so the
 * in-transaction guard must refuse before any write mock is touched.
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
          adminPermissions: [{ permission: ADMIN_PERMISSIONS.CATALOG_MANAGE }],
        },
      })),
    },
    ...extra,
  };
}

function makeService(tx: unknown) {
  const prisma = {
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    category: {
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => null),
    },
  };
  const access = { require: jest.fn(async () => ({ id: "admin-1", sessionId: "session-1" })) };
  return new CategoriesService(prisma as never, access as never);
}

describe("category writes refuse a session revoked after the upfront check", () => {
  it("create writes nothing when revoked", async () => {
    const tx = revokedTx({
      category: { create: jest.fn(async () => ({ id: "cat-1", nameEn: "Fashion" })) },
      categoryAuditLog: { create: jest.fn(async () => ({})) },
    });
    await expect(makeService(tx).create(TOKEN, { nameEn: "Fashion" } as never)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.category.create).not.toHaveBeenCalled();
    expect(tx.categoryAuditLog.create).not.toHaveBeenCalled();
  });

  it("create allowed path writes the category, audit and version", async () => {
    const created = { id: "cat-1", nameEn: "Fashion", slug: "fashion", parentId: null };
    const tx = liveTx({
      $queryRaw: jest.fn(async () => []),
      category: {
        create: jest.fn(async () => created),
        findUnique: jest.fn(async () => ({ ...created, isActive: true, archivedAt: null, sortOrder: 0 })),
      },
      categoryAuditLog: { create: jest.fn(async () => ({})) },
      categoryVersion: {
        findFirst: jest.fn(async () => null),
        create: jest.fn(async () => ({})),
      },
    });
    await expect(makeService(tx).create(TOKEN, { nameEn: "Fashion" } as never)).resolves.toMatchObject({
      category: { id: "cat-1" },
    });
    expect(tx.category.create).toHaveBeenCalled();
    expect(tx.categoryVersion.create).toHaveBeenCalled();
  });
});
