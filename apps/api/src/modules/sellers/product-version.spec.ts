import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { SellerProductsService } from "./seller-products.service";
import { AdminProductsService } from "./admin-products.service";

const SELLER_A = `Bearer ${"a".repeat(40)}`;
const SELLER_B = `Bearer ${"b".repeat(40)}`;

function pick(row: Record<string, unknown>, select: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (key === "actor" || key === "images" || key === "variants" || key === "category" || key === "seller" || key === "_count") continue;
    if (enabled) out[key] = row[key];
  }
  return out;
}

function matches(row: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
  for (const key of Object.keys(where)) {
    const cond = where[key];
    if (cond === undefined) continue;
    const value = row[key];
    if (cond === null) {
      if (value !== null && value !== undefined) return false;
      continue;
    }
    if (typeof cond === "object" && !(cond instanceof Date) && !(cond instanceof Uint8Array)) {
      const filter = cond as Record<string, unknown>;
      if ("in" in filter && !(filter.in as unknown[]).includes(value)) return false;
      if ("not" in filter && value === filter.not) return false;
      if ("not" in filter && typeof filter.not === "object" && filter.not !== null) {
        const nested = filter.not as Record<string, unknown>;
        if ("in" in nested && (nested.in as unknown[]).includes(value)) return false;
      }
      if ("equals" in filter) {
        const expected = String(filter.equals);
        const actual = String(value ?? "");
        const equal = filter.mode === "insensitive" ? actual.toLowerCase() === expected.toLowerCase() : actual === expected;
        if (!equal) return false;
      }
      continue;
    }
    if (value !== cond) return false;
  }
  return true;
}

function makeFake() {
  const sellers: Record<string, unknown>[] = [
    { id: "seller_1", userId: "user_1", status: "APPROVED", storeName: "Store One", storeSlug: "store-one" },
    { id: "seller_2", userId: "user_2", status: "APPROVED", storeName: "Store Two", storeSlug: "store-two" },
  ];
  const sessions = new Map<string, { id: string; userId: string; seller: Record<string, unknown> }>();
  const hash = (token: string) => createHash("sha256").update(token).digest("hex");
  sessions.set(hash("a".repeat(40)), { id: "sess_a", userId: "user_1", seller: sellers[0] });
  sessions.set(hash("b".repeat(40)), { id: "sess_b", userId: "user_2", seller: sellers[1] });

  const categories = [
    { id: "mother_1", parentId: null, isActive: true, archivedAt: null, nameEn: "Fashion", nameBn: null, slug: "fashion" },
    { id: "mid_1", parentId: "mother_1", isActive: true, archivedAt: null, nameEn: "Men", nameBn: null, slug: "men" },
    { id: "sub_1", parentId: "mid_1", isActive: true, archivedAt: null, nameEn: "Panjabi", nameBn: null, slug: "panjabi" },
    { id: "sub_old", parentId: "mid_1", isActive: false, archivedAt: null, nameEn: "Old", nameBn: null, slug: "old" },
  ];
  const categoryAttributes = [
    { id: "attr_1", categoryId: "sub_1", labelEn: "Fabric", type: "TEXT", isRequired: false, options: [] },
  ];
  const products: Record<string, any>[] = [];
  const variants: Record<string, any>[] = [];
  const attributeValues: Array<{ productId: string; attributeId: string; value: string }> = [];
  const changeLogs: Record<string, unknown>[] = [];
  const versions: Record<string, any>[] = [];
  const audits: Record<string, unknown>[] = [];
  const images: Array<{ productId: string; altText: string; isPrimary?: boolean; colorName?: string | null; [key: string]: unknown }> = [];
  const stagedUploads: Array<{ id: string; ownerUserId: string; scope: string; token: string; storageKey: string; altText: string; colorName?: string | null; isPrimary?: boolean; sortOrder?: number; [key: string]: unknown }> = [];
  const orderCounts = new Map<string, number>();
  let seq = 0;

  const categoryById = (id: string) => categories.find((category) => category.id === id);

  function viewProduct(row: Record<string, any>, select: Record<string, unknown>) {
    const out: Record<string, any> = {};
    for (const [key, enabled] of Object.entries(select)) {
      if (!enabled) continue;
      if (key === "category") out.category = categoryById(row.categoryId) ?? null;
      else if (key === "images") {
        out.images = images.filter((image) => image.productId === row.id).map((image, index) => ({
          id: image.id ?? `img_${index}`,
          storageKey: image.storageKey ?? `products/${row.id}/${index}.jpg`,
          altText: image.altText,
          status: "APPROVED",
          isPrimary: image.isPrimary ?? index === 0,
          colorName: image.colorName ?? null,
          rejectionReason: null,
        }));
      } else if (key === "variants") out.variants = variants.filter((variant) => variant.productId === row.id);
      else if (key === "_count") {
        out._count = {
          images: images.filter((image) => image.productId === row.id).length,
          reviews: 0,
          variants: variants.filter((variant) => variant.productId === row.id).length,
        };
      } else if (key === "seller") {
        const seller = sellers.find((item) => item.id === row.sellerId);
        out.seller = seller ? { id: seller.id, userId: seller.userId, storeName: seller.storeName, storeSlug: seller.storeSlug } : null;
      } else out[key] = row[key];
    }
    return out;
  }

  function normalizeData(data: Record<string, any>) {
    const next: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (key === "variants" || key === "category") continue;
      next[key] = value === Prisma.JsonNull || value === Prisma.DbNull ? null : value;
    }
    if (data.category?.connect?.id) next.categoryId = data.category.connect.id;
    return next;
  }

  function selectVariant(row: Record<string, any>, select?: Record<string, unknown>) {
    if (!select) return { ...row };
    const out: Record<string, unknown> = pick(row, select);
    if ("_count" in select) out._count = { orderItems: orderCounts.get(row.id) ?? 0 };
    return out;
  }

  const prisma: any = {
    sellerProfile: {
      findFirst: async ({ where, select }: any) => {
        const row = sellers.find((seller) => seller.id === where.id && seller.status === where.status);
        if (!row) return null;
        return select ? pick(row, select) : { ...row };
      },
    },
    $queryRaw: async () => [],
    $executeRaw: async () => 1,
    $transaction: async (arg: any) => (Array.isArray(arg) ? Promise.all(arg) : arg(prisma)),
    customerSession: {
      findFirst: async ({ where }: any) => {
        // In-transaction guard lookup by session id: seller sessions stay
        // approved; the Admin session keeps CATALOG_MANAGE.
        if (where.id) {
          if (where.id === "sess_admin") {
            return {
              id: "sess_admin",
              userId: "admin_1",
              user: {
                id: "admin_1",
                role: "ADMIN",
                isSuperAdmin: false,
                adminPermissions: [{ permission: "catalog:manage" }],
                sellerProfile: null,
              },
            };
          }
          const session = [...sessions.values()].find((row) => row.id === where.id);
          if (!session) return null;
          return {
            id: session.id,
            userId: session.userId,
            user: { sellerProfile: { ...session.seller, verifiedAt: null } },
          };
        }
        const session = sessions.get(where.tokenHash);
        if (!session) return null;
        return { id: session.id, userId: session.userId, user: { sellerProfile: session.seller } };
      },
      updateMany: async () => ({ count: 1 }),
    },
    category: {
      findFirst: async ({ where }: any) => {
        const row = categories.find((category) => matches(category as unknown as Record<string, unknown>, where));
        return row ? { ...row } : null;
      },
    },
    categoryAttribute: {
      findMany: async ({ where, select }: any) => {
        const rows = categoryAttributes.filter((attribute) => matches(attribute as unknown as Record<string, unknown>, where ?? {}));
        return rows.map((row) => (select ? pick(row as unknown as Record<string, unknown>, select) : { ...row }));
      },
    },
    product: {
      findUnique: async ({ where, select }: any) => {
        const row = products.find(
          (product) =>
            (where.id !== undefined && product.id === where.id) ||
            (where.productCode !== undefined && product.productCode === where.productCode) ||
            (where.slug !== undefined && product.slug === where.slug),
        );
        if (!row) return null;
        return select ? viewProduct(row, select) : row;
      },
      findFirst: async ({ where, select }: any) => {
        const row = products.find((product) => matches(product, where));
        if (!row) return null;
        return select ? viewProduct(row, select) : row;
      },
      findMany: async ({ where, select, take }: any) => {
        const rows = products
          .filter((product) => matches(product, where ?? {}))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, take ?? 100);
        return rows.map((row) => (select ? viewProduct(row, select) : { ...row }));
      },
      create: async ({ data, select }: any) => {
        const now = new Date();
        const { variants: variantData, ...rest } = data;
        const row: Record<string, any> = {
          id: `prod_${++seq}`,
          sellerId: "",
          categoryId: "",
          productCode: "",
          nameEn: "",
          nameBn: null,
          slug: "",
          brand: null,
          shortDescriptionEn: null,
          shortDescriptionBn: null,
          descriptionEn: null,
          descriptionBn: null,
          tags: [],
          searchKeywords: null,
          productType: "PHYSICAL",
          visibility: "PUBLIC",
          pricePaisa: 0n,
          compareAtPricePaisa: null,
          costPricePaisa: null,
          stockOnHand: 0,
          lowStockAlert: 5,
          trackInventory: true,
          warehouse: null,
          weightGrams: null,
          lengthMm: null,
          widthMm: null,
          heightMm: null,
          shippingClass: null,
          manufacturer: null,
          countryOfOrigin: "Bangladesh",
          warrantyDays: null,
          returnDays: null,
          returnEligible: true,
          videoUrl: null,
          seoTitle: null,
          seoDescription: null,
          attributes: null,
          sizeChart: null,
          status: "DRAFT",
          reviewNotes: null,
          reviewedAt: null,
          publishedAt: null,
          createdAt: now,
          updatedAt: now,
          ...normalizeData(rest),
        };
        products.push(row);
        if (variantData?.create) {
          for (const item of variantData.create) {
            variants.push({ id: `var_${++seq}`, productId: row.id, ...item, createdAt: now, updatedAt: now });
          }
        }
        return select ? viewProduct(row, select) : { ...row };
      },
      update: async ({ where, data, select }: any) => {
        const row = products.find((product) => product.id === where.id);
        if (!row) throw new Error("Product not found");
        Object.assign(row, normalizeData(data), { updatedAt: new Date() });
        return select ? viewProduct(row, select) : { ...row };
      },
    },
    productImage: {
      count: async ({ where }: any) => images.filter((image) => image.productId === where.productId).length,
      create: async ({ data }: any) => {
        const row = { id: `img_${images.length + 1}`, ...data };
        images.push(row);
        return { ...row };
      },
    },
    productMediaUpload: {
      findMany: async ({ where, select }: any) =>
        stagedUploads
          .filter((row) => matches(row, where ?? {}))
          .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
          .map((row) => (select ? pick(row, select) : { ...row })),
      deleteMany: async ({ where }: any) => {
        const ids = new Set(where?.id?.in ?? []);
        let count = 0;
        for (let index = stagedUploads.length - 1; index >= 0; index -= 1) {
          if (ids.has(stagedUploads[index].id)) {
            stagedUploads.splice(index, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
    productVariant: {
      findUnique: async ({ where, select }: any) => {
        const row = variants.find(
          (variant) => (where.sku !== undefined && variant.sku === where.sku) || (where.barcode !== undefined && variant.barcode === where.barcode),
        );
        if (!row) return null;
        return select ? selectVariant(row, select) : { ...row };
      },
      findMany: async ({ where, select }: any) => variants.filter((variant) => matches(variant, where ?? {})).map((row) => selectVariant(row, select)),
      update: async ({ where, data }: any) => {
        const row = variants.find((variant) => variant.id === where.id);
        if (!row) throw new Error("Variant not found");
        Object.assign(row, data);
        return { ...row };
      },
      create: async ({ data }: any) => {
        const row = { id: `var_${++seq}`, ...data };
        variants.push(row);
        return { ...row };
      },
      deleteMany: async ({ where }: any) => {
        const ids = new Set(where.id?.in ?? []);
        for (let index = variants.length - 1; index >= 0; index -= 1) {
          if (ids.has(variants[index].id)) variants.splice(index, 1);
        }
        return { count: ids.size };
      },
    },
    productAttributeValue: {
      findMany: async ({ where, select }: any) => attributeValues
        .filter((row) => matches(row as unknown as Record<string, unknown>, where ?? {}))
        .map((row) => (select ? pick(row as unknown as Record<string, unknown>, select) : { ...row })),
      deleteMany: async ({ where }: any) => {
        for (let index = attributeValues.length - 1; index >= 0; index -= 1) {
          if (attributeValues[index].productId === where.productId) attributeValues.splice(index, 1);
        }
        return { count: 1 };
      },
      createMany: async ({ data }: any) => {
        attributeValues.push(...data);
        return { count: data.length };
      },
    },
    productChangeLog: {
      create: async ({ data }: any) => {
        changeLogs.push(data);
        return data;
      },
    },
    productReviewItem: {
      findMany: async ({ where, select }: any) => [],
      createMany: async ({ data }: any) => ({ count: data?.length ?? 0 }),
      updateMany: async ({ where, data }: any) => ({ count: 0 }),
    },
    productVersion: {
      findFirst: async ({ where, orderBy, select }: any) => {
        const rows = versions.filter((version) => matches(version, where ?? {}));
        if (orderBy?.version === "desc") rows.sort((a, b) => b.version - a.version);
        if (!rows[0]) return null;
        return select ? pick(rows[0], select) : rows[0];
      },
      findMany: async ({ where, orderBy, select }: any) => {
        const rows = versions.filter((version) => matches(version, where ?? {}));
        if (orderBy?.version === "desc") rows.sort((a, b) => b.version - a.version);
        return rows.map((row) => {
          const out: Record<string, unknown> = select ? pick(row, select) : { ...row };
          if (select?.actor) out.actor = row.actorUserId ? { id: row.actorUserId, email: `${row.actorUserId}@anan.test` } : null;
          return out;
        });
      },
      create: async ({ data }: any) => {
        const row = { id: `pver_${++seq}`, changed: null, createdAt: new Date(), ...data };
        versions.push(row);
        return { ...row };
      },
      deleteMany: async ({ where }: any) => {
        for (let index = versions.length - 1; index >= 0; index -= 1) {
          if (versions[index].productId === where.productId) versions.splice(index, 1);
        }
        return { count: 1 };
      },
    },
    adminAuditLog: {
      create: async ({ data }: any) => {
        audits.push(data);
        return data;
      },
    },
  };

  return { prisma, products, variants, versions, changeLogs, audits, images, stagedUploads, orderCounts };
}

function makeService(accessOverride?: { require: () => Promise<{ id: string }> }) {
  const fake = makeFake();
  const products = new SellerProductsService(fake.prisma);
  const access = accessOverride ?? { require: async () => ({ id: "admin_1", sessionId: "sess_admin" }) };
  const admin = new AdminProductsService(fake.prisma, products, access as any);
  return { ...fake, products, admin };
}

const baseInput = {
  nameEn: "Cotton Panjabi",
  categoryId: "sub_1",
  pricePaisa: 120_000,
  seoTitle: "Cotton Panjabi",
  shortDescriptionEn: "A breathable handloom cotton panjabi for everyday wear, made in Bangladesh with a soft finish.",
};

describe("Product version history", () => {
  it("records V1 on create and V2 with changed fields on update", async () => {
    const { products, versions } = makeService();
    const created = await products.create(SELLER_A, baseInput as any);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ productId: created.product.id, version: 1, action: "CREATED", actorRole: "SELLER", actorUserId: "user_1" });
    expect(versions[0].snapshot).toMatchObject({ nameEn: "Cotton Panjabi", pricePaisa: "120000", status: "DRAFT" });

    await products.update(SELLER_A, created.product.id, { nameEn: "Premium Cotton Panjabi", pricePaisa: 150_000 } as any);
    expect(versions.map((row) => row.version)).toEqual([1, 2]);
    expect(versions[1].action).toBe("UPDATED");
    expect(versions[1].changed).toEqual({
      nameEn: { from: "Cotton Panjabi", to: "Premium Cotton Panjabi" },
      pricePaisa: { from: "120000", to: "150000" },
    });
  });

  it("lists versions newest first with the actor and refuses another seller", async () => {
    const { products } = makeService();
    const created = await products.create(SELLER_A, baseInput as any);
    await products.update(SELLER_A, created.product.id, { nameEn: "Premium Cotton Panjabi" } as any);
    const history = await products.versions(SELLER_A, created.product.id);
    expect(history.versions.map((row: any) => row.version)).toEqual([2, 1]);
    expect((history.versions[0] as any).actor).toEqual({ id: "user_1", email: "user_1@anan.test" });
    await expect(products.versions(SELLER_B, created.product.id)).rejects.toThrow(NotFoundException);
    await expect(products.restoreVersion(SELLER_B, created.product.id, 1)).rejects.toThrow(NotFoundException);
  });

  it("records submit, archive and restore lifecycle versions", async () => {
    const { products, versions, images } = makeService();
    const created = await products.create(SELLER_A, baseInput as any);
    images.push({ productId: created.product.id, altText: "Cotton Panjabi front view" });
    await products.submit(SELLER_A, created.product.id);
    await products.archive(SELLER_A, created.product.id);
    await products.restore(SELLER_A, created.product.id);
    expect(versions.map((row) => row.action)).toEqual(["CREATED", "SUBMITTED", "ARCHIVED", "RESTORED"]);
    expect(versions.map((row) => row.version)).toEqual([1, 2, 3, 4]);
  });

  it("restores content and sends a live listing back for Admin approval", async () => {
    const { products, versions, prisma } = makeService();
    const created = await products.create(SELLER_A, baseInput as any);
    await products.update(SELLER_A, created.product.id, { nameEn: "Premium Cotton Panjabi", pricePaisa: 150_000 } as any);
    // Mark the edited listing live on this instance to test the seller rule.
    const productRow = (await prisma.product.findUnique({ where: { id: created.product.id } })) as any;
    productRow.status = "APPROVED";
    productRow.publishedAt = new Date();

    const result = await products.restoreVersion(SELLER_A, created.product.id, 1);
    const restored = result.product as any;
    expect(restored.nameEn).toBe("Cotton Panjabi");
    expect(restored.pricePaisa).toBe("120000");
    expect(restored.status).toBe("PENDING_APPROVAL");
    expect(result.message).toContain("V1");
    expect(versions.at(-1)).toMatchObject({ action: "RESTORED", version: 3 });
  });

  it("keeps current stock for an existing variant and refuses a removed ordered variant", async () => {
    const { products, variants, orderCounts } = makeService();
    const created = await products.create(SELLER_A, {
      ...baseInput,
      variants: [
        { colorName: "Navy", colorHex: "#1F3A5F", size: "M", stockOnHand: 4 },
        { colorName: "Navy", colorHex: "#1F3A5F", size: "L", stockOnHand: 6 },
      ],
    } as any);
    const first = await products.get(SELLER_A, created.product.id);
    const v1 = (first.product as any).variants;
    await products.update(SELLER_A, created.product.id, {
      variants: [
        { colorName: "Navy", colorHex: "#1F3A5F", size: "M", sku: v1[0].sku, barcode: v1[0].barcode, stockOnHand: 2 },
        { colorName: "Navy", colorHex: "#1F3A5F", size: "S", sku: v1[1].sku, barcode: v1[1].barcode, stockOnHand: 5 },
      ],
    } as any);
    const large = variants.find((variant) => variant.size === "L");
    if (large) orderCounts.set(large.id, 1);
    const blocked = variants.find((variant) => variant.size === "S");
    // Give the removed "S" variant an order line so the restore must refuse.
    if (blocked) orderCounts.set(blocked.id, 1);
    await expect(products.restoreVersion(SELLER_A, created.product.id, 1)).rejects.toThrow(/customer orders/i);

    for (const variant of variants) orderCounts.set(variant.id, 0);
    const result = await products.restoreVersion(SELLER_A, created.product.id, 1);
    const restored = result.product as any;
    expect(restored.variants.map((variant: any) => variant.size).sort()).toEqual(["L", "M"]);
    const medium = restored.variants.find((variant: any) => variant.size === "M");
    expect(medium.stockOnHand).toBe(2);
  });

  it("refuses invalid versions, unknown versions, archived or suspended listings and corrupted snapshots", async () => {
    const { products, versions, prisma } = makeService();
    const created = await products.create(SELLER_A, baseInput as any);
    await expect(products.restoreVersion(SELLER_A, created.product.id, 0)).rejects.toThrow(ConflictException);
    await expect(products.restoreVersion(SELLER_A, created.product.id, 1.5)).rejects.toThrow(ConflictException);
    await expect(products.restoreVersion(SELLER_A, created.product.id, 99)).rejects.toThrow(NotFoundException);

    const productRow = (await prisma.product.findUnique({ where: { id: created.product.id } })) as any;
    productRow.status = "SUSPENDED";
    await expect(products.restoreVersion(SELLER_A, created.product.id, 1)).rejects.toThrow(/suspended/i);
    productRow.status = "ARCHIVED";
    await expect(products.restoreVersion(SELLER_A, created.product.id, 1)).rejects.toThrow(/archived/i);
    productRow.status = "DRAFT";

    versions.push({
      id: "pver_bad",
      productId: created.product.id,
      version: 90,
      action: "UPDATED",
      actorRole: "SELLER",
      actorUserId: "user_1",
      snapshot: { ...versions[0].snapshot, nameEn: "X" },
      changed: null,
      createdAt: new Date(),
    });
    versions.push({
      id: "pver_bad_price",
      productId: created.product.id,
      version: 91,
      action: "UPDATED",
      actorRole: "SELLER",
      actorUserId: "user_1",
      snapshot: { ...versions[0].snapshot, pricePaisa: "abc" },
      changed: null,
      createdAt: new Date(),
    });
    await expect(products.restoreVersion(SELLER_A, created.product.id, 90)).rejects.toThrow(ConflictException);
    await expect(products.restoreVersion(SELLER_A, created.product.id, 91)).rejects.toThrow(ConflictException);
  });

  it("refuses a restore when the old category is inactive", async () => {
    const { products, prisma } = makeService();
    const created = await products.create(SELLER_A, baseInput as any);
    await products.update(SELLER_A, created.product.id, { categoryId: "sub_1", nameEn: "Renamed Panjabi" } as any);
    const category = (await prisma.category.findFirst({ where: { id: "sub_1" } })) as any;
    // Restore snapshot points at sub_old, which is inactive.
    const versions = (products as any).prisma.productVersion;
    const stored = await versions.findFirst({ where: { productId: created.product.id, version: 1 } });
    stored.snapshot = { ...stored.snapshot, categoryId: "sub_old" };
    await expect(products.restoreVersion(SELLER_A, created.product.id, 1)).rejects.toThrow(/subcategory/i);
    void category;
  });

  it("enforces the admin CATALOG_MANAGE permission and records admin review versions", async () => {
    const denied = makeService({
      require: async () => {
        throw new ForbiddenException("This action needs the CATALOG_MANAGE permission.");
      },
    });
    const created = await denied.products.create(SELLER_A, baseInput as any);
    await expect(denied.admin.versions(SELLER_A, created.product.id)).rejects.toThrow(ForbiddenException);
    await expect(denied.admin.restoreVersion(SELLER_A, created.product.id, 1)).rejects.toThrow(ForbiddenException);

    const allowed = makeService();
    const product = await allowed.products.create(SELLER_A, baseInput as any);
    allowed.images.push({ productId: product.product.id, altText: "Panjabi front" });
    await allowed.products.update(SELLER_A, product.product.id, { nameEn: "Premium Cotton Panjabi" } as any);
    await allowed.products.submit(SELLER_A, product.product.id);
    await allowed.admin.review(SELLER_A, product.product.id, { action: "APPROVE" } as any);
    expect(allowed.versions.map((row) => row.action)).toEqual(["CREATED", "UPDATED", "SUBMITTED", "ADMIN_APPROVE"]);
    expect(allowed.versions.at(-1)).toMatchObject({ actorRole: "ADMIN", actorUserId: "admin_1" });

    const history = await allowed.admin.versions(SELLER_A, product.product.id);
    expect(history.versions.length).toBe(4);
    const result = await allowed.admin.restoreVersion(SELLER_A, product.product.id, 1);
    expect((result.product as any).nameEn).toBe("Cotton Panjabi");
    expect((result.product as any).status).toBe("APPROVED");
    expect(allowed.audits.some((entry) => entry.action === "PRODUCT_VERSION_RESTORED")).toBe(true);
  });
});

describe("Product Studio media and duplicate detection", () => {
  it("finds same-seller duplicate names case-insensitively and ignores self, other sellers and archived rows", async () => {
    const { products } = makeService();
    const first = await products.create(SELLER_A, baseInput as any);
    await products.create(SELLER_B, baseInput as any);
    await products.create(SELLER_A, { ...baseInput, nameEn: "Denim Jacket" } as any);

    const found = await products.findDuplicates(SELLER_A, { name: "  cotton PANJABI  " });
    expect(found.duplicates.map((row) => row.id)).toEqual([first.product.id]);

    const excluded = await products.findDuplicates(SELLER_A, { name: "Cotton Panjabi", excludeId: first.product.id });
    expect(excluded.duplicates).toEqual([]);

    await products.archive(SELLER_A, first.product.id);
    const archived = await products.findDuplicates(SELLER_A, { name: "Cotton Panjabi" });
    expect(archived.duplicates).toEqual([]);
  });

  it("re-checks duplicates on create, update and submit without blocking the save", async () => {
    const { products, images } = makeService();
    const first = await products.create(SELLER_A, baseInput as any);
    expect(first.duplicateWarning).toBeNull();

    // Another seller's identical listing must not warn this seller.
    const otherSeller = await products.create(SELLER_B, { ...baseInput, nameEn: "Leather Wallet" } as any);
    expect(otherSeller.duplicateWarning).toBeNull();

    const nearDuplicate = await products.create(SELLER_A, { ...baseInput, nameEn: "Cotton Panjabi Eid Edition" } as any);
    expect(nearDuplicate.product.status).toBe("DRAFT");
    expect(nearDuplicate.duplicateWarning?.nameEn).toBe("Cotton Panjabi Eid Edition");
    expect(nearDuplicate.duplicateWarning?.message).toMatch(/possible duplicate/i);
    expect(nearDuplicate.duplicateWarning?.duplicates.map((row) => row.id)).toEqual([first.product.id]);

    const renamed = await products.update(SELLER_A, nearDuplicate.product.id, { nameEn: "Denim Jacket" } as any);
    expect(renamed.duplicateWarning).toBeNull();
    const renamedBack = await products.update(SELLER_A, nearDuplicate.product.id, { nameEn: "Cotton Panjabi" } as any);
    expect(renamedBack.duplicateWarning?.duplicates.map((row) => row.id)).toEqual([first.product.id]);

    images.push({ productId: nearDuplicate.product.id, altText: "Cotton Panjabi front view" });
    const submitted = await products.submit(SELLER_A, nearDuplicate.product.id);
    expect(submitted.product.status).toBe("PENDING_APPROVAL");
    expect(submitted.duplicateWarning?.duplicates.map((row) => row.id)).toEqual([first.product.id]);
  });

  it("moves pre-draft Media Studio uploads onto the new draft with one default and canonical colours", async () => {
    const { products, stagedUploads, images } = makeService();
    stagedUploads.push(
      { id: "stage_1", ownerUserId: "user_1", scope: "SELLER", token: "mediaworkspace1", storageKey: "products/staging/user_1/a.jpg", altText: "Front", colorName: "navy", isPrimary: true, sortOrder: 0 },
      { id: "stage_2", ownerUserId: "user_1", scope: "SELLER", token: "mediaworkspace1", storageKey: "products/staging/user_1/b.jpg", altText: "Back", colorName: "Purple", isPrimary: false, sortOrder: 1 },
      { id: "stage_other", ownerUserId: "user_2", scope: "SELLER", token: "mediaworkspace1", storageKey: "products/staging/user_2/c.jpg", altText: "Other", colorName: null, isPrimary: true, sortOrder: 0 },
    );
    const created = await products.create(SELLER_A, {
      ...baseInput,
      mediaToken: "mediaworkspace1",
      variants: [{ colorName: "Navy", colorHex: "#1F3A5F", size: "M", stockOnHand: 4 }],
    } as any);
    const attached = images.filter((image) => image.productId === created.product.id);
    expect(attached).toHaveLength(2);
    expect(attached.filter((image) => image.isPrimary)).toHaveLength(1);
    expect(attached.find((image) => image.altText === "Front")?.colorName).toBe("Navy");
    expect(attached.find((image) => image.altText === "Back")?.colorName).toBeNull();
    expect(stagedUploads.map((row) => row.id)).toEqual(["stage_other"]);
  });

  it("blocks seller submit and Admin approval until a default picture is set", async () => {
    const { products, admin, prisma, images } = makeService();
    const created = await products.create(SELLER_A, baseInput as any);
    images.push({ productId: created.product.id, altText: "Front", isPrimary: false });
    await expect(products.submit(SELLER_A, created.product.id)).rejects.toThrow(/default product picture/i);
    await prisma.product.update({ where: { id: created.product.id }, data: { status: "PENDING_APPROVAL" } });
    await expect(admin.review(SELLER_A, created.product.id, { action: "APPROVE" } as any)).rejects.toThrow(/default picture/i);
  });
});
