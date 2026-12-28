import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { CategoriesService } from "./categories.service";

type CategoryRecord = {
  id: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  descriptionEn: string | null;
  descriptionBn: string | null;
  imageUrl: string | null;
  bannerUrl: string | null;
  icon: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  isActive: boolean;
  archivedAt: Date | null;
  parentId: string | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
};

type VersionRecord = {
  id: string;
  categoryId: string | null;
  version: number;
  action: string;
  actorUserId: string | null;
  snapshot: Record<string, unknown>;
  changed: Record<string, unknown> | null;
  createdAt: Date;
};

type AuditRecord = { action: string; categoryId: string | null; actorUserId: string; summary: string };

const ADMIN = `Bearer ${"a".repeat(40)}`;

function pick(row: Record<string, unknown>, select: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (key === "actor") continue;
    if (enabled) out[key] = row[key];
  }
  return out;
}

function matches(row: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
  for (const key of Object.keys(where)) {
    const cond = where[key];
    if (cond === undefined) continue;
    if (key === "OR") {
      if (!(cond as Record<string, unknown>[]).some((item) => matches(row, item))) return false;
      continue;
    }
    const value = row[key];
    if (cond === null) {
      if (value !== null && value !== undefined) return false;
      continue;
    }
    if (cond instanceof Date) {
      if (!(value instanceof Date) || value.getTime() !== cond.getTime()) return false;
      continue;
    }
    if (typeof cond === "object") {
      const filter = cond as Record<string, unknown>;
      if ("equals" in filter) {
        const target = filter.equals;
        const left = typeof value === "string" && filter.mode === "insensitive" ? value.toLowerCase() : value;
        const right = typeof target === "string" && filter.mode === "insensitive" ? target.toLowerCase() : target;
        if (left !== right) return false;
      }
      if ("in" in filter && !(filter.in as unknown[]).includes(value)) return false;
      if ("not" in filter && value === filter.not) return false;
      if ("gt" in filter && !(value instanceof Date && filter.gt instanceof Date ? value.getTime() > filter.gt.getTime() : (value as number) > (filter.gt as number))) return false;
      continue;
    }
    if (value !== cond) return false;
  }
  return true;
}

function makeFake() {
  const categories: CategoryRecord[] = [];
  const versions: VersionRecord[] = [];
  const audits: AuditRecord[] = [];
  const redirects: Array<{ fromSlug: string; toSlug: string; categoryId: string | null }> = [];
  let seq = 0;

  const prisma: any = {
    $queryRaw: async () => [],
    $executeRaw: async () => 1,
    // In-transaction session guard: the Admin session stays live.
    customerSession: {
      findFirst: async () => ({
        id: "sess_admin",
        userId: "admin_1",
        user: {
          id: "admin_1",
          role: "ADMIN",
          isSuperAdmin: false,
          adminPermissions: [{ permission: "catalog:manage" }],
        },
      }),
    },
    $transaction: async (fn: (tx: any) => Promise<unknown>) => fn(prisma),
    category: {
      findUnique: async ({ where, select }: any) => {
        const row = categories.find((category) => category.id === where.id);
        if (!row) return null;
        return select ? pick(row as unknown as Record<string, unknown>, select) : { ...row };
      },
      findFirst: async ({ where }: any) => {
        const row = categories.find((category) => matches(category as unknown as Record<string, unknown>, where));
        return row ? { ...row } : null;
      },
      findMany: async ({ where, select }: any = {}) =>
        categories
          .filter((category) => matches(category as unknown as Record<string, unknown>, where ?? {}))
          .map((category) => (select ? pick(category as unknown as Record<string, unknown>, select) : { ...category })),
      create: async ({ data, select }: any) => {
        const now = new Date();
        const row: CategoryRecord = {
          id: `cat_${++seq}`,
          nameEn: "",
          nameBn: null,
          slug: "",
          descriptionEn: null,
          descriptionBn: null,
          imageUrl: null,
          bannerUrl: null,
          icon: null,
          seoTitle: null,
          seoDescription: null,
          isActive: true,
          archivedAt: null,
          parentId: null,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        categories.push(row);
        return select ? pick(row as unknown as Record<string, unknown>, select) : { ...row };
      },
      update: async ({ where, data, select }: any) => {
        const row = categories.find((category) => category.id === where.id);
        if (!row) throw new Error("Category not found");
        Object.assign(row, data, { updatedAt: new Date() });
        return select ? pick(row as unknown as Record<string, unknown>, select) : { ...row };
      },
      updateMany: async ({ where, data }: any) => {
        const rows = categories.filter((category) => matches(category as unknown as Record<string, unknown>, where ?? {}));
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      },
    },
    categoryVersion: {
      findFirst: async ({ where, orderBy }: any) => {
        const rows = versions.filter((version) => matches(version as unknown as Record<string, unknown>, where ?? {}));
        if (orderBy?.version === "desc") rows.sort((a, b) => b.version - a.version);
        return rows[0] ? { ...rows[0] } : null;
      },
      findMany: async ({ where, orderBy, select }: any) => {
        const rows = versions.filter((version) => matches(version as unknown as Record<string, unknown>, where ?? {}));
        if (orderBy?.version === "desc") rows.sort((a, b) => b.version - a.version);
        return rows.map((row) => {
          const out: Record<string, unknown> = select ? pick(row as unknown as Record<string, unknown>, select) : { ...row };
          if (select?.actor) out.actor = row.actorUserId ? { id: row.actorUserId, email: "admin@anan.test" } : null;
          return out;
        });
      },
      create: async ({ data }: any) => {
        const row: VersionRecord = { id: `ver_${++seq}`, changed: null, createdAt: new Date(), ...data };
        versions.push(row);
        return { ...row };
      },
    },
    categoryAuditLog: {
      create: async ({ data }: any) => {
        audits.push(data);
        return data;
      },
    },
    categoryRedirect: {
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const redirect of redirects) {
          if (redirect.toSlug === where.toSlug) {
            redirect.toSlug = data.toSlug;
            count += 1;
          }
        }
        return { count };
      },
      upsert: async ({ where, update, create }: any) => {
        const found = redirects.find((redirect) => redirect.fromSlug === where.fromSlug);
        if (found) {
          Object.assign(found, update);
          return found;
        }
        redirects.push(create);
        return create;
      },
    },
  };

  return { prisma, categories, versions, audits, redirects };
}

function makeService(accessOverride?: { require: () => Promise<{ id: string }> }) {
  const fake = makeFake();
  const access = accessOverride ?? { require: async () => ({ id: "admin_1", sessionId: "sess_admin" }) };
  const service = new CategoriesService(fake.prisma, access as any);
  return { service, ...fake };
}

function snapshotOf(category: CategoryRecord) {
  return {
    id: category.id,
    nameEn: category.nameEn,
    nameBn: category.nameBn,
    slug: category.slug,
    descriptionEn: category.descriptionEn,
    descriptionBn: category.descriptionBn,
    imageUrl: category.imageUrl,
    bannerUrl: category.bannerUrl,
    icon: category.icon,
    seoTitle: category.seoTitle,
    seoDescription: category.seoDescription,
    isActive: category.isActive,
    archivedAt: category.archivedAt ? category.archivedAt.toISOString() : null,
    parentId: category.parentId,
    sortOrder: category.sortOrder,
  };
}

describe("CategoriesService version history", () => {
  it("records version V1 with a snapshot when a category is created", async () => {
    const { service, versions } = makeService();
    const result = await service.create(ADMIN, { nameEn: "Electronics", nameBn: "ইলেকট্রনিক্স", slug: "electronics" } as any);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ categoryId: result.category.id, version: 1, action: "CREATED", actorUserId: "admin_1" });
    expect(versions[0].snapshot).toMatchObject({ nameEn: "Electronics", slug: "electronics", isActive: true, parentId: null });
  });

  it("records the changed fields and redirects the slug on update", async () => {
    const { service, versions, redirects } = makeService();
    const created = await service.create(ADMIN, { nameEn: "Mobile", slug: "mobile" } as any);
    await service.update(ADMIN, created.category.id, { nameEn: "Mobile & Tablets", slug: "mobile-tablets" } as any);
    expect(versions.map((row) => row.version)).toEqual([1, 2]);
    expect(versions[1].action).toBe("UPDATED");
    expect(versions[1].changed).toEqual({
      nameEn: { from: "Mobile", to: "Mobile & Tablets" },
      slug: { from: "mobile", to: "mobile-tablets" },
    });
    expect(redirects).toContainEqual({ fromSlug: "mobile", toSlug: "mobile-tablets", categoryId: created.category.id });
  });

  it("marks a deactivation and records a version for each hidden child", async () => {
    const { service, versions } = makeService();
    const mother = await service.create(ADMIN, { nameEn: "Electronics", slug: "electronics" } as any);
    const child = await service.create(ADMIN, { nameEn: "Mobiles", slug: "mobiles", parentId: mother.category.id } as any);
    await service.update(ADMIN, mother.category.id, { isActive: false } as any);
    const motherVersions = versions.filter((row) => row.categoryId === mother.category.id);
    const childVersions = versions.filter((row) => row.categoryId === child.category.id);
    expect(motherVersions.at(-1)).toMatchObject({ action: "DEACTIVATED", version: 2 });
    expect(childVersions.at(-1)).toMatchObject({ action: "DEACTIVATED", version: 2 });
  });

  it("lists version history newest first with the actor and refuses a denied caller", async () => {
    const { service } = makeService();
    const created = await service.create(ADMIN, { nameEn: "Electronics", slug: "electronics" } as any);
    await service.update(ADMIN, created.category.id, { nameEn: "Electronics & Gadgets" } as any);
    const history = await service.versions(ADMIN, created.category.id);
    expect(history.versions.map((row: any) => row.version)).toEqual([2, 1]);
    expect((history.versions[0] as any).actor).toEqual({ id: "admin_1", email: "admin@anan.test" });

    const denied = makeService({
      require: async () => {
        throw new ForbiddenException("This action needs the CATALOG_MANAGE permission.");
      },
    });
    await expect(denied.service.versions(ADMIN, created.category.id)).rejects.toThrow(ForbiddenException);
    await expect(denied.service.restoreVersion(ADMIN, created.category.id, 1)).rejects.toThrow(ForbiddenException);
  });

  it("rejects invalid version numbers and unknown versions", async () => {
    const { service } = makeService();
    const created = await service.create(ADMIN, { nameEn: "Electronics", slug: "electronics" } as any);
    await expect(service.restoreVersion(ADMIN, created.category.id, 0)).rejects.toThrow(ConflictException);
    await expect(service.restoreVersion(ADMIN, created.category.id, 1.5)).rejects.toThrow(ConflictException);
    await expect(service.restoreVersion(ADMIN, created.category.id, 99)).rejects.toThrow(NotFoundException);
  });

  it("restores name, slug and visibility and writes an audit entry and new version", async () => {
    const { service, categories, versions, audits, redirects } = makeService();
    const created = await service.create(ADMIN, { nameEn: "Mobile", slug: "mobile" } as any);
    await service.update(ADMIN, created.category.id, { nameEn: "Tablets", slug: "tablets" } as any);
    await service.update(ADMIN, created.category.id, { isActive: false } as any);
    const result = await service.restoreVersion(ADMIN, created.category.id, 1);
    expect(result.message).toContain("V1");
    const row = categories.find((item) => item.id === created.category.id)!;
    expect(row).toMatchObject({ nameEn: "Mobile", slug: "mobile", isActive: true, archivedAt: null });
    expect(redirects).toContainEqual({ fromSlug: "tablets", toSlug: "mobile", categoryId: created.category.id });
    expect(audits.some((entry) => entry.action === "VERSION_RESTORED")).toBe(true);
    const own = versions.filter((item) => item.categoryId === created.category.id);
    expect(own.at(-1)).toMatchObject({ action: "RESTORED", version: 4 });
  });

  it("blocks a restore when the old slug is now used by another category", async () => {
    const { service } = makeService();
    const first = await service.create(ADMIN, { nameEn: "Alpha", slug: "alpha" } as any);
    const second = await service.create(ADMIN, { nameEn: "Beta", slug: "beta" } as any);
    await service.update(ADMIN, first.category.id, { slug: "gamma", nameEn: "Gamma" } as any);
    await service.update(ADMIN, second.category.id, { slug: "alpha", nameEn: "Alpha Two" } as any);
    await expect(service.restoreVersion(ADMIN, first.category.id, 1)).rejects.toThrow(ConflictException);
  });

  it("blocks a restore that would create a circular parent link", async () => {
    const { service, categories, versions } = makeService();
    const mother = await service.create(ADMIN, { nameEn: "Electronics", slug: "electronics" } as any);
    const child = await service.create(ADMIN, { nameEn: "Mobiles", slug: "mobiles", parentId: mother.category.id } as any);
    const motherRow = categories.find((item) => item.id === mother.category.id)!;
    versions.push({
      id: "ver_bad_cycle",
      categoryId: motherRow.id,
      version: 99,
      action: "UPDATED",
      actorUserId: "admin_1",
      snapshot: { ...snapshotOf(motherRow), parentId: child.category.id },
      changed: null,
      createdAt: new Date(),
    });
    await expect(service.restoreVersion(ADMIN, motherRow.id, 99)).rejects.toThrow(/circular/i);
  });

  it("blocks a restore that would push subcategories past the third level", async () => {
    const { service, categories, versions } = makeService();
    const mother = await service.create(ADMIN, { nameEn: "Electronics", slug: "electronics" } as any);
    const mid = await service.create(ADMIN, { nameEn: "Mobiles", slug: "mobiles", parentId: mother.category.id } as any);
    await service.create(ADMIN, { nameEn: "Smartphones", slug: "smartphones", parentId: mid.category.id } as any);
    const direct = await service.create(ADMIN, { nameEn: "Tablets", slug: "tablets", parentId: mother.category.id } as any);
    await service.create(ADMIN, { nameEn: "Android Tablets", slug: "android-tablets", parentId: direct.category.id } as any);
    const directRow = categories.find((item) => item.id === direct.category.id)!;
    versions.push({
      id: "ver_bad_depth",
      categoryId: directRow.id,
      version: 99,
      action: "UPDATED",
      actorUserId: "admin_1",
      snapshot: { ...snapshotOf(directRow), parentId: mid.category.id },
      changed: null,
      createdAt: new Date(),
    });
    await expect(service.restoreVersion(ADMIN, directRow.id, 99)).rejects.toThrow(/third level/i);
  });

  it("restoring an archived snapshot archives the subtree and keeps it inactive", async () => {
    const { service, categories, versions } = makeService();
    const mother = await service.create(ADMIN, { nameEn: "Electronics", slug: "electronics" } as any);
    const child = await service.create(ADMIN, { nameEn: "Mobiles", slug: "mobiles", parentId: mother.category.id } as any);
    const motherRow = categories.find((item) => item.id === mother.category.id)!;
    const archivedAt = new Date("2026-01-01T00:00:00.000Z");
    versions.push({
      id: "ver_archived",
      categoryId: motherRow.id,
      version: 50,
      action: "ARCHIVED",
      actorUserId: "admin_1",
      snapshot: { ...snapshotOf(motherRow), archivedAt: archivedAt.toISOString(), isActive: true },
      changed: null,
      createdAt: new Date(),
    });
    await service.restoreVersion(ADMIN, motherRow.id, 50);
    expect(motherRow.isActive).toBe(false);
    expect(motherRow.archivedAt?.getTime()).toBe(archivedAt.getTime());
    const childRow = categories.find((item) => item.id === child.category.id)!;
    expect(childRow.isActive).toBe(false);
    expect(childRow.archivedAt?.getTime()).toBe(archivedAt.getTime());
    expect(versions.filter((item) => item.categoryId === childRow.id).at(-1)).toMatchObject({ action: "ARCHIVED" });
  });

  it("restoring an inactive snapshot deactivates its children", async () => {
    const { service, categories, versions } = makeService();
    const mother = await service.create(ADMIN, { nameEn: "Electronics", slug: "electronics" } as any);
    const child = await service.create(ADMIN, { nameEn: "Mobiles", slug: "mobiles", parentId: mother.category.id } as any);
    const motherRow = categories.find((item) => item.id === mother.category.id)!;
    versions.push({
      id: "ver_inactive",
      categoryId: motherRow.id,
      version: 60,
      action: "DEACTIVATED",
      actorUserId: "admin_1",
      snapshot: { ...snapshotOf(motherRow), isActive: false },
      changed: null,
      createdAt: new Date(),
    });
    await service.restoreVersion(ADMIN, motherRow.id, 60);
    expect(motherRow.isActive).toBe(false);
    const childRow = categories.find((item) => item.id === child.category.id)!;
    expect(childRow.isActive).toBe(false);
    expect(versions.filter((item) => item.categoryId === childRow.id).at(-1)).toMatchObject({ action: "DEACTIVATED" });
  });

  it("rejects corrupted snapshot values before touching the category", async () => {
    const { service, categories, versions } = makeService();
    const mother = await service.create(ADMIN, { nameEn: "Electronics", slug: "electronics" } as any);
    const row = categories.find((item) => item.id === mother.category.id)!;
    const base = { ...snapshotOf(row) };
    const pushVersion = (id: string, version: number, snapshot: Record<string, unknown>) => {
      versions.push({ id, categoryId: row.id, version, action: "UPDATED", actorUserId: "admin_1", snapshot, changed: null, createdAt: new Date() });
    };
    pushVersion("ver_bad_name", 101, { ...base, nameEn: "X" });
    pushVersion("ver_bad_date", 102, { ...base, archivedAt: "not-a-date" });
    pushVersion("ver_bad_desc", 103, { ...base, descriptionEn: "x".repeat(2001) });
    pushVersion("ver_bad_number", 104, { ...base, sortOrder: "abc" });
    await expect(service.restoreVersion(ADMIN, row.id, 101)).rejects.toThrow(ConflictException);
    await expect(service.restoreVersion(ADMIN, row.id, 102)).rejects.toThrow(ConflictException);
    await expect(service.restoreVersion(ADMIN, row.id, 103)).rejects.toThrow(ConflictException);
    await service.restoreVersion(ADMIN, row.id, 104);
    expect(row.sortOrder).toBe(0);
    expect(row.nameEn).toBe("Electronics");
  });
});
