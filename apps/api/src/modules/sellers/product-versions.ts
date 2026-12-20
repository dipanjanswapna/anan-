import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PRODUCT_TYPES, PRODUCT_VISIBILITIES } from "./dto/product.dto";

/**
 * Product revision snapshots.
 *
 * A snapshot records the listing content a save produced: text fields, pricing,
 * shipping facts, specifications, category attribute values and variants. Stock
 * and images are not rolled back by a restore, and the live status follows the
 * normal approval rules.
 */

export const SNAPSHOT_PRODUCT_SELECT = {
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
  pricePaisa: true,
  compareAtPricePaisa: true,
  costPricePaisa: true,
  stockOnHand: true,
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
  status: true,
} satisfies Prisma.ProductSelect;

export type ProductSnapshot = {
  nameEn: string;
  nameBn: string | null;
  categoryId: string;
  brand: string | null;
  shortDescriptionEn: string | null;
  shortDescriptionBn: string | null;
  descriptionEn: string | null;
  descriptionBn: string | null;
  tags: string[];
  searchKeywords: string | null;
  productType: string;
  visibility: string;
  pricePaisa: string;
  compareAtPricePaisa: string | null;
  costPricePaisa: string | null;
  stockOnHand: number;
  weightGrams: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  shippingClass: string | null;
  manufacturer: string | null;
  countryOfOrigin: string | null;
  warrantyDays: number | null;
  returnDays: number | null;
  returnEligible: boolean;
  videoUrl: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  attributes: unknown;
  sizeChart: unknown;
  status: string;
  variants: {
    colorName: string;
    colorHex: string;
    size: string;
    sku: string;
    barcode: string;
    pricePaisa: string | null;
    stockOnHand: number;
    sortOrder: number;
  }[];
  attributeValues: { attributeId: string; value: string }[];
};

type SnapshotClient = Pick<Prisma.TransactionClient, "product" | "productVariant" | "productAttributeValue">;

/** Reads and normalises the current listing content into a JSON-safe snapshot. */
export async function readProductSnapshot(client: SnapshotClient, productId: string): Promise<ProductSnapshot | null> {
  const product = await client.product.findUnique({ where: { id: productId }, select: SNAPSHOT_PRODUCT_SELECT });
  if (!product) return null;
  const [variants, attributeValues] = await Promise.all([
    client.productVariant.findMany({
      where: { productId },
      orderBy: [{ sortOrder: "asc" }, { size: "asc" }],
      select: { colorName: true, colorHex: true, size: true, sku: true, barcode: true, pricePaisa: true, stockOnHand: true, sortOrder: true },
    }),
    client.productAttributeValue.findMany({ where: { productId }, select: { attributeId: true, value: true } }),
  ]);
  return {
    nameEn: product.nameEn,
    nameBn: product.nameBn,
    categoryId: product.categoryId,
    brand: product.brand,
    shortDescriptionEn: product.shortDescriptionEn,
    shortDescriptionBn: product.shortDescriptionBn,
    descriptionEn: product.descriptionEn,
    descriptionBn: product.descriptionBn,
    tags: product.tags ?? [],
    searchKeywords: product.searchKeywords,
    productType: product.productType,
    visibility: product.visibility,
    pricePaisa: product.pricePaisa.toString(),
    compareAtPricePaisa: product.compareAtPricePaisa?.toString() ?? null,
    costPricePaisa: product.costPricePaisa?.toString() ?? null,
    stockOnHand: product.stockOnHand,
    weightGrams: product.weightGrams,
    lengthMm: product.lengthMm,
    widthMm: product.widthMm,
    heightMm: product.heightMm,
    shippingClass: product.shippingClass,
    manufacturer: product.manufacturer,
    countryOfOrigin: product.countryOfOrigin,
    warrantyDays: product.warrantyDays,
    returnDays: product.returnDays,
    returnEligible: product.returnEligible,
    videoUrl: product.videoUrl,
    seoTitle: product.seoTitle,
    seoDescription: product.seoDescription,
    attributes: product.attributes ?? null,
    sizeChart: product.sizeChart ?? null,
    status: product.status,
    variants: variants.map((variant) => ({
      colorName: variant.colorName,
      colorHex: variant.colorHex,
      size: variant.size,
      sku: variant.sku,
      barcode: variant.barcode,
      pricePaisa: variant.pricePaisa?.toString() ?? null,
      stockOnHand: variant.stockOnHand,
      sortOrder: variant.sortOrder,
    })),
    attributeValues: attributeValues.map((row) => ({ attributeId: row.attributeId, value: row.value })),
  };
}

/** Changed top-level fields between two snapshots, newest value included. */
export function productSnapshotDiff(before: ProductSnapshot | null, after: ProductSnapshot | null): Record<string, { from: unknown; to: unknown }> {
  const changed: Record<string, { from: unknown; to: unknown }> = {};
  if (!before || !after) return changed;
  for (const key of Object.keys(after) as (keyof ProductSnapshot)[]) {
    const from = before[key];
    const to = after[key];
    const same = typeof from === "object" || typeof to === "object" ? JSON.stringify(from ?? null) === JSON.stringify(to ?? null) : from === to;
    if (!same) changed[key] = { from: from ?? null, to: to ?? null };
  }
  return changed;
}

export type RestoredProductContent = {
  nameEn: string;
  nameBn: string | null;
  categoryId: string;
  brand: string | null;
  shortDescriptionEn: string | null;
  shortDescriptionBn: string | null;
  descriptionEn: string | null;
  descriptionBn: string | null;
  tags: string[];
  searchKeywords: string | null;
  productType: (typeof PRODUCT_TYPES)[number];
  visibility: (typeof PRODUCT_VISIBILITIES)[number];
  pricePaisa: number;
  compareAtPricePaisa: number | null;
  costPricePaisa: number | null;
  weightGrams: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  shippingClass: string | null;
  manufacturer: string | null;
  countryOfOrigin: string | null;
  warrantyDays: number | null;
  returnDays: number | null;
  returnEligible: boolean;
  videoUrl: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  attributes: unknown;
  sizeChart: unknown;
  attributeValues: { attributeId: string; value: string }[];
  variants: {
    colorName: string;
    colorHex: string;
    size: string;
    sku: string;
    barcode: string;
    pricePaisa: number | null;
    stockOnHand: number;
  }[];
};

/**
 * Validates a stored snapshot before a restore writes it back. A corrupted or
 * hand-edited row is refused instead of reaching the listing.
 */
export function sanitizeProductSnapshot(raw: unknown): RestoredProductContent {
  if (!raw || typeof raw !== "object") throw new ConflictException("This version cannot be restored.");
  const row = raw as Record<string, unknown>;

  const requiredText = (value: unknown, min: number, max: number, message: string) => {
    if (typeof value !== "string") throw new ConflictException(message);
    const trimmed = value.trim();
    if (trimmed.length < min || trimmed.length > max) throw new ConflictException(message);
    return trimmed;
  };
  const nullableText = (value: unknown, max: number) => {
    if (value === null || value === undefined) return null;
    if (typeof value !== "string") throw new ConflictException("This version contains an invalid value.");
    const trimmed = value.trim();
    if (trimmed.length > max) throw new ConflictException("This version contains a value that is too long.");
    return trimmed || null;
  };
  const nullableInt = (value: unknown, min: number, max: number) => {
    if (value === null || value === undefined) return null;
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      throw new ConflictException("This version contains an invalid number.");
    }
    return value;
  };
  const money = (value: unknown, min: number, max: number, nullable: boolean) => {
    if (value === null || value === undefined) {
      if (nullable) return null;
      throw new ConflictException("This version has no valid price.");
    }
    const numeric = typeof value === "string" ? Number(value) : value;
    if (typeof numeric !== "number" || !Number.isInteger(numeric) || numeric < min || numeric > max) {
      throw new ConflictException("This version contains an invalid price.");
    }
    return numeric;
  };

  const nameEn = requiredText(row.nameEn, 3, 160, "This version has no valid product name.");
  const categoryId = requiredText(row.categoryId, 1, 64, "This version has no valid category.");
  const productType = row.productType;
  if (typeof productType !== "string" || !(PRODUCT_TYPES as readonly string[]).includes(productType)) {
    throw new ConflictException("This version has an invalid product type.");
  }
  const visibility = row.visibility;
  if (typeof visibility !== "string" || !(PRODUCT_VISIBILITIES as readonly string[]).includes(visibility)) {
    throw new ConflictException("This version has an invalid visibility value.");
  }

  const rawTags = row.tags;
  if (rawTags !== undefined && rawTags !== null && !Array.isArray(rawTags)) throw new ConflictException("This version has an invalid tag list.");
  const tags = ((rawTags as unknown[]) ?? []).map((tag) => {
    if (typeof tag !== "string") throw new ConflictException("This version has an invalid tag.");
    const trimmed = tag.trim();
    if (trimmed.length > 40) throw new ConflictException("This version has a tag that is too long.");
    return trimmed;
  }).filter(Boolean);

  const rawAttributes = row.attributes;
  if (rawAttributes !== undefined && rawAttributes !== null && !Array.isArray(rawAttributes)) {
    throw new ConflictException("This version has invalid specifications.");
  }
  if (Array.isArray(rawAttributes) && rawAttributes.length > 40) throw new ConflictException("This version has too many specification rows.");
  const rawSizeChart = row.sizeChart;
  if (rawSizeChart !== undefined && rawSizeChart !== null && typeof rawSizeChart !== "object") {
    throw new ConflictException("This version has an invalid size chart.");
  }

  const rawAttributeValues = row.attributeValues ?? [];
  if (!Array.isArray(rawAttributeValues) || rawAttributeValues.length > 100) {
    throw new ConflictException("This version has invalid category attribute values.");
  }
  const attributeValues = rawAttributeValues.map((entry) => {
    if (!entry || typeof entry !== "object") throw new ConflictException("This version has invalid category attribute values.");
    const attributeId = (entry as { attributeId?: unknown }).attributeId;
    const value = (entry as { value?: unknown }).value;
    if (typeof attributeId !== "string" || attributeId.length < 1 || attributeId.length > 64) {
      throw new ConflictException("This version has invalid category attribute values.");
    }
    if (typeof value !== "string" || value.length > 1000) throw new ConflictException("This version has invalid category attribute values.");
    return { attributeId, value };
  });

  const rawVariants = row.variants ?? [];
  if (!Array.isArray(rawVariants) || rawVariants.length > 80) throw new ConflictException("This version has an invalid variant list.");
  const combinations = new Set<string>();
  const skus = new Set<string>();
  const barcodes = new Set<string>();
  const variants = rawVariants.map((entry) => {
    if (!entry || typeof entry !== "object") throw new ConflictException("This version has an invalid variant.");
    const variant = entry as Record<string, unknown>;
    const colorName = requiredText(variant.colorName, 1, 40, "This version has a variant without a colour.");
    const colorHex = typeof variant.colorHex === "string" ? variant.colorHex.toUpperCase() : "";
    if (!/^#[0-9A-F]{6}$/.test(colorHex)) throw new ConflictException("This version has a variant with an invalid colour.");
    const size = requiredText(variant.size, 1, 20, "This version has a variant without a size.");
    const sku = requiredText(variant.sku, 1, 64, "This version has a variant without a SKU.");
    const barcode = requiredText(variant.barcode, 8, 32, "This version has a variant without a barcode.");
    if (!/^\d{8,14}$/.test(barcode)) throw new ConflictException("This version has a variant with an invalid barcode.");
    const combination = `${colorName.toLowerCase()}::${size.toLowerCase()}`;
    if (combinations.has(combination)) throw new ConflictException("This version has a duplicate colour and size variant.");
    if (skus.has(sku)) throw new ConflictException("This version has a duplicate SKU.");
    if (barcodes.has(barcode)) throw new ConflictException("This version has a duplicate barcode.");
    combinations.add(combination);
    skus.add(sku);
    barcodes.add(barcode);
    const pricePaisa = variant.pricePaisa === null || variant.pricePaisa === undefined ? null : money(variant.pricePaisa, 100, 1_000_000_000, true);
    const stockOnHand = nullableInt(variant.stockOnHand, 0, 1_000_000) ?? 0;
    return { colorName, colorHex, size, sku, barcode, pricePaisa, stockOnHand };
  });

  return {
    nameEn,
    nameBn: nullableText(row.nameBn, 160),
    categoryId,
    brand: nullableText(row.brand, 80),
    shortDescriptionEn: nullableText(row.shortDescriptionEn, 400),
    shortDescriptionBn: nullableText(row.shortDescriptionBn, 400),
    descriptionEn: nullableText(row.descriptionEn, 5000),
    descriptionBn: nullableText(row.descriptionBn, 5000),
    tags,
    searchKeywords: nullableText(row.searchKeywords, 300),
    productType: productType as RestoredProductContent["productType"],
    visibility: visibility as RestoredProductContent["visibility"],
    pricePaisa: money(row.pricePaisa, 100, 1_000_000_000, false) as number,
    compareAtPricePaisa: money(row.compareAtPricePaisa, 100, 1_000_000_000, true),
    costPricePaisa: money(row.costPricePaisa, 0, 1_000_000_000, true),
    weightGrams: nullableInt(row.weightGrams, 1, 1_000_000),
    lengthMm: nullableInt(row.lengthMm, 1, 100_000),
    widthMm: nullableInt(row.widthMm, 1, 100_000),
    heightMm: nullableInt(row.heightMm, 1, 100_000),
    shippingClass: nullableText(row.shippingClass, 60),
    manufacturer: nullableText(row.manufacturer, 120),
    countryOfOrigin: nullableText(row.countryOfOrigin, 80),
    warrantyDays: nullableInt(row.warrantyDays, 0, 3650),
    returnDays: nullableInt(row.returnDays, 1, 90),
    returnEligible: row.returnEligible !== false,
    videoUrl: nullableText(row.videoUrl, 500),
    seoTitle: nullableText(row.seoTitle, 70),
    seoDescription: nullableText(row.seoDescription, 320),
    attributes: rawAttributes ?? null,
    sizeChart: rawSizeChart ?? null,
    attributeValues,
    variants,
  };
}
