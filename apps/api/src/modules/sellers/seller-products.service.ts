import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { CreateProductDto, PRODUCT_STATUSES, SellerProductQueryDto, UpdateProductDto } from "./dto/product.dto";
import {
  barcodeForSku,
  clean,
  CONTENT_FIELDS,
  normalizeAttributes,
  normalizeSizeChart,
  randomProductCode,
  slugify,
  variantSku,
} from "./product-studio";
import { isValidGtin } from "../catalog/gtin";
import { seoBlockers } from "../catalog/seo-validation";
import { productSnapshotDiff, readProductSnapshot, sanitizeProductSnapshot, type ProductSnapshot } from "./product-versions";
import { DUPLICATE_WARNING_THRESHOLD, duplicateNameScore } from "./duplicate-name";
import {
  BULK_CSV_EXPORT_MAX,
  parseBulkProductCsv,
  serializeBulkProductCsv,
  type BulkCsvExportRow,
} from "./product-bulk-csv";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { lockAdminSessionForWrite, lockSellerSessionForWrite } from "../customers/customer-session";

/** Session to re-check inside the writing transaction (seller or Admin actor). */
type ActorGuard = { role: "SELLER" | "ADMIN"; sessionId: string };

const productSelect = {
  id: true,
  productCode: true,
  nameEn: true,
  nameBn: true,
  slug: true,
  brand: true,
  shortDescriptionEn: true,
  shortDescriptionBn: true,
  descriptionEn: true,
  descriptionBn: true,
  tags: true,
  searchKeywords: true,
  productType: true,
  visibility: true,
  pricePaisa: true,
  compareAtPricePaisa: true,
  costPricePaisa: true,
  stockOnHand: true,
  lowStockAlert: true,
  trackInventory: true,
  warehouse: true,
  weightGrams: true,
  lengthMm: true,
  widthMm: true,
  heightMm: true,
  shippingClass: true,
  manufacturer: true,
  countryOfOrigin: true,
  warrantyDays: true,
  returnDays: true,
  returnEligible: true,
  videoUrl: true,
  seoTitle: true,
  seoDescription: true,
  attributes: true,
  attributeValues: { select: { attributeId: true, value: true } },
  sizeChart: true,
  status: true,
  reviewNotes: true,
  reviewedAt: true,
  reviewedByUserId: true,
  createdByUserId: true,
  assignedReviewerId: true,
  assignedAt: true,
  reviewPriority: true,
  reviewDueAt: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, nameEn: true, nameBn: true, slug: true } },
  images: {
    orderBy: { sortOrder: "asc" as const },
    select: { id: true, storageKey: true, altText: true, status: true, isPrimary: true, colorName: true, rejectionReason: true },
  },
  variants: {
    orderBy: [{ sortOrder: "asc" as const }, { size: "asc" as const }],
    select: { id: true, colorName: true, colorHex: true, size: true, sku: true, barcode: true, pricePaisa: true, stockOnHand: true },
  },
  _count: { select: { images: true, reviews: true } },
  reviewItems: { orderBy: { createdAt: "asc" as const }, select: { id: true, section: true, field: true, issue: true, createdAt: true, resolvedAt: true } },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

const UPDATE_EXISTING_SELECT = {
  id: true,
  sellerId: true,
  status: true,
  productCode: true,
  pricePaisa: true,
  compareAtPricePaisa: true,
  costPricePaisa: true,
  nameEn: true,
  nameBn: true,
  categoryId: true,
  brand: true,
  shortDescriptionEn: true,
  shortDescriptionBn: true,
  descriptionEn: true,
  descriptionBn: true,
  tags: true,
  searchKeywords: true,
  productType: true,
  visibility: true,
  weightGrams: true,
  lengthMm: true,
  widthMm: true,
  heightMm: true,
  shippingClass: true,
  manufacturer: true,
  countryOfOrigin: true,
  warrantyDays: true,
  returnDays: true,
  returnEligible: true,
  videoUrl: true,
  seoTitle: true,
  seoDescription: true,
  attributes: true,
  sizeChart: true,
} satisfies Prisma.ProductSelect;

type UpdateExistingRow = Prisma.ProductGetPayload<{ select: typeof UPDATE_EXISTING_SELECT }>;

type PlannedVariant = {
  colorName: string;
  colorHex: string;
  size: string;
  sku: string;
  barcode: string;
  pricePaisa: bigint | null;
  stockOnHand: number;
  sortOrder: number;
};

@Injectable()
export class SellerProductsService {
  constructor(private readonly prisma: PrismaService) {}

  private async sellerContext(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An approved seller session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { role: "SELLER", isActive: true, sellerProfile: { is: { status: "APPROVED" } } },
      },
      select: { id: true, userId: true, user: { select: { sellerProfile: { select: { id: true, storeName: true, storeSlug: true } } } } },
    });
    const seller = session?.user.sellerProfile;
    if (!seller) throw new UnauthorizedException("An approved seller session is required.");
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { seller, userId: session.userId, sessionId: session.id };
  }

  /** In-transaction re-check: a session revoked (seller suspended / Admin
   * permission removed) after the upfront check must not finish the write. */
  private async guardWrite(tx: Parameters<typeof lockSellerSessionForWrite>[0], guard: ActorGuard) {
    if (guard.role === "ADMIN") {
      await lockAdminSessionForWrite(tx, guard.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    } else {
      await lockSellerSessionForWrite(tx, guard.sessionId);
    }
  }

  private imageUrl(storageKey: string): string | null {
    const bucket = process.env.AWS_S3_BUCKET;
    const region = process.env.AWS_REGION;
    const base = (process.env.MEDIA_PUBLIC_BASE_URL || (bucket && region ? `https://${bucket}.s3.${region}.amazonaws.com` : "")).replace(/\/$/, "");
    if (base) return `${base}/${storageKey.split("/").map(encodeURIComponent).join("/")}`;
    // Local media driver: bytes are served by the API's /media route and proxied
    // by the storefront at /api/media, so relative URLs work in every origin.
    return `/api/media/${storageKey.split("/").map(encodeURIComponent).join("/")}`;
  }

  private serialize(product: ProductRow) {
    return {
      ...product,
      pricePaisa: product.pricePaisa.toString(),
      compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
      costPricePaisa: product.costPricePaisa?.toString() ?? null,
      reviewedAt: product.reviewedAt?.toISOString() ?? null,
      assignedAt: product.assignedAt?.toISOString() ?? null,
      reviewDueAt: product.reviewDueAt?.toISOString() ?? null,
      publishedAt: product.publishedAt?.toISOString() ?? null,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
      images: product.images.map((image) => ({ ...image, url: this.imageUrl(image.storageKey) })),
      variants: product.variants.map((variant) => ({ ...variant, pricePaisa: variant.pricePaisa?.toString() ?? null })),
    };
  }

  private async uniqueSlug(nameEn: string) {
    const base = slugify(nameEn);
    let candidate = base;
    for (let attempt = 1; attempt < 40; attempt += 1) {
      const existing = await this.prisma.product.findUnique({ where: { slug: candidate }, select: { id: true } });
      if (!existing) return candidate;
      candidate = `${base}-${attempt + 1}`;
    }
    return `${base}-${Date.now().toString(36)}`;
  }

  private async uniqueProductCode() {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const code = randomProductCode();
      const existing = await this.prisma.product.findUnique({ where: { productCode: code }, select: { id: true } });
      if (!existing) return code;
    }
    return randomProductCode();
  }

  private validatePricing(pricePaisa: number, compareAtPricePaisa: number | null, costPricePaisa: number | null) {
    if (!Number.isInteger(pricePaisa) || pricePaisa < 100) throw new ConflictException("Enter a price of at least ৳1.");
    if (compareAtPricePaisa !== null && (!Number.isInteger(compareAtPricePaisa) || compareAtPricePaisa <= pricePaisa)) {
      throw new ConflictException("The compare-at price must be higher than the selling price, or left empty.");
    }
    if (costPricePaisa !== null && (!Number.isInteger(costPricePaisa) || costPricePaisa < 0)) {
      throw new ConflictException("Cost price must be zero or more, or left empty.");
    }
  }

  /**
   * Products may only be attached to a subcategory (level 3). A mother
   * category or mid-level category cannot carry products directly, and every
   * ancestor in the chain must be active and not archived.
   */
  private async requireActiveCategory(categoryId: string) {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, isActive: true, archivedAt: null },
      select: { id: true, parentId: true },
    });
    if (!category) throw new ConflictException("Choose an active subcategory for this product.");
    if (!category.parentId) throw new ConflictException("Products can only be assigned to a subcategory, not a mother category.");
    const parent = await this.prisma.category.findFirst({
      where: { id: category.parentId, isActive: true, archivedAt: null },
      select: { id: true, parentId: true },
    });
    if (!parent || !parent.parentId) throw new ConflictException("Products can only be assigned to a subcategory, not a category.");
    const grandparent = await this.prisma.category.findFirst({
      where: { id: parent.parentId, isActive: true, archivedAt: null },
      select: { id: true },
    });
    if (!grandparent) throw new ConflictException("The parent category chain is inactive. Choose an active subcategory.");
  }

  /**
   * Category attributes are Admin-owned. Validate values against the selected
   * category so a required RAM, Storage or Region can never be skipped, and an
   * option value cannot be invented by a seller.
   */
  private async validateAttributeValues(
    categoryId: string,
    raw: { attributeId: string; value: string }[],
    enforceRequired: boolean,
  ) {
    const attributes = await this.prisma.categoryAttribute.findMany({
      where: { categoryId, isActive: true },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        labelEn: true,
        type: true,
        isRequired: true,
        options: { select: { value: true } },
      },
    });
    if (!attributes.length) return [];
    const provided = new Map<string, string>();
    for (const item of raw) {
      if (provided.has(item.attributeId)) throw new ConflictException("Each category attribute can only be submitted once.");
      provided.set(item.attributeId, item.value.trim());
    }
    const known = new Set(attributes.map((attribute) => attribute.id));
    for (const attributeId of provided.keys()) {
      if (!known.has(attributeId)) throw new ConflictException("A submitted attribute does not belong to the selected category.");
    }
    const values: { attributeId: string; value: string }[] = [];
    for (const attribute of attributes) {
      const entry = provided.get(attribute.id)?.trim() ?? "";
      if (!entry) {
        if (attribute.isRequired && enforceRequired) throw new ConflictException(`${attribute.labelEn} is required for this category.`);
        continue;
      }
      let value = entry;
      switch (attribute.type) {
        case "NUMBER":
          if (!/^-?\d+(?:\.\d+)?$/.test(value)) throw new ConflictException(`${attribute.labelEn} must be a number.`);
          break;
        case "BOOLEAN":
          if (!["true", "false", "yes", "no"].includes(value.toLowerCase())) {
            throw new ConflictException(`${attribute.labelEn} must be Yes or No.`);
          }
          value = ["true", "yes"].includes(value.toLowerCase()) ? "true" : "false";
          break;
        case "COLOR":
          if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new ConflictException(`${attribute.labelEn} must be a colour such as #1F3A5F.`);
          value = value.toUpperCase();
          break;
        case "DATE":
          if (Number.isNaN(Date.parse(value))) throw new ConflictException(`${attribute.labelEn} must be a valid date.`);
          break;
        case "DROPDOWN": {
          const option = attribute.options.find((item) => item.value.toLowerCase() === value.toLowerCase());
          if (!option) throw new ConflictException(`Choose a valid ${attribute.labelEn} option.`);
          value = option.value;
          break;
        }
        case "MULTI_SELECT": {
          const chosen = value.split(",").map((item) => item.trim()).filter(Boolean);
          if (!chosen.length) continue;
          const matched = chosen.map((item) => attribute.options.find((option) => option.value.toLowerCase() === item.toLowerCase())?.value);
          if (matched.some((item) => !item)) throw new ConflictException(`Choose valid ${attribute.labelEn} options.`);
          value = [...new Set(matched)].join(", ");
          break;
        }
        default:
          if (value.length > 1000) throw new ConflictException(`${attribute.labelEn} is too long.`);
      }
      values.push({ attributeId: attribute.id, value });
    }
    return values;
  }

  /**
   * Turns the seller's colour × size table into concrete variants. Blank SKU and
   * barcode values are generated from the product code; supplied values are kept
   * but must be unique, so a duplicate tag can never reach the printer.
   */
  private async planVariants(productCode: string, variants: NonNullable<UpdateProductDto["variants"]>, productId?: string): Promise<PlannedVariant[]> {
    if (variants.length > 80) throw new ConflictException("A product can have at most 80 colour × size variants.");
    const combinations = new Set<string>();
    const usedSkus = new Set<string>();
    const usedBarcodes = new Set<string>();
    const planned: PlannedVariant[] = [];

    for (const [index, variant] of variants.entries()) {
      const colorName = variant.colorName.trim();
      const size = variant.size.trim();
      const combination = `${colorName.toLowerCase()}::${size.toLowerCase()}`;
      if (combinations.has(combination)) throw new ConflictException(`Duplicate variant: ${colorName} / ${size}.`);
      combinations.add(combination);

      let sku = variant.sku?.trim() || variantSku(productCode, colorName, size);
      if (variant.sku?.trim()) {
        const found = await this.prisma.productVariant.findUnique({ where: { sku }, select: { id: true, productId: true } });
        const clash = usedSkus.has(sku) || (found !== null && found.productId !== productId);
        if (clash) throw new ConflictException(`SKU ${sku} is already used. Every variant needs its own SKU.`);
      } else {
        const base = sku;
        let attempt = 1;
        for (;;) {
          const found = await this.prisma.productVariant.findUnique({ where: { sku }, select: { id: true, productId: true } });
          if (!usedSkus.has(sku) && (found === null || found.productId === productId)) break;
          attempt += 1;
          sku = `${base}-${attempt}`;
          if (attempt > 40) throw new ConflictException("Could not generate a unique SKU for this variant.");
        }
      }
      usedSkus.add(sku);

      let barcode = variant.barcode?.trim() || barcodeForSku(sku);
      if (variant.barcode?.trim()) {
        if (!/^\d{8,14}$/.test(barcode)) throw new ConflictException("A barcode must be 8 to 14 digits.");
        if (!isValidGtin(barcode)) throw new ConflictException(`Barcode ${barcode} fails the GTIN check digit. Check the digits and try again.`);
        const found = await this.prisma.productVariant.findUnique({ where: { barcode }, select: { id: true, productId: true } });
        const clash = usedBarcodes.has(barcode) || (found !== null && found.productId !== productId);
        if (clash) throw new ConflictException(`Barcode ${barcode} is already used.`);
      } else {
        let attempt = 0;
        for (;;) {
          const found = await this.prisma.productVariant.findUnique({ where: { barcode }, select: { id: true, productId: true } });
          if (!usedBarcodes.has(barcode) && (found === null || found.productId === productId)) break;
          attempt += 1;
          barcode = barcodeForSku(`${sku}-${attempt}`);
          if (attempt > 40) throw new ConflictException("Could not generate a unique barcode for this variant.");
        }
      }
      usedBarcodes.add(barcode);

      if (!Number.isInteger(variant.stockOnHand) || variant.stockOnHand < 0) {
        throw new ConflictException(`Stock for ${colorName} / ${size} must be a whole number of 0 or more.`);
      }
      planned.push({
        colorName,
        colorHex: variant.colorHex.toUpperCase(),
        size,
        sku,
        barcode,
        pricePaisa: variant.pricePaisa === undefined || variant.pricePaisa === null ? null : BigInt(variant.pricePaisa),
        stockOnHand: variant.stockOnHand,
        sortOrder: index,
      });
    }
    return planned;
  }

  async list(authorization: string | undefined, query: SellerProductQueryDto) {
    const { seller } = await this.sellerContext(authorization);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const search = query.search?.trim();
    const where = {
      sellerId: seller.id,
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { nameEn: { contains: search, mode: "insensitive" as const } },
              { nameBn: { contains: search, mode: "insensitive" as const } },
              { productCode: { contains: search } },
              { slug: { contains: search, mode: "insensitive" as const } },
              { variants: { some: { sku: { contains: search, mode: "insensitive" as const } } } },
            ],
          }
        : {}),
    };
    const [items, total, grouped] = await Promise.all([
      this.prisma.product.findMany({ where, orderBy: { updatedAt: "desc" }, skip: (page - 1) * limit, take: limit, select: productSelect }),
      this.prisma.product.count({ where }),
      this.prisma.product.groupBy({ by: ["status"], where: { sellerId: seller.id }, _count: { _all: true } }),
    ]);
    const counts = Object.fromEntries(PRODUCT_STATUSES.map((status) => [status, 0])) as Record<string, number>;
    for (const row of grouped) counts[row.status] = row._count._all;
    return {
      seller,
      products: items.map((item) => this.serialize(item)),
      counts,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async get(authorization: string | undefined, productId: string) {
    const { seller } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: productSelect });
    if (!product) throw new NotFoundException("Product not found in your store.");
    return { product: this.serialize(product) };
  }

  async create(authorization: string | undefined, input: CreateProductDto) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    return this.createOnBehalfOf(seller.id, userId, input, { role: "SELLER", sessionId });
  }

  /**
   * Bulk CSV export (KI-095): the session seller's own products only,
   * bounded, in the same column shape the import accepts so a seller can
   * export, edit prices/stock in a spreadsheet and re-import as new drafts.
   * Read-only; cost price is the seller's own private field.
   */
  async exportCsv(authorization: string | undefined) {
    const { seller } = await this.sellerContext(authorization);
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where: { sellerId: seller.id },
        orderBy: { updatedAt: "desc" },
        take: BULK_CSV_EXPORT_MAX,
        select: {
          productCode: true,
          status: true,
          slug: true,
          nameEn: true,
          nameBn: true,
          brand: true,
          categoryId: true,
          category: { select: { slug: true } },
          pricePaisa: true,
          compareAtPricePaisa: true,
          costPricePaisa: true,
          stockOnHand: true,
          shortDescriptionEn: true,
          shortDescriptionBn: true,
          descriptionEn: true,
          descriptionBn: true,
          tags: true,
          searchKeywords: true,
          weightGrams: true,
          warehouse: true,
          manufacturer: true,
          countryOfOrigin: true,
          warrantyDays: true,
          returnDays: true,
        },
      }),
      this.prisma.product.count({ where: { sellerId: seller.id } }),
    ]);
    const exportRows: BulkCsvExportRow[] = rows.map((row) => ({
      ...row,
      categorySlug: row.category.slug,
      tags: row.tags ?? [],
    }));
    return {
      filename: `anan-products-${seller.storeSlug}.csv`,
      csv: serializeBulkProductCsv(exportRows),
      count: rows.length,
      total,
      truncated: total > rows.length,
      message:
        total > rows.length
          ? `Exported the ${rows.length} most recently updated of ${total} products.`
          : `Exported ${rows.length} product${rows.length === 1 ? "" : "s"}.`,
    };
  }

  /**
   * Bulk CSV import (KI-095): each valid row becomes a private DRAFT in the
   * session seller's store through createOnBehalfOf — the same category,
   * pricing, duplicate-warning, version-history and in-transaction session
   * guard as a single Product Studio save. Nothing is submitted, approved
   * or published; the seller still adds pictures and submits each draft.
   * Rows are independent: one bad row fails itself, earlier drafts stay.
   * A session revoked mid-import aborts the rest with 401 and the results
   * so far, so the seller can see exactly what was created.
   */
  async importCsv(authorization: string | undefined, csv: string) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const parsed = parseBulkProductCsv(csv);
    if (parsed.fileErrors.length) throw new ConflictException(parsed.fileErrors.join(" "));

    type RowResult = {
      row: number;
      ok: boolean;
      nameEn?: string;
      productId?: string;
      productCode?: string | null;
      status?: string;
      errors: string[];
      warnings: string[];
      duplicateWarning?: unknown;
    };
    const results: RowResult[] = [];
    for (const entry of parsed.entries) {
      if (!entry.input) {
        results.push({ row: entry.row, ok: false, errors: entry.errors, warnings: entry.warnings });
        continue;
      }
      const { categorySlug, ...rest } = entry.input;
      try {
        let categoryId = rest.categoryId;
        if (!categoryId && categorySlug) {
          const category = await this.prisma.category.findFirst({
            where: { slug: categorySlug, isActive: true, archivedAt: null },
            select: { id: true },
          });
          if (!category) {
            results.push({
              row: entry.row,
              ok: false,
              nameEn: rest.nameEn,
              errors: [`Unknown categorySlug "${categorySlug}". Export your products to see valid subcategory slugs.`],
              warnings: entry.warnings,
            });
            continue;
          }
          categoryId = category.id;
        }
        const created = await this.createOnBehalfOf(
          seller.id,
          userId,
          { ...rest, categoryId: categoryId as string } as CreateProductDto,
          { role: "SELLER", sessionId },
        );
        results.push({
          row: entry.row,
          ok: true,
          nameEn: created.product.nameEn,
          productId: created.product.id,
          productCode: created.product.productCode,
          status: created.product.status,
          errors: [],
          warnings: entry.warnings,
          duplicateWarning: created.duplicateWarning,
        });
      } catch (error) {
        if (error instanceof UnauthorizedException) {
          // Revoked/suspended mid-import: stop before any further write and
          // report what already landed instead of pretending nothing did.
          throw new UnauthorizedException({
            message: "Your seller session ended during the import, so the remaining rows were not imported.",
            created: results.filter((result) => result.ok).length,
            failed: results.filter((result) => !result.ok).length,
            results,
          });
        }
        results.push({
          row: entry.row,
          ok: false,
          nameEn: rest.nameEn,
          errors: [error instanceof Error ? error.message : "This row could not be imported."],
          warnings: entry.warnings,
        });
      }
    }
    const createdCount = results.filter((result) => result.ok).length;
    return {
      created: createdCount,
      failed: results.length - createdCount,
      results,
      message: `Imported ${createdCount} draft${createdCount === 1 ? "" : "s"}. Add pictures to each draft, then submit it for Admin review — nothing was published.`,
    };
  }

  /** Shared authoring path for the Seller Centre and the Admin console. Admin
   * listings belong to a real seller, so fulfilment and store pages stay linked. */
  async createOnBehalfOf(
    sellerId: string,
    actorUserId: string | undefined,
    input: CreateProductDto,
    options: { role: "ADMIN" | "SELLER"; publishNow?: boolean; sessionId: string },
  ) {
    const seller = await this.prisma.sellerProfile.findFirst({ where: { id: sellerId, status: "APPROVED" }, select: { id: true } });
    if (!seller) throw new ConflictException("Choose an approved seller for this product.");
    await this.requireActiveCategory(input.categoryId);
    const compareAtPricePaisa = input.compareAtPricePaisa ?? null;
    const costPricePaisa = input.costPricePaisa ?? null;
    this.validatePricing(input.pricePaisa, compareAtPricePaisa, costPricePaisa);
    const productCode = await this.uniqueProductCode();
    const slug = await this.uniqueSlug(input.nameEn);
    const variants = input.variants ? await this.planVariants(productCode, input.variants) : [];
    const attributes = normalizeAttributes(input.attributes);
    const attributeValues = await this.validateAttributeValues(input.categoryId, input.attributeValues ?? [], true);
    const sizeChart = normalizeSizeChart(input.sizeChart);
    // Variant stock is the truth for a variable listing; the parent stock field
    // mirrors it so catalogue cards and checkout availability agree.
    const stockOnHand = variants.length ? variants.reduce((sum, variant) => sum + variant.stockOnHand, 0) : (input.stockOnHand ?? 0);

    const publishNow = Boolean(options.publishNow);
    const product = await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, { role: options.role, sessionId: options.sessionId });
      const created = await tx.product.create({
        data: {
          sellerId: seller.id,
          categoryId: input.categoryId,
          productCode,
          slug,
          nameEn: input.nameEn.trim(),
          nameBn: clean(input.nameBn),
          brand: clean(input.brand),
          shortDescriptionEn: clean(input.shortDescriptionEn),
          shortDescriptionBn: clean(input.shortDescriptionBn),
          descriptionEn: clean(input.descriptionEn),
          descriptionBn: clean(input.descriptionBn),
          tags: (input.tags ?? []).map((tag) => tag.trim()).filter(Boolean).slice(0, 20),
          searchKeywords: clean(input.searchKeywords),
          productType: input.productType ?? (variants.length ? "VARIABLE" : "PHYSICAL"),
          visibility: input.visibility ?? "PUBLIC",
          pricePaisa: BigInt(input.pricePaisa),
          compareAtPricePaisa: compareAtPricePaisa === null ? null : BigInt(compareAtPricePaisa),
          costPricePaisa: costPricePaisa === null ? null : BigInt(costPricePaisa),
          stockOnHand,
          lowStockAlert: input.lowStockAlert ?? 5,
          trackInventory: input.trackInventory ?? true,
          warehouse: clean(input.warehouse),
          weightGrams: input.weightGrams ?? null,
          lengthMm: input.lengthMm ?? null,
          widthMm: input.widthMm ?? null,
          heightMm: input.heightMm ?? null,
          shippingClass: clean(input.shippingClass),
          manufacturer: clean(input.manufacturer),
          countryOfOrigin: clean(input.countryOfOrigin) ?? "Bangladesh",
          warrantyDays: input.warrantyDays ?? null,
          returnDays: input.returnDays ?? null,
          returnEligible: input.returnEligible ?? true,
          videoUrl: clean(input.videoUrl),
          seoTitle: clean(input.seoTitle),
          seoDescription: clean(input.seoDescription),
          ...(attributes ? { attributes: attributes as unknown as Prisma.InputJsonValue } : {}),
          ...(sizeChart ? { sizeChart: sizeChart as unknown as Prisma.InputJsonValue } : {}),
          status: "DRAFT",
          createdByUserId: actorUserId ?? null,
          variants: variants.length ? { create: variants } : undefined,
        },
        select: productSelect,
      });
      if (attributeValues.length) {
        await tx.productAttributeValue.createMany({
          data: attributeValues.map((value) => ({ productId: created.id, ...value })),
        });
      }
      // Media Studio uploads made before this save move onto the new draft.
      await this.attachStagedMedia(tx, {
        ownerUserId: actorUserId,
        scope: options.role,
        token: input.mediaToken,
        productId: created.id,
        colourNames: variants.map((variant) => variant.colorName),
      });
      await tx.productChangeLog.create({
        data: {
          productId: created.id,
          actorUserId: actorUserId ?? null,
          actorRole: options.role,
          action: "CREATED",
          summary: `${options.role === "ADMIN" ? "Created by ANAN Admin" : "Draft created"} with ${variants.length} variant${variants.length === 1 ? "" : "s"}.`,
        },
      });
      await this.recordVersion(tx, created.id, "CREATED", actorUserId, options.role);
      return created;
    });

    // Server re-check at save time: the typing-time lookup can be stale or
    // skipped, so warn again here. Non-blocking — the draft is already saved.
    const duplicateWarning = await this.duplicateWarningForSeller(seller.id, product.nameEn, product.id);

    if (publishNow) {
      const images = await this.prisma.productImage.count({ where: { productId: product.id } });
      if (images < 1) {
        return {
          product: this.serialize(product),
          message: "Draft saved. Add at least one picture before publishing.",
          duplicateWarning,
        };
      }
      const published = await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, { role: options.role, sessionId: options.sessionId });
        const saved = await tx.product.update({
          where: { id: product.id },
          data: { status: "APPROVED", publishedAt: new Date(), reviewedAt: new Date(), reviewedByUserId: actorUserId ?? null },
          select: productSelect,
        });
        await tx.productChangeLog.create({
          data: { productId: product.id, actorUserId: actorUserId ?? null, actorRole: options.role, action: "PUBLISHED", summary: "Published to the catalogue." },
        });
        await this.recordVersion(tx, product.id, "PUBLISHED", actorUserId, options.role);
        return saved;
      });
      return { product: this.serialize(published), message: `Published with product code ${productCode}.`, duplicateWarning };
    }

    return {
      product: this.serialize(product),
      message: `Draft created with product code ${productCode}. Add at least one image, then submit it for review.`,
      duplicateWarning,
    };
  }

  async update(authorization: string | undefined, productId: string, input: UpdateProductDto) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, sellerId: seller.id },
      select: UPDATE_EXISTING_SELECT,
    });
    if (!existing) throw new NotFoundException("Product not found in your store.");
    if (existing.status === "ARCHIVED") throw new ConflictException("Restore this archived product before editing it.");
    if (existing.status === "SUSPENDED") {
      throw new ConflictException("ANAN Admin suspended this listing. Contact seller support before making changes.");
    }
    return this.applyUpdate(productId, existing, input, { actorUserId: userId, role: "SELLER", sessionId });
  }

  /** Admin read of any listing (used by the Admin product editor). */
  async getOnBehalfOf(productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { ...productSelect, seller: { select: { id: true, storeName: true, storeSlug: true } } },
    });
    if (!product) throw new NotFoundException("Product not found.");
    return { product: this.serialize(product) };
  }

  /**
   * Admin edit of any listing. The Admin may edit a live, suspended or archived
   * listing, and the listing status stays as it is; `review` changes status.
   */
  async updateOnBehalfOf(productId: string, actorUserId: string, input: UpdateProductDto, sessionId: string) {
    const existing = await this.prisma.product.findUnique({ where: { id: productId }, select: UPDATE_EXISTING_SELECT });
    if (!existing) throw new NotFoundException("Product not found.");
    return this.applyUpdate(productId, existing, input, { actorUserId, role: "ADMIN", sessionId });
  }

  private async applyUpdate(
    productId: string,
    existing: UpdateExistingRow,
    input: UpdateProductDto,
    actor: { actorUserId: string | undefined; role: "SELLER" | "ADMIN"; sessionId: string },
  ) {
    const { actorUserId, role } = actor;
    if (input.categoryId) await this.requireActiveCategory(input.categoryId);

    const pricePaisa = input.pricePaisa ?? Number(existing.pricePaisa);
    const compareAtPricePaisa =
      input.compareAtPricePaisa !== undefined
        ? input.compareAtPricePaisa
        : existing.compareAtPricePaisa === null
          ? null
          : Number(existing.compareAtPricePaisa);
    const costPricePaisa =
      input.costPricePaisa !== undefined ? input.costPricePaisa : existing.costPricePaisa === null ? null : Number(existing.costPricePaisa);
    this.validatePricing(pricePaisa, compareAtPricePaisa, costPricePaisa);

    const variants = input.variants ? await this.planVariants(existing.productCode, input.variants, productId) : undefined;
    const attributes = input.attributes !== undefined ? normalizeAttributes(input.attributes) : undefined;
    const nextCategoryId = input.categoryId ?? existing.categoryId;
    let attributeValues: { attributeId: string; value: string }[] | undefined;
    if (input.attributeValues !== undefined) {
      attributeValues = await this.validateAttributeValues(nextCategoryId, input.attributeValues, true);
    } else if (input.categoryId && input.categoryId !== existing.categoryId) {
      attributeValues = await this.validateAttributeValues(nextCategoryId, [], false);
    }
    const sizeChart = input.sizeChart !== undefined ? normalizeSizeChart(input.sizeChart) : undefined;
    const beforeSnapshot = await readProductSnapshot(this.prisma, productId);

    const data: Prisma.ProductUpdateInput = {
      ...(input.nameEn !== undefined ? { nameEn: input.nameEn.trim() } : {}),
      ...(input.nameBn !== undefined ? { nameBn: clean(input.nameBn) } : {}),
      ...(input.categoryId !== undefined ? { category: { connect: { id: input.categoryId } } } : {}),
      ...(input.brand !== undefined ? { brand: clean(input.brand) } : {}),
      ...(input.shortDescriptionEn !== undefined ? { shortDescriptionEn: clean(input.shortDescriptionEn) } : {}),
      ...(input.shortDescriptionBn !== undefined ? { shortDescriptionBn: clean(input.shortDescriptionBn) } : {}),
      ...(input.descriptionEn !== undefined ? { descriptionEn: clean(input.descriptionEn) } : {}),
      ...(input.descriptionBn !== undefined ? { descriptionBn: clean(input.descriptionBn) } : {}),
      ...(input.tags !== undefined ? { tags: input.tags.map((tag) => tag.trim()).filter(Boolean).slice(0, 20) } : {}),
      ...(input.searchKeywords !== undefined ? { searchKeywords: clean(input.searchKeywords) } : {}),
      ...(input.productType !== undefined ? { productType: input.productType } : {}),
      ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
      ...(input.pricePaisa !== undefined ? { pricePaisa: BigInt(input.pricePaisa) } : {}),
      ...(input.compareAtPricePaisa !== undefined
        ? { compareAtPricePaisa: input.compareAtPricePaisa === null ? null : BigInt(input.compareAtPricePaisa) }
        : {}),
      ...(input.costPricePaisa !== undefined ? { costPricePaisa: input.costPricePaisa === null ? null : BigInt(input.costPricePaisa) } : {}),
      ...(input.stockOnHand !== undefined && !variants ? { stockOnHand: input.stockOnHand } : {}),
      ...(input.lowStockAlert !== undefined ? { lowStockAlert: input.lowStockAlert } : {}),
      ...(input.trackInventory !== undefined ? { trackInventory: input.trackInventory } : {}),
      ...(input.warehouse !== undefined ? { warehouse: clean(input.warehouse) } : {}),
      ...(input.weightGrams !== undefined ? { weightGrams: input.weightGrams } : {}),
      ...(input.lengthMm !== undefined ? { lengthMm: input.lengthMm } : {}),
      ...(input.widthMm !== undefined ? { widthMm: input.widthMm } : {}),
      ...(input.heightMm !== undefined ? { heightMm: input.heightMm } : {}),
      ...(input.shippingClass !== undefined ? { shippingClass: clean(input.shippingClass) } : {}),
      ...(input.manufacturer !== undefined ? { manufacturer: clean(input.manufacturer) } : {}),
      ...(input.countryOfOrigin !== undefined ? { countryOfOrigin: clean(input.countryOfOrigin) } : {}),
      ...(input.warrantyDays !== undefined ? { warrantyDays: input.warrantyDays } : {}),
      ...(input.returnDays !== undefined ? { returnDays: input.returnDays } : {}),
      ...(input.returnEligible !== undefined ? { returnEligible: input.returnEligible } : {}),
      ...(input.videoUrl !== undefined ? { videoUrl: clean(input.videoUrl) } : {}),
      ...(input.seoTitle !== undefined ? { seoTitle: clean(input.seoTitle) } : {}),
      ...(input.seoDescription !== undefined ? { seoDescription: clean(input.seoDescription) } : {}),
      ...(attributes !== undefined ? { attributes: attributes ? (attributes as unknown as Prisma.InputJsonValue) : Prisma.JsonNull } : {}),
      ...(sizeChart !== undefined ? { sizeChart: sizeChart ? (sizeChart as unknown as Prisma.InputJsonValue) : Prisma.JsonNull } : {}),
      ...(variants
        ? { stockOnHand: variants.reduce((sum, variant) => sum + variant.stockOnHand, 0) }
        : {}),
    };

    // A live listing must not drift from what Admin approved: content edits pause
    // it and send it back through review. Stock/warehouse edits stay operational.
    const contentTouched =
      variants !== undefined ||
      CONTENT_FIELDS.some((field) => {
        if (!(field in input)) return false;
        const next = input[field as keyof UpdateProductDto];
        if (next === undefined) return false;
        const current = existing[field as keyof typeof existing];
        if (field === "pricePaisa" || field === "compareAtPricePaisa" || field === "costPricePaisa") {
          return String(next ?? "") !== String(current ?? "");
        }
        return JSON.stringify(next ?? null) !== JSON.stringify(current ?? null);
      });

    const wasRejected = existing.status === "REJECTED";
    const wasChangesRequested = existing.status === "CHANGES_REQUESTED";
    const needsReapproval = role === "SELLER" && existing.status === "APPROVED" && contentTouched;

    if (needsReapproval) {
      data.status = "PENDING_APPROVAL";
      data.reviewNotes = "Content updated by the seller. Awaiting re-approval before it returns to the catalogue.";
      data.reviewedAt = null;
      data.publishedAt = null;
    } else if (role === "SELLER" && wasRejected) {
      data.status = "DRAFT";
      data.reviewNotes = null;
      data.reviewedAt = null;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, { role, sessionId: actor.sessionId });
      if (variants) await this.applyVariantPlan(tx, productId, variants);
      if (attributeValues !== undefined) {
        await tx.productAttributeValue.deleteMany({ where: { productId } });
        if (attributeValues.length) {
          await tx.productAttributeValue.createMany({ data: attributeValues.map((value) => ({ productId, ...value })) });
        }
      }
      const saved = await tx.product.update({ where: { id: productId }, data, select: productSelect });
      await tx.productChangeLog.create({
        data: {
          productId,
          actorUserId: actorUserId ?? null,
          actorRole: role,
          action: needsReapproval ? "RESUBMITTED" : "UPDATED",
          summary: needsReapproval
            ? "Content changed on a live listing; it was paused and resubmitted for Admin approval."
            : role === "ADMIN"
              ? variants
                ? `Updated by ANAN Admin with ${variants.length} variants.`
                : "Listing details updated by ANAN Admin."
              : variants
                ? `Saved with ${variants.length} variants.`
                : "Listing details saved.",
          changes: { contentTouched, variants: variants?.length ?? null },
        },
      });
      if (role === "ADMIN") {
        await tx.adminAuditLog.create({
          data: {
            actorUserId: actorUserId!,
            action: "PRODUCT_UPDATED",
            targetType: "PRODUCT",
            targetId: productId,
            metadata: { productName: saved.nameEn },
          },
        });
      }
      await this.recordVersion(tx, productId, needsReapproval ? "RESUBMITTED" : "UPDATED", actorUserId, role, beforeSnapshot);
      return saved;
    });

    return {
      product: this.serialize(updated),
      // Additive, non-blocking: re-checked against the saved name so a
      // rename into a near-duplicate warns even if the lookup was skipped.
      duplicateWarning: await this.duplicateWarningForSeller(existing.sellerId, updated.nameEn, productId),
      message:
        role === "ADMIN"
          ? "Listing updated by ANAN Admin."
          : needsReapproval
            ? "Changes saved and sent for Admin approval. The live page is paused until it is approved again."
            : wasRejected
              ? "Draft updated. Submit it again when it is ready for review."
              : wasChangesRequested
                ? "Changes saved. Submit the listing again for Admin review."
                : "Product saved.",
    };
  }

  /** True when enough detail exists to flag a possible duplicate for this seller. */
  async findDuplicates(authorization: string | undefined, query: { name?: string; excludeId?: string }) {
    const { seller } = await this.sellerContext(authorization);
    return this.findDuplicatesForSeller(seller.id, query);
  }

  /** Admin duplicate check for the seller a listing belongs to. */
  async findDuplicatesOnBehalfOf(sellerId: string, query: { name?: string; excludeId?: string }) {
    return this.findDuplicatesForSeller(sellerId, query);
  }

  private async findDuplicatesForSeller(sellerId: string, query: { name?: string; excludeId?: string }) {
    const name = typeof query.name === "string" ? query.name.trim() : "";
    if (name.length < 3) return { duplicates: [] };
    const excludeId = typeof query.excludeId === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(query.excludeId) ? query.excludeId : "";
    // Near-duplicate warning, not just exact names: score the seller's
    // recent non-archived listings by token overlap (see duplicate-name.ts).
    // Bounded scan; this only drives a non-blocking warning in the builder.
    const rows = await this.prisma.product.findMany({
      where: {
        sellerId,
        status: { not: "ARCHIVED" },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true, nameEn: true, productCode: true, slug: true, status: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const duplicates = rows
      .map((row) => ({ row, score: duplicateNameScore(name, row.nameEn) }))
      .filter((item) => item.score >= DUPLICATE_WARNING_THRESHOLD)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((item) => item.row);
    return { duplicates };
  }

  /**
   * Non-blocking duplicate warning for save/submit responses. Additive field:
   * `duplicateWarning: null` when clear, otherwise the same duplicate rows
   * the lookup endpoint returns plus the name that was checked, so clients
   * can drop a stale warning once the seller edits the name. A failed check
   * must never fail a save that already succeeded, so it degrades to null.
   */
  private async duplicateWarningForSeller(sellerId: string, nameEn: string, excludeId: string) {
    try {
      const { duplicates } = await this.findDuplicatesForSeller(sellerId, { name: nameEn, excludeId });
      if (!duplicates.length) return null;
      return {
        message: "Possible duplicate product in your store. Check the old listing before you continue.",
        nameEn,
        duplicates,
      };
    } catch {
      return null;
    }
  }

  /** Moves Media Studio staging rows onto a newly created product. */
  private async attachStagedMedia(
    tx: Prisma.TransactionClient,
    input: { ownerUserId?: string; scope: "SELLER" | "ADMIN"; token?: string; productId: string; colourNames: string[] },
  ) {
    if (!input.ownerUserId || !input.token) return;
    const rows = await tx.productMediaUpload.findMany({
      where: { ownerUserId: input.ownerUserId, scope: input.scope, token: input.token },
      orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    });
    if (!rows.length) return;
    const canonical = new Map<string, string>();
    for (const colour of input.colourNames) {
      if (colour.trim()) canonical.set(colour.trim().toLowerCase(), colour.trim());
    }
    const primaryIndex = rows.findIndex((row) => row.isPrimary);
    for (const [index, row] of rows.entries()) {
      await tx.productImage.create({
        data: {
          productId: input.productId,
          storageKey: row.storageKey,
          contentType: row.contentType,
          sizeBytes: row.sizeBytes,
          altText: row.altText,
          colorName: row.colorName ? canonical.get(row.colorName.trim().toLowerCase()) ?? null : null,
          sortOrder: index,
          isPrimary: (primaryIndex === -1 ? 0 : primaryIndex) === index,
          status: "APPROVED",
          reviewedAt: new Date(),
        },
      });
    }
    await tx.productMediaUpload.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  }

  async submit(authorization: string | undefined, productId: string) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, sellerId: seller.id },
      select: {
        id: true,
        status: true,
        nameEn: true,
        seoTitle: true,
        seoDescription: true,
        shortDescriptionEn: true,
        descriptionEn: true,
        images: { select: { altText: true, isPrimary: true } },
        _count: { select: { images: true } },
      },
    });
    if (!product) throw new NotFoundException("Product not found in your store.");
    if (product.status !== "DRAFT" && product.status !== "REJECTED" && product.status !== "CHANGES_REQUESTED") {
      throw new ConflictException("Only draft, changes-requested or rejected products can be submitted for review.");
    }
    if (product._count.images < 1) throw new ConflictException("Add at least one product image before submitting for review.");
    if (!product.images.some((image) => image.isPrimary)) throw new ConflictException("Choose a default product picture before submitting for review.");
    // SEO + media text checks: search results and screen readers read these,
    // so a listing without them cannot be approved as-is.
    const problems = seoBlockers(product);
    if (product.images.some((image) => !image.altText?.trim())) {
      problems.push("Every product image needs alt text before submission.");
    }
    if (problems.length) throw new ConflictException(problems.join(" "));
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, { role: "SELLER", sessionId });
      // Auto-assign the configured default reviewer, if any.
      const policyRow = (tx.platformPolicy?.findUnique ? await tx.platformPolicy.findUnique({ where: { key: "product.review.settings" }, select: { value: true } }).catch(() => null) : null);
      const defaultReviewerUserId = (policyRow?.value as any)?.defaultReviewerUserId ?? null;
      const saved = await tx.product.update({
        where: { id: productId },
        data: {
          status: "PENDING_APPROVAL",
          reviewNotes: null,
          reviewedAt: null,
          ...(defaultReviewerUserId ? { assignedReviewerId: defaultReviewerUserId, assignedAt: new Date() } : {}),
        },
        select: productSelect,
      });
      // Resolve all open review items on resubmit.
      await tx.productReviewItem.updateMany({
        where: { productId, resolvedAt: null },
        data: { resolvedAt: new Date() },
      });
      // Notify Admin reviewers that a listing is awaiting review.
      if (tx.adminNotification?.create) {
        await tx.adminNotification.create({
          data: {
            type: "PRODUCT_SUBMITTED",
            title: "Product submitted for review",
            message: `${product.nameEn} was submitted for approval.`,
            targetType: "PRODUCT",
            targetId: productId,
            dedupeKey: `product-submitted:${productId}:${Date.now()}`,
          },
        }).catch(() => undefined);
      }
      await tx.productChangeLog.create({
        data: { productId, actorUserId: userId, actorRole: "SELLER", action: "SUBMITTED", summary: "Submitted for Admin approval." },
      });
      await this.recordVersion(tx, productId, "SUBMITTED", userId, "SELLER");
      return saved;
    });
    return {
      product: this.serialize(updated),
      message: "Submitted for Admin review. It becomes public after approval.",
      duplicateWarning: await this.duplicateWarningForSeller(seller.id, product.nameEn, productId),
    };
  }

  async archive(authorization: string | undefined, productId: string) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true, status: true } });
    if (!product) throw new NotFoundException("Product not found in your store.");
    if (product.status === "ARCHIVED") throw new ConflictException("This product is already archived.");
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, { role: "SELLER", sessionId });
      const saved = await tx.product.update({
        where: { id: productId },
        data: { status: "ARCHIVED", publishedAt: null },
        select: productSelect,
      });
      await tx.productChangeLog.create({
        data: { productId, actorUserId: userId, actorRole: "SELLER", action: "ARCHIVED", summary: "Archived by the seller." },
      });
      await this.recordVersion(tx, productId, "ARCHIVED", userId, "SELLER");
      return saved;
    });
    return { product: this.serialize(updated), message: "Product archived and removed from the public catalogue." };
  }

  async restore(authorization: string | undefined, productId: string) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true, status: true } });
    if (!product) throw new NotFoundException("Product not found in your store.");
    if (product.status !== "ARCHIVED") throw new ConflictException("Only archived products can be restored.");
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, { role: "SELLER", sessionId });
      const saved = await tx.product.update({
        where: { id: productId },
        data: { status: "DRAFT", reviewNotes: null, reviewedAt: null },
        select: productSelect,
      });
      await tx.productChangeLog.create({
        data: { productId, actorUserId: userId, actorRole: "SELLER", action: "RESTORED", summary: "Restored as a draft." },
      });
      await this.recordVersion(tx, productId, "RESTORED", userId, "SELLER");
      return saved;
    });
    return { product: this.serialize(updated), message: "Product restored as a draft. Submit it for review when ready." };
  }

  /**
   * Delete a listing for good. A product that a customer already bought keeps
   * its order history, so it can only be archived. Everything else the seller
   * owns on the listing is removed with it.
   */
  async remove(authorization: string | undefined, productId: string) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, sellerId: seller.id },
      select: { id: true, nameEn: true, status: true, _count: { select: { orderItems: true } } },
    });
    if (!product) throw new NotFoundException("Product not found in your store.");
    if (product._count.orderItems > 0) {
      throw new ConflictException("This product has customer orders, so it cannot be deleted. Archive it to hide it from the catalogue.");
    }
    if (product.status === "PENDING_APPROVAL") {
      throw new ConflictException("This listing is waiting for Admin review. Archive it, or wait for the review before you delete it.");
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.guardWrite(tx, { role: "SELLER", sessionId });
        await tx.cartItem.deleteMany({ where: { productId } });
        await tx.wishlistItem.deleteMany({ where: { productId } });
        await tx.productReview.deleteMany({ where: { productId } });
        await tx.productAttributeValue.deleteMany({ where: { productId } });
        await tx.productImage.deleteMany({ where: { productId } });
        await tx.productVariant.deleteMany({ where: { productId } });
        await tx.productChangeLog.deleteMany({ where: { productId } });
        await tx.productVersion.deleteMany({ where: { productId } });
        await tx.product.delete({ where: { id: productId } });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        throw new ConflictException("This listing is linked to other records and cannot be deleted. Archive it instead.");
      }
      throw error;
    }
    return { id: productId, actorUserId: userId, message: `“${product.nameEn}” was deleted from your store.` };
  }

  /**
   * Applies a planned colour × size table to the saved variants. Existing
   * variant ids are kept because carts and order lines point at them; removed
   * combinations are deleted only when no order line references them.
   */
  private async applyVariantPlan(tx: Prisma.TransactionClient, productId: string, variants: PlannedVariant[]) {
    const current = await tx.productVariant.findMany({
      where: { productId },
      select: { id: true, colorName: true, size: true, _count: { select: { orderItems: true } } },
    });
    const keyOf = (colorName: string, size: string) => `${colorName.trim().toLowerCase()}::${size.trim().toLowerCase()}`;
    const plannedKeys = new Set(variants.map((variant) => keyOf(variant.colorName, variant.size)));
    const removed = current.filter((row) => !plannedKeys.has(keyOf(row.colorName, row.size)));
    const blocked = removed.find((row) => row._count.orderItems > 0);
    if (blocked) {
      throw new ConflictException(
        `Variant ${blocked.colorName} / ${blocked.size} appears in customer orders and cannot be removed. Set its stock to 0 instead.`,
      );
    }
    if (removed.length) await tx.productVariant.deleteMany({ where: { id: { in: removed.map((row) => row.id) } } });
    const currentByKey = new Map(current.map((row) => [keyOf(row.colorName, row.size), row.id]));
    for (const variant of variants) {
      const existingId = currentByKey.get(keyOf(variant.colorName, variant.size));
      if (existingId) await tx.productVariant.update({ where: { id: existingId }, data: variant });
      else await tx.productVariant.create({ data: { productId, ...variant } });
    }
  }

  /**
   * Writes the next immutable content snapshot for a listing. The product row
   * is locked first so two concurrent changes cannot allocate the same version
   * number. `before` lets the caller record the changed fields in `changed`.
   */
  async recordVersion(
    tx: Prisma.TransactionClient,
    productId: string,
    action: string,
    actorUserId: string | undefined,
    actorRole: "SELLER" | "ADMIN",
    before?: ProductSnapshot | null,
  ) {
    await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${productId} FOR UPDATE`;
    const latest = await tx.productVersion.findFirst({
      where: { productId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const snapshot = await readProductSnapshot(tx, productId);
    if (!snapshot) return;
    const diff = before ? productSnapshotDiff(before, snapshot) : {};
    await tx.productVersion.create({
      data: {
        productId,
        version: (latest?.version ?? 0) + 1,
        action,
        actorRole,
        actorUserId: actorUserId ?? null,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        ...(Object.keys(diff).length ? { changed: diff as unknown as Prisma.InputJsonValue } : {}),
      },
    });
  }

  private async listVersions(productId: string) {
    const versions = await this.prisma.productVersion.findMany({
      where: { productId },
      orderBy: { version: "desc" },
      select: {
        id: true,
        version: true,
        action: true,
        actorRole: true,
        changed: true,
        snapshot: true,
        createdAt: true,
        actor: { select: { id: true, email: true } },
      },
    });
    return { versions };
  }

  async versions(authorization: string | undefined, productId: string) {
    const { seller } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found in your store.");
    return this.listVersions(productId);
  }

  /** Admin read of version history for any listing. */
  async versionsOnBehalfOf(productId: string) {
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found.");
    return this.listVersions(productId);
  }

  async restoreVersion(authorization: string | undefined, productId: string, versionNumber: number) {
    const { seller, userId, sessionId } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true, status: true } });
    if (!product) throw new NotFoundException("Product not found in your store.");
    if (product.status === "ARCHIVED") throw new ConflictException("Restore this archived product before restoring an older version.");
    if (product.status === "SUSPENDED") {
      throw new ConflictException("ANAN Admin suspended this listing. Contact seller support before restoring a version.");
    }
    return this.applyVersionRestore(productId, versionNumber, { actorUserId: userId, role: "SELLER", sessionId });
  }

  /** Admin restore of any listing; the listing status stays unchanged. */
  async restoreVersionOnBehalfOf(productId: string, actorUserId: string, versionNumber: number, sessionId: string) {
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found.");
    return this.applyVersionRestore(productId, versionNumber, { actorUserId, role: "ADMIN", sessionId });
  }

  private async applyVersionRestore(
    productId: string,
    versionNumber: number,
    actor: { actorUserId: string | undefined; role: "SELLER" | "ADMIN"; sessionId: string },
  ) {
    if (!Number.isInteger(versionNumber) || versionNumber < 1) throw new ConflictException("Choose a valid version to restore.");
    const version = await this.prisma.productVersion.findFirst({
      where: { productId, version: versionNumber },
      select: { version: true, snapshot: true },
    });
    if (!version) throw new NotFoundException("Product version not found.");
    const existing = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { ...UPDATE_EXISTING_SELECT, stockOnHand: true },
    });
    if (!existing) throw new NotFoundException("Product not found.");
    const restored = sanitizeProductSnapshot(version.snapshot);
    await this.requireActiveCategory(restored.categoryId);
    this.validatePricing(restored.pricePaisa, restored.compareAtPricePaisa, restored.costPricePaisa);
    const attributes = restored.attributes === null ? null : normalizeAttributes(restored.attributes);
    const sizeChart = restored.sizeChart === null ? null : normalizeSizeChart(restored.sizeChart);
    const attributeValues = await this.validateAttributeValues(restored.categoryId, restored.attributeValues, true);
    // Stock is operational: a variant that still exists keeps its current
    // stock, and only a re-created combination takes the old snapshot number.
    const currentVariants = await this.prisma.productVariant.findMany({
      where: { productId },
      select: { colorName: true, size: true, stockOnHand: true },
    });
    const stockByKey = new Map(
      currentVariants.map((variant) => [`${variant.colorName.trim().toLowerCase()}::${variant.size.trim().toLowerCase()}`, variant.stockOnHand]),
    );
    const variants = await this.planVariants(
      existing.productCode,
      restored.variants.map((variant) => ({
        colorName: variant.colorName,
        colorHex: variant.colorHex,
        size: variant.size,
        sku: variant.sku,
        barcode: variant.barcode,
        pricePaisa: variant.pricePaisa,
        stockOnHand: stockByKey.get(`${variant.colorName.toLowerCase()}::${variant.size.toLowerCase()}`) ?? variant.stockOnHand,
      })),
      productId,
    );
    const beforeSnapshot = await readProductSnapshot(this.prisma, productId);
    const needsReapproval = actor.role === "SELLER" && existing.status === "APPROVED";
    const data: Prisma.ProductUpdateInput = {
      nameEn: restored.nameEn,
      nameBn: restored.nameBn,
      category: { connect: { id: restored.categoryId } },
      brand: restored.brand,
      shortDescriptionEn: restored.shortDescriptionEn,
      shortDescriptionBn: restored.shortDescriptionBn,
      descriptionEn: restored.descriptionEn,
      descriptionBn: restored.descriptionBn,
      tags: restored.tags.slice(0, 20),
      searchKeywords: restored.searchKeywords,
      productType: restored.productType,
      visibility: restored.visibility,
      pricePaisa: BigInt(restored.pricePaisa),
      compareAtPricePaisa: restored.compareAtPricePaisa === null ? null : BigInt(restored.compareAtPricePaisa),
      costPricePaisa: restored.costPricePaisa === null ? null : BigInt(restored.costPricePaisa),
      weightGrams: restored.weightGrams,
      lengthMm: restored.lengthMm,
      widthMm: restored.widthMm,
      heightMm: restored.heightMm,
      shippingClass: restored.shippingClass,
      manufacturer: restored.manufacturer,
      countryOfOrigin: restored.countryOfOrigin,
      warrantyDays: restored.warrantyDays,
      returnDays: restored.returnDays,
      returnEligible: restored.returnEligible,
      videoUrl: restored.videoUrl,
      seoTitle: restored.seoTitle,
      seoDescription: restored.seoDescription,
      attributes: attributes ? (attributes as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      sizeChart: sizeChart ? (sizeChart as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      ...(variants.length ? { stockOnHand: variants.reduce((sum, variant) => sum + variant.stockOnHand, 0) } : {}),
      ...(needsReapproval
        ? {
            status: "PENDING_APPROVAL",
            reviewNotes: "An earlier version was restored by the seller. Awaiting re-approval before it returns to the catalogue.",
            reviewedAt: null,
            publishedAt: null,
          }
        : {}),
    };

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, { role: actor.role, sessionId: actor.sessionId });
      await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${productId} FOR UPDATE`;
      await this.applyVariantPlan(tx, productId, variants);
      await tx.productAttributeValue.deleteMany({ where: { productId } });
      if (attributeValues.length) {
        await tx.productAttributeValue.createMany({ data: attributeValues.map((value) => ({ productId, ...value })) });
      }
      const saved = await tx.product.update({ where: { id: productId }, data, select: productSelect });
      await tx.productChangeLog.create({
        data: {
          productId,
          actorUserId: actor.actorUserId ?? null,
          actorRole: actor.role,
          action: "VERSION_RESTORED",
          summary: needsReapproval
            ? `Restored version V${versionNumber}; the live page is paused for Admin approval.`
            : `Restored version V${versionNumber}.`,
          changes: { version: versionNumber, reapproval: needsReapproval },
        },
      });
      if (actor.role === "ADMIN") {
        await tx.adminAuditLog.create({
          data: {
            actorUserId: actor.actorUserId!,
            action: "PRODUCT_VERSION_RESTORED",
            targetType: "PRODUCT",
            targetId: productId,
            metadata: { productName: saved.nameEn, version: versionNumber },
          },
        });
      }
      await this.recordVersion(tx, productId, "RESTORED", actor.actorUserId, actor.role, beforeSnapshot);
      return saved;
    });

    return {
      product: this.serialize(updated),
      message:
        actor.role === "ADMIN"
          ? `Listing restored to version V${versionNumber}.`
          : needsReapproval
            ? `Restored to version V${versionNumber} and sent for Admin approval. The live page is paused until it is approved again.`
            : `Restored to version V${versionNumber}.`,
    };
  }

  async changeLog(authorization: string | undefined, productId: string) {
    const { seller } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found in your store.");
    const logs = await this.prisma.productChangeLog.findMany({
      where: { productId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, actorRole: true, action: true, summary: true, createdAt: true },
    });
    return { logs: logs.map((log) => ({ ...log, createdAt: log.createdAt.toISOString() })) };
  }

  async reviewItems(authorization: string | undefined, productId: string) {
    const { seller } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found in your store.");
    const items = await this.prisma.productReviewItem.findMany({
      where: { productId },
      orderBy: { createdAt: "asc" },
    });
    return { items };
  }

  async suspensionResponse(authorization: string | undefined, productId: string, message: string) {
    const { seller, sessionId } = await this.sellerContext(authorization);
    const product = await this.prisma.product.findFirst({ where: { id: productId, sellerId: seller.id }, select: { id: true } });
    if (!product) throw new NotFoundException("Product not found in your store.");
    const suspension = await this.prisma.productSuspension.findFirst({
      where: { productId, reinstatedAt: null },
      orderBy: { suspendedAt: "desc" },
    });
    if (!suspension) throw new NotFoundException("No active suspension for this product.");
    return this.prisma.$transaction(async (tx) => {
      await this.guardWrite(tx, { role: "SELLER", sessionId });
      return tx.productSuspension.update({
        where: { id: suspension.id },
        data: { sellerResponse: message },
      });
    });
  }
}
