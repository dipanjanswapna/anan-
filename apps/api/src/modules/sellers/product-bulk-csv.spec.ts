import { ConflictException, UnauthorizedException } from "@nestjs/common";
import {
  BULK_CSV_MAX_BYTES,
  BULK_CSV_MAX_ROWS,
  parseBulkProductCsv,
  serializeBulkProductCsv,
} from "./product-bulk-csv";
import { SellerProductsService } from "./seller-products.service";

/**
 * Batch-7 slice 1 (KI-095 bulk): seller CSV export of own products and CSV
 * import that only ever creates DRAFTs through the existing single-product
 * create path (session guard, category/pricing validation, duplicate
 * warning). Refused paths: other seller's rows are never exported, a
 * client-supplied sellerId/status in the file is ignored, a session revoked
 * mid-import stops further writes, invalid rows fail per-row, oversize
 * files are refused whole.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;
const HEADER = "nameEn,categorySlug,pricePaisa,stockOnHand";

describe("parseBulkProductCsv (pure)", () => {
  it("parses quoted fields, CRLF, BOM and semicolon tags", () => {
    const csv = `\uFEFF${HEADER},tags,descriptionEn\r\n"Cotton, Panjabi",mens-panjabi,129900,12,"eid; cotton","Line one\nLine two"\r\n`;
    const parsed = parseBulkProductCsv(csv);
    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0].errors).toEqual([]);
    expect(parsed.entries[0].row).toBe(2);
    expect(parsed.entries[0].input).toMatchObject({
      nameEn: "Cotton, Panjabi",
      categorySlug: "mens-panjabi",
      pricePaisa: 129900,
      stockOnHand: 12,
      tags: ["eid", "cotton"],
      descriptionEn: "Line one\nLine two",
    });
  });

  it("reports per-row validation errors without dropping valid rows", () => {
    const csv = [
      HEADER,
      "Good Product,mens-panjabi,50000,3",
      "Cheap Product,mens-panjabi,99,3",
      "Float Price,mens-panjabi,10.5,3",
      ",mens-panjabi,50000,3",
      "No Category,,50000,3",
      "Negative Stock,mens-panjabi,50000,-1",
    ].join("\n");
    const parsed = parseBulkProductCsv(csv);
    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.entries.map((entry) => entry.errors.length > 0)).toEqual([false, true, true, true, true, true]);
    expect(parsed.entries[1].errors.join(" ")).toContain("pricePaisa");
    expect(parsed.entries[4].errors.join(" ")).toContain("category");
  });

  it("rejects compare-at prices that are not above the selling price", () => {
    const parsed = parseBulkProductCsv(`${HEADER},compareAtPricePaisa\nPanjabi,mens-panjabi,50000,3,50000`);
    expect(parsed.entries[0].errors.join(" ")).toContain("compareAtPricePaisa");
  });

  it("refuses unknown or duplicate headers and a missing required header as file errors", () => {
    expect(parseBulkProductCsv("nameEn,pricePaisa,evilColumn\nPanjabi,50000,x").fileErrors.join(" ")).toContain("evilColumn");
    expect(parseBulkProductCsv("nameEn,nameEn,pricePaisa,categorySlug\nA,B,50000,c").fileErrors.join(" ")).toContain("Duplicate");
    expect(parseBulkProductCsv("categorySlug,pricePaisa\nc,50000").fileErrors.join(" ")).toContain("nameEn");
    expect(parseBulkProductCsv("").fileErrors.length).toBeGreaterThan(0);
    expect(parseBulkProductCsv(`${HEADER}\n"unterminated,c,1,1`).fileErrors.length).toBeGreaterThan(0);
  });

  it("ignores sellerId/status/productCode/slug columns instead of trusting them", () => {
    const parsed = parseBulkProductCsv(
      `sellerId,status,productCode,slug,${HEADER}\nother-seller,APPROVED,99999999,hacked,My Product,mens-panjabi,50000,3`,
    );
    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.entries[0].input).not.toHaveProperty("sellerId");
    expect(parsed.entries[0].input).not.toHaveProperty("status");
    expect(parsed.entries[0].warnings.join(" ")).toContain("ignored");
  });

  it("warns on duplicate names inside the file but still parses both rows", () => {
    const parsed = parseBulkProductCsv(`${HEADER}\nCotton Panjabi,mens-panjabi,50000,3\ncotton panjabi,mens-panjabi,60000,2`);
    expect(parsed.entries[0].warnings).toEqual([]);
    expect(parsed.entries[1].warnings.join(" ")).toContain("Duplicate name");
    expect(parsed.entries[1].errors).toEqual([]);
  });

  it("bounds rows and bytes", () => {
    const many = [HEADER, ...Array.from({ length: BULK_CSV_MAX_ROWS + 1 }, (_, i) => `Product ${i},mens-panjabi,50000,1`)].join("\n");
    expect(parseBulkProductCsv(many).fileErrors.join(" ")).toContain(String(BULK_CSV_MAX_ROWS));
    const big = `${HEADER}\n${"x".repeat(BULK_CSV_MAX_BYTES)},mens-panjabi,50000,1`;
    expect(parseBulkProductCsv(big).fileErrors.join(" ")).toContain("too large");
  });
});

describe("serializeBulkProductCsv (pure)", () => {
  it("escapes quotes/commas/newlines and neutralises spreadsheet formulas, round-tripping through the parser", () => {
    const csv = serializeBulkProductCsv([
      {
        productCode: "12345678",
        status: "APPROVED",
        slug: "formula-panjabi",
        nameEn: '=HYPERLINK("https://example.invalid","x")',
        nameBn: null,
        brand: "A, B",
        categoryId: "cat-1",
        categorySlug: "mens-panjabi",
        pricePaisa: 129900n,
        compareAtPricePaisa: null,
        costPricePaisa: 80000n,
        stockOnHand: 12,
        shortDescriptionEn: null,
        shortDescriptionBn: null,
        descriptionEn: "one\ntwo",
        descriptionBn: null,
        tags: ["eid", "cotton"],
        searchKeywords: null,
        weightGrams: 450,
        warehouse: null,
        manufacturer: null,
        countryOfOrigin: "Bangladesh",
        warrantyDays: null,
        returnDays: 7,
      },
    ]);
    expect(csv).toContain("'=HYPERLINK");
    const parsed = parseBulkProductCsv(csv);
    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.entries[0].errors).toEqual([]);
    expect(parsed.entries[0].input).toMatchObject({
      nameEn: '=HYPERLINK("https://example.invalid","x")',
      brand: "A, B",
      categoryId: "cat-1",
      pricePaisa: 129900,
      costPricePaisa: 80000,
      tags: ["eid", "cotton"],
      descriptionEn: "one\ntwo",
    });
  });
});

// --- Service level, fake Prisma in the style of the session-guard spec ---

const productRow = (data: Record<string, unknown>) => ({
  id: `product-${String(data.nameEn)}`,
  productCode: "12345678",
  nameEn: data.nameEn,
  slug: "slug",
  status: data.status,
  pricePaisa: data.pricePaisa,
  compareAtPricePaisa: data.compareAtPricePaisa ?? null,
  costPricePaisa: data.costPricePaisa ?? null,
  reviewedAt: null,
  assignedAt: null,
  reviewDueAt: null,
  publishedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  images: [],
  variants: [],
});

function makeService(options: { revokedInTx?: boolean; exportRows?: unknown[] } = {}) {
  const created: Record<string, unknown>[] = [];
  const tx = {
    $executeRaw: jest.fn(async () => 1),
    $queryRaw: jest.fn(async () => []),
    customerSession: {
      findFirst: jest.fn(async () =>
        options.revokedInTx
          ? null
          : {
              id: "session-1",
              userId: "user-1",
              user: { sellerProfile: { id: "seller-1", status: "APPROVED", verifiedAt: null } },
            },
      ),
    },
    product: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return productRow(data);
      }),
      findUnique: jest.fn(async () => null),
    },
    productChangeLog: { create: jest.fn(async () => ({})) },
    productVersion: { findFirst: jest.fn(async () => null), create: jest.fn(async () => ({})) },
    productAttributeValue: { createMany: jest.fn(async () => ({ count: 0 })) },
    productMediaUpload: { findMany: jest.fn(async () => []), deleteMany: jest.fn(async () => ({ count: 0 })) },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "user-1",
        user: { sellerProfile: { id: "seller-1", storeName: "Shop", storeSlug: "shop" } },
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    sellerProfile: { findFirst: jest.fn(async () => ({ id: "seller-1" })) },
    category: {
      // requireActiveCategory walks subcategory -> category -> mother.
      findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.slug === "mens-panjabi") return { id: "cat-sub" };
        if (where.id === "cat-sub") return { id: "cat-sub", parentId: "cat-mid" };
        if (where.id === "cat-mid") return { id: "cat-mid", parentId: "cat-mother" };
        if (where.id === "cat-mother") return { id: "cat-mother" };
        return null;
      }),
    },
    categoryAttribute: { findMany: jest.fn(async () => []) },
    product: {
      findUnique: jest.fn(async () => null),
      findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        // Export must scope to the session seller; duplicate lookup too.
        expect(where.sellerId).toBe("seller-1");
        return options.exportRows ?? [];
      }),
      count: jest.fn(async () => (options.exportRows ?? []).length),
    },
    productVariant: { findUnique: jest.fn(async () => null) },
  };
  return { service: new SellerProductsService(prisma as never), prisma, tx, created };
}

describe("SellerProductsService bulk CSV", () => {
  it("import creates DRAFTs for the session seller only, ignoring file sellerId/status, with per-row results", async () => {
    const { service, created } = makeService();
    const csv = [
      `sellerId,status,${HEADER}`,
      "other-seller,APPROVED,First Product,mens-panjabi,50000,3",
      "other-seller,APPROVED,Bad Price,mens-panjabi,50,3",
      "other-seller,APPROVED,Unknown Category,no-such-slug,50000,3",
    ].join("\n");
    const result = await service.importCsv(TOKEN, csv);
    expect(result.created).toBe(1);
    expect(result.failed).toBe(2);
    expect(result.results.map((row) => row.ok)).toEqual([true, false, false]);
    expect(result.results[0]).toMatchObject({ row: 2, status: "DRAFT" });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ sellerId: "seller-1", status: "DRAFT", categoryId: "cat-sub" });
    expect(created[0].pricePaisa).toBe(50000n);
  });

  it("import refuses an oversize file whole, writing nothing", async () => {
    const { service, created } = makeService();
    const csv = `${HEADER}\n${"x".repeat(BULK_CSV_MAX_BYTES)},mens-panjabi,50000,1`;
    await expect(service.importCsv(TOKEN, csv)).rejects.toBeInstanceOf(ConflictException);
    expect(created).toHaveLength(0);
  });

  it("a session revoked inside the write transaction stops the import and writes nothing", async () => {
    const { service, created, tx } = makeService({ revokedInTx: true });
    const csv = `${HEADER}\nFirst Product,mens-panjabi,50000,3\nSecond Product,mens-panjabi,60000,2`;
    await expect(service.importCsv(TOKEN, csv)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(created).toHaveLength(0);
    expect(tx.product.create).not.toHaveBeenCalled();
  });

  it("export returns only the session seller's products as CSV", async () => {
    const { service, prisma } = makeService({
      exportRows: [
        {
          productCode: "12345678",
          status: "DRAFT",
          slug: "first-product",
          nameEn: "First Product",
          nameBn: null,
          brand: null,
          categoryId: "cat-sub",
          category: { slug: "mens-panjabi" },
          pricePaisa: 50000n,
          compareAtPricePaisa: null,
          costPricePaisa: null,
          stockOnHand: 3,
          shortDescriptionEn: null,
          shortDescriptionBn: null,
          descriptionEn: null,
          descriptionBn: null,
          tags: [],
          searchKeywords: null,
          weightGrams: null,
          warehouse: null,
          manufacturer: null,
          countryOfOrigin: "Bangladesh",
          warrantyDays: null,
          returnDays: null,
        },
      ],
    });
    const result = await service.exportCsv(TOKEN);
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sellerId: "seller-1" } }),
    );
    expect(result.count).toBe(1);
    expect(result.csv).toContain("First Product");
    expect(result.csv).toContain("mens-panjabi");
    expect(result.filename).toMatch(/\.csv$/);
  });

  it("export and import refuse a missing/invalid seller session", async () => {
    const { service } = makeService();
    await expect(service.exportCsv(undefined)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.importCsv("Bearer short", `${HEADER}\nA Product,mens-panjabi,50000,1`)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
