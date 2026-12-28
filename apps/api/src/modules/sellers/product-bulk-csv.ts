import type { CreateProductDto } from "./dto/product.dto";
import { normalizeProductName } from "./duplicate-name";

/**
 * Seller bulk CSV (KI-095): export of the seller's own products and import
 * that creates DRAFT products only, through the same single-product create
 * path as Product Studio. This module is the pure half — parsing, bounds
 * and row validation mirroring CreateProductDto — so it can be unit-tested
 * without a database. Money stays integer paisa; a file can never set the
 * seller, status, product code or slug (those columns are read and
 * ignored, with a warning), and nothing here approves or publishes.
 *
 * Why CSV import/export and not bulk price/stock edit first: import reuses
 * the existing create transaction (session guard, category chain, pricing,
 * duplicate warning, version history) once per row, so a bad row can only
 * fail itself and a good row can only become a private draft. A bulk edit
 * of live listings would need its own re-approval semantics per field
 * (price is content, stock is operational) and is a separate slice.
 */

export const BULK_CSV_MAX_BYTES = 262_144; // 256 KB, safely under the 1 MB JSON body limit
export const BULK_CSV_MAX_ROWS = 100;
export const BULK_CSV_EXPORT_MAX = 1000;

/** Export column order; import accepts the same names in any order. */
export const BULK_CSV_COLUMNS = [
  "productCode",
  "status",
  "slug",
  "nameEn",
  "nameBn",
  "brand",
  "categoryId",
  "categorySlug",
  "pricePaisa",
  "compareAtPricePaisa",
  "costPricePaisa",
  "stockOnHand",
  "shortDescriptionEn",
  "shortDescriptionBn",
  "descriptionEn",
  "descriptionBn",
  "tags",
  "searchKeywords",
  "weightGrams",
  "warehouse",
  "manufacturer",
  "countryOfOrigin",
  "warrantyDays",
  "returnDays",
] as const;

/** Server-owned fields: present in an export, never trusted on import. */
const IGNORED_COLUMNS = new Set(["productCode", "status", "slug", "sellerId", "id"]);
const KNOWN_COLUMNS = new Set<string>([...BULK_CSV_COLUMNS, ...IGNORED_COLUMNS]);

export type BulkCsvInput = Omit<CreateProductDto, "categoryId"> & {
  categoryId?: string;
  categorySlug?: string;
};

export type BulkCsvEntry = {
  /** Record number in the file, counting the header as row 1. */
  row: number;
  input: BulkCsvInput | null;
  errors: string[];
  warnings: string[];
};

export type BulkCsvParse = { entries: BulkCsvEntry[]; fileErrors: string[] };

export type BulkCsvExportRow = {
  productCode: string | null;
  status: string;
  slug: string;
  nameEn: string;
  nameBn: string | null;
  brand: string | null;
  categoryId: string;
  categorySlug: string;
  pricePaisa: bigint;
  compareAtPricePaisa: bigint | null;
  costPricePaisa: bigint | null;
  stockOnHand: number;
  shortDescriptionEn: string | null;
  shortDescriptionBn: string | null;
  descriptionEn: string | null;
  descriptionBn: string | null;
  tags: string[];
  searchKeywords: string | null;
  weightGrams: number | null;
  warehouse: string | null;
  manufacturer: string | null;
  countryOfOrigin: string | null;
  warrantyDays: number | null;
  returnDays: number | null;
};

/** RFC 4180 reader: quotes, escaped quotes, CRLF/LF, quoted newlines, BOM. */
function readRecords(csv: string): { records: string[][]; error?: string } {
  const text = csv.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (char === ",") {
      record.push(field);
      field = "";
      fieldStarted = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
      fieldStarted = false;
    } else {
      field += char;
      fieldStarted = true;
    }
  }
  if (inQuotes) return { records, error: "The CSV has an unterminated quoted field. Check for a missing closing quote." };
  if (fieldStarted || record.length) {
    record.push(field);
    records.push(record);
  }
  return { records: records.filter((row) => row.some((cell) => cell.trim() !== "")) };
}

const FORMULA_START = /^[=+\-@\t\r]/;

function escapeCell(value: string): string {
  // Spreadsheet formula injection: a name starting with =/+/-/@ must open as
  // text, not as a formula, when the seller opens the export in Excel/Sheets.
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function unescapeCell(value: string): string {
  return value.startsWith("'") && FORMULA_START.test(value.slice(1)) ? value.slice(1) : value;
}

export function serializeBulkProductCsv(rows: BulkCsvExportRow[]): string {
  const lines = [BULK_CSV_COLUMNS.join(",")];
  for (const row of rows) {
    const cells: Record<(typeof BULK_CSV_COLUMNS)[number], string> = {
      productCode: row.productCode ?? "",
      status: row.status,
      slug: row.slug,
      nameEn: row.nameEn,
      nameBn: row.nameBn ?? "",
      brand: row.brand ?? "",
      categoryId: row.categoryId,
      categorySlug: row.categorySlug,
      pricePaisa: row.pricePaisa.toString(),
      compareAtPricePaisa: row.compareAtPricePaisa?.toString() ?? "",
      costPricePaisa: row.costPricePaisa?.toString() ?? "",
      stockOnHand: String(row.stockOnHand),
      shortDescriptionEn: row.shortDescriptionEn ?? "",
      shortDescriptionBn: row.shortDescriptionBn ?? "",
      descriptionEn: row.descriptionEn ?? "",
      descriptionBn: row.descriptionBn ?? "",
      tags: row.tags.join("; "),
      searchKeywords: row.searchKeywords ?? "",
      weightGrams: row.weightGrams === null ? "" : String(row.weightGrams),
      warehouse: row.warehouse ?? "",
      manufacturer: row.manufacturer ?? "",
      countryOfOrigin: row.countryOfOrigin ?? "",
      warrantyDays: row.warrantyDays === null ? "" : String(row.warrantyDays),
      returnDays: row.returnDays === null ? "" : String(row.returnDays),
    };
    lines.push(BULK_CSV_COLUMNS.map((column) => escapeCell(cells[column])).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

type TextRule = { max: number; min?: number };
const TEXT_RULES: Record<string, TextRule> = {
  nameEn: { min: 3, max: 160 },
  nameBn: { max: 160 },
  brand: { max: 80 },
  categoryId: { max: 64 },
  categorySlug: { max: 120 },
  shortDescriptionEn: { max: 400 },
  shortDescriptionBn: { max: 400 },
  descriptionEn: { max: 5000 },
  descriptionBn: { max: 5000 },
  searchKeywords: { max: 300 },
  warehouse: { max: 80 },
  manufacturer: { max: 120 },
  countryOfOrigin: { max: 80 },
};
const INT_RULES: Record<string, { min: number; max: number }> = {
  pricePaisa: { min: 100, max: 1_000_000_000 },
  compareAtPricePaisa: { min: 100, max: 1_000_000_000 },
  costPricePaisa: { min: 0, max: 1_000_000_000 },
  stockOnHand: { min: 0, max: 1_000_000 },
  weightGrams: { min: 1, max: 1_000_000 },
  warrantyDays: { min: 0, max: 3650 },
  returnDays: { min: 1, max: 90 },
};

export function parseBulkProductCsv(csv: string): BulkCsvParse {
  if (typeof csv !== "string" || !csv.trim()) {
    return { entries: [], fileErrors: ["The CSV file is empty."] };
  }
  if (Buffer.byteLength(csv, "utf8") > BULK_CSV_MAX_BYTES) {
    return {
      entries: [],
      fileErrors: [`The CSV file is too large. Keep it under ${BULK_CSV_MAX_BYTES / 1024} KB and ${BULK_CSV_MAX_ROWS} products per import.`],
    };
  }
  const { records, error } = readRecords(csv);
  if (error) return { entries: [], fileErrors: [error] };
  if (!records.length) return { entries: [], fileErrors: ["The CSV file is empty."] };

  const headers = records[0].map((header) => header.trim());
  const fileErrors: string[] = [];
  const seenHeaders = new Set<string>();
  for (const header of headers) {
    if (!KNOWN_COLUMNS.has(header)) {
      fileErrors.push(`Unknown column "${header}". Use the export/template columns only.`);
    } else if (seenHeaders.has(header)) {
      fileErrors.push(`Duplicate column "${header}". Each column may appear once.`);
    }
    seenHeaders.add(header);
  }
  if (!seenHeaders.has("nameEn")) fileErrors.push('Missing required column "nameEn".');
  if (!seenHeaders.has("pricePaisa")) fileErrors.push('Missing required column "pricePaisa" (integer paisa, so ৳500 is 50000).');
  if (!seenHeaders.has("categoryId") && !seenHeaders.has("categorySlug")) {
    fileErrors.push('Missing category column: add "categorySlug" (from an export) or "categoryId".');
  }
  const dataRecords = records.slice(1);
  if (!dataRecords.length) fileErrors.push("The CSV has a header but no product rows.");
  if (dataRecords.length > BULK_CSV_MAX_ROWS) {
    fileErrors.push(`Too many rows: ${dataRecords.length}. Import at most ${BULK_CSV_MAX_ROWS} products at a time.`);
  }
  if (fileErrors.length) return { entries: [], fileErrors };

  const ignoredPresent = headers.filter((header) => IGNORED_COLUMNS.has(header));
  const entries: BulkCsvEntry[] = [];
  const seenNames = new Map<string, number>();
  for (const [index, record] of dataRecords.entries()) {
    const row = index + 2;
    const errors: string[] = [];
    const warnings: string[] = [];
    if (ignoredPresent.length) {
      warnings.push(`Column(s) ${ignoredPresent.join(", ")} are server-owned and were ignored; imports always create drafts in your store.`);
    }
    if (record.length !== headers.length) {
      errors.push(`Expected ${headers.length} columns but found ${record.length}. Check for an unquoted comma.`);
      entries.push({ row, input: null, errors, warnings });
      continue;
    }
    const cells = new Map(headers.map((header, i) => [header, unescapeCell(record[i].trim())]));
    const input: Record<string, unknown> = {};
    for (const [column, rule] of Object.entries(TEXT_RULES)) {
      const value = cells.get(column);
      if (value === undefined || value === "") continue;
      if (value.length > rule.max || (rule.min !== undefined && value.length < rule.min)) {
        errors.push(`${column} must be ${rule.min ? `${rule.min}–` : "at most "}${rule.max} characters.`);
      } else {
        input[column] = value;
      }
    }
    for (const [column, rule] of Object.entries(INT_RULES)) {
      const value = cells.get(column);
      if (value === undefined || value === "") continue;
      if (!/^-?\d+$/.test(value)) {
        errors.push(`${column} must be a whole number${column.endsWith("Paisa") ? " of paisa (৳500 = 50000)" : ""}.`);
        continue;
      }
      const parsed = Number(value);
      if (parsed < rule.min || parsed > rule.max) {
        errors.push(`${column} must be between ${rule.min} and ${rule.max}.`);
      } else {
        input[column] = parsed;
      }
    }
    const tagsCell = cells.get("tags");
    if (tagsCell) {
      const tags = tagsCell.split(";").map((tag) => tag.trim()).filter(Boolean);
      if (tags.length > 20 || tags.some((tag) => tag.length > 40)) {
        errors.push("tags: at most 20 tags separated by semicolons, each at most 40 characters.");
      } else if (tags.length) {
        input.tags = tags;
      }
    }
    if (!input.nameEn) errors.push("nameEn is required (3–160 characters).");
    if (input.pricePaisa === undefined && !errors.some((message) => message.startsWith("pricePaisa"))) {
      errors.push("pricePaisa is required (integer paisa, at least 100).");
    }
    if (!input.categoryId && !input.categorySlug) {
      errors.push("A category is required: fill categorySlug (from an export) or categoryId.");
    }
    if (
      typeof input.pricePaisa === "number" &&
      typeof input.compareAtPricePaisa === "number" &&
      input.compareAtPricePaisa <= input.pricePaisa
    ) {
      errors.push("compareAtPricePaisa must be higher than pricePaisa, or left empty.");
    }
    if (typeof input.nameEn === "string") {
      const normalized = normalizeProductName(input.nameEn);
      const firstRow = seenNames.get(normalized);
      if (firstRow !== undefined) {
        warnings.push(`Duplicate name within this file (first at row ${firstRow}); both rows will be imported as separate drafts.`);
      } else {
        seenNames.set(normalized, row);
      }
    }
    entries.push({ row, input: errors.length ? null : (input as BulkCsvInput), errors, warnings });
  }
  return { entries, fileErrors: [] };
}
