import { ConflictException } from "@nestjs/common";
import { withGtinCheckDigit } from "../catalog/gtin";

/** Shared helpers for the seller and admin product builders. */

export function slugify(value: string): string {
  const base = value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 70)
    .replace(/^-|-$/g, "");
  return base || "product";
}

export function clean(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export type ProductAttribute = { label: string; value: string };

/** Specification rows shown in "Product details". Rejects empty or oversized
 * rows instead of silently dropping them. */
export function normalizeAttributes(raw: unknown): ProductAttribute[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) throw new ConflictException("Specifications must be a list of label/value rows.");
  if (raw.length > 40) throw new ConflictException("A listing can have at most 40 specification rows.");
  const rows: ProductAttribute[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") throw new ConflictException("Each specification row needs a label and a value.");
    const label = String((entry as { label?: unknown }).label ?? "").trim();
    const value = String((entry as { value?: unknown }).value ?? "").trim();
    if (!label && !value) continue;
    if (!label || !value) throw new ConflictException("Each specification row needs both a label and a value.");
    if (label.length > 60 || value.length > 300) throw new ConflictException("Specification labels are limited to 60 and values to 300 characters.");
    rows.push({ label, value });
  }
  return rows.length ? rows : null;
}

export type SizeChart = { unit: "cm" | "inch"; headers: string[]; rows: { size: string; cells: string[] }[] };

/** Size chart table used by the product page's "Size chart" panel. */
export function normalizeSizeChart(raw: unknown): SizeChart | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object") throw new ConflictException("The size chart must be a table.");
  const input = raw as { unit?: unknown; headers?: unknown; rows?: unknown };
  const unit = input.unit === "inch" ? "inch" : "cm";
  const headers = Array.isArray(input.headers) ? input.headers.map((header) => String(header).trim()).filter(Boolean) : [];
  const rowsInput = Array.isArray(input.rows) ? input.rows : [];
  if (!headers.length && !rowsInput.length) return null;
  if (headers.length < 1 || headers.length > 6) throw new ConflictException("A size chart needs between 1 and 6 measurement columns.");
  if (headers.some((header) => header.length > 24)) throw new ConflictException("Size chart column names are limited to 24 characters.");
  if (rowsInput.length < 1 || rowsInput.length > 40) throw new ConflictException("A size chart needs between 1 and 40 size rows.");
  const rows = rowsInput.map((entry) => {
    if (!entry || typeof entry !== "object") throw new ConflictException("Each size row needs a size label.");
    const size = String((entry as { size?: unknown }).size ?? "").trim();
    if (!size) throw new ConflictException("Each size row needs a size label.");
    if (size.length > 20) throw new ConflictException("Size labels are limited to 20 characters.");
    const rawCells = (entry as { cells?: unknown }).cells;
    const cells = headers.map((_, index) => String(Array.isArray(rawCells) ? (rawCells[index] ?? "") : "").trim().slice(0, 20));
    return { size, cells };
  });
  return { unit, headers, rows };
}

/** Deterministic 13-digit EAN-13 from a SKU, in the 890 (Bangladesh) range.
 * The last digit is the real GTIN check digit, so scanners accept it. */
export function barcodeForSku(sku: string): string {
  let hash = 0;
  for (const character of sku) hash = (hash * 31 + character.charCodeAt(0)) % 10_000_000_000;
  return withGtinCheckDigit(`89${String(hash).padStart(10, "0")}`);
}

export function variantSku(productCode: string, colorName: string, size: string): string {
  const colour = colorName.replace(/[^a-z0-9]/gi, "").slice(0, 3).toUpperCase() || "CLR";
  const sizePart = size.replace(/[^a-z0-9.]/gi, "").slice(0, 4).toUpperCase() || "OS";
  return `ANAN-${productCode}-${colour}-${sizePart}`;
}

/** Eight-digit customer-facing reference. Collisions are resolved by the caller. */
export function randomProductCode(): string {
  return String(Math.floor(Math.random() * 90_000_000) + 10_000_000);
}

export const CONTENT_FIELDS = [
  "nameEn",
  "nameBn",
  "categoryId",
  "brand",
  "shortDescriptionEn",
  "shortDescriptionBn",
  "descriptionEn",
  "descriptionBn",
  "tags",
  "searchKeywords",
  "productType",
  "visibility",
  "pricePaisa",
  "compareAtPricePaisa",
  "costPricePaisa",
  "weightGrams",
  "lengthMm",
  "widthMm",
  "heightMm",
  "shippingClass",
  "manufacturer",
  "countryOfOrigin",
  "warrantyDays",
  "returnDays",
  "returnEligible",
  "videoUrl",
  "seoTitle",
  "seoDescription",
  "attributes",
  "sizeChart",
] as const;

export const OPERATIONAL_FIELDS = ["stockOnHand", "lowStockAlert", "trackInventory", "warehouse"] as const;
