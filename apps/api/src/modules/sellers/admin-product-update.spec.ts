import { SellerProductsService } from "./seller-products.service";

/**
 * Admin product edit (KI-015 follow-up): the Admin may edit any listing and
 * the status must stay as it is, while a seller content edit on a live listing
 * still pauses it for re-approval. Every Admin edit writes an audit row.
 */

const NOW = new Date("2026-12-15T10:00:00.000Z");

function existingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    status: "APPROVED",
    productCode: "10000001",
    pricePaisa: 100000n,
    compareAtPricePaisa: null,
    costPricePaisa: null,
    nameEn: "Old name",
    nameBn: null,
    categoryId: "cat-1",
    brand: null,
    shortDescriptionEn: null,
    shortDescriptionBn: null,
    descriptionEn: null,
    descriptionBn: null,
    tags: [],
    searchKeywords: null,
    productType: "PHYSICAL",
    visibility: "PUBLIC",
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
    ...overrides,
  };
}

function savedRow(updatedName: string) {
  return {
    id: "p1",
    productCode: "10000001",
    nameEn: updatedName,
    nameBn: null,
    brand: null,
    slug: "old-name",
    shortDescriptionEn: null,
    shortDescriptionBn: null,
    descriptionEn: null,
    descriptionBn: null,
    tags: [],
    searchKeywords: null,
    productType: "PHYSICAL",
    visibility: "PUBLIC",
    pricePaisa: 100000n,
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
    attributeValues: [],
    sizeChart: null,
    status: "APPROVED",
    reviewNotes: null,
    reviewedAt: null,
    publishedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    category: { id: "cat-1", nameEn: "Shirts", nameBn: null, slug: "shirts" },
    images: [],
    variants: [],
    _count: { images: 0, reviews: 0 },
  };
}

function harness(options: { role: "ADMIN" | "SELLER" }) {
  const existing = existingRow();
  const updateData: Array<Record<string, unknown>> = [];
  const changeLogs: Array<Record<string, unknown>> = [];
  const adminAudits: Array<Record<string, unknown>> = [];
  const tx = {
    productVariant: { findMany: jest.fn(async () => []), update: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
    productAttributeValue: { deleteMany: jest.fn(), createMany: jest.fn() },
    productChangeLog: { create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => { changeLogs.push(data); return data; }) },
    adminAuditLog: { create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => { adminAudits.push(data); return data; }) },
    product: {
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        updateData.push(data);
        return savedRow(String(data.nameEn ?? "Old name"));
      }),
    },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "sess-1",
        userId: "user-1",
        user: { sellerProfile: { id: "seller-1", storeName: "Store", storeSlug: "store" } },
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    product: {
      findUnique: jest.fn(async () => existing),
      findFirst: jest.fn(async () => existing),
      update: jest.fn(),
    },
    $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  const service = new SellerProductsService(prisma as never);
  return { service, updateData, changeLogs, adminAudits };
}

describe("Admin product edit", () => {
  it("keeps a live listing APPROVED and writes Admin change + audit rows", async () => {
    const { service, updateData, changeLogs, adminAudits } = harness({ role: "ADMIN" });

    const result = await service.updateOnBehalfOf("p1", "admin-1", { nameEn: "New name" });

    expect(result.message).toBe("Listing updated by ANAN Admin.");
    expect(result.product.nameEn).toBe("New name");
    expect(updateData[0]).toMatchObject({ nameEn: "New name" });
    expect(updateData[0].status).toBeUndefined();
    expect(updateData[0].publishedAt).toBeUndefined();
    expect(changeLogs[0]).toMatchObject({ productId: "p1", actorUserId: "admin-1", actorRole: "ADMIN", action: "UPDATED" });
    expect(adminAudits[0]).toMatchObject({ actorUserId: "admin-1", action: "PRODUCT_UPDATED", targetType: "PRODUCT", targetId: "p1" });
  });

  it("still pauses a live listing when the seller changes content", async () => {
    const { service, updateData, changeLogs, adminAudits } = harness({ role: "SELLER" });

    const result = await service.update("Bearer seller-token-0123456789abcdef0123456789abcdef", "p1", { nameEn: "New name" });

    expect(result.message).toContain("sent for Admin approval");
    expect(updateData[0]).toMatchObject({ status: "PENDING_APPROVAL", publishedAt: null });
    expect(changeLogs[0]).toMatchObject({ productId: "p1", actorUserId: "user-1", actorRole: "SELLER", action: "RESUBMITTED" });
    expect(adminAudits).toHaveLength(0);
  });
});
