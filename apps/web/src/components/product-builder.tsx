"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ImageIcon,
  LoaderCircle,
  Palette,
  Plus,
  Ruler,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { formatTaka, paisaToTakaInput, takaToPaisa } from "@/lib/format";
import {
  duplicateWarningForName,
  productSlug,
  studioChecks,
  studioReadiness,
  variantRowInputsValid,
  type DuplicateProductMatch,
  type DuplicateWarning,
  type StudioReadiness,
  type StudioReadinessInput,
  type StudioStepId,
} from "@/lib/product-studio";
import {
  DESCRIPTION_MIN,
  effectiveDescription,
  mapServerErrorToField,
  validateProductForm,
  type ProductFieldError,
  type ProductFieldId,
  type ProductFormInput,
} from "@/lib/product-form-validation";

export type BuilderCategory = { id: string; nameEn: string; nameBn: string | null; slug: string; parentId: string | null; level?: number };

type CategoryAttributeDef = {
  id: string;
  categoryId: string;
  key: string;
  labelEn: string;
  labelBn: string | null;
  type: string;
  isRequired: boolean;
  isFilterable: boolean;
  isVisible: boolean;
  options: { id: string; value: string; labelEn: string; labelBn: string | null }[];
};

export type BuilderVariant = {
  id?: string;
  colorName: string;
  colorHex: string;
  size: string;
  sku: string;
  barcode?: string;
  pricePaisa: string | null;
  stockOnHand: number;
};

export type BuilderSizeChart = { unit: "cm" | "inch"; headers: string[]; rows: { size: string; cells: string[] }[] };

export type BuilderProduct = {
  id: string;
  productCode: string;
  slug?: string;
  status: string;
  nameEn: string;
  nameBn: string | null;
  brand: string | null;
  categoryId: string;
  shortDescriptionEn: string | null;
  shortDescriptionBn: string | null;
  descriptionEn: string | null;
  descriptionBn: string | null;
  tags: string[];
  searchKeywords: string | null;
  productType: "SIMPLE" | "VARIABLE" | "DIGITAL" | "PHYSICAL" | "BUNDLE" | "GROUPED";
  visibility: "PUBLIC" | "HIDDEN";
  pricePaisa: string;
  compareAtPricePaisa: string | null;
  costPricePaisa: string | null;
  stockOnHand: number;
  lowStockAlert: number;
  trackInventory: boolean;
  warehouse: string | null;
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
  attributes: { label: string; value: string }[] | null;
  attributeValues?: { attributeId: string; value: string }[] | null;
  sizeChart: BuilderSizeChart | null;
  variants: BuilderVariant[];
};

type VariantRow = { key: string; colorName: string; colorHex: string; size: string; sku: string; barcode: string; price: string; stock: string };
type AttributeRow = { key: string; label: string; value: string };
type ChartRow = { key: string; size: string; cells: string[] };

const PRODUCT_TYPES = [
  { value: "PHYSICAL", label: "Physical product" },
  { value: "VARIABLE", label: "Variable (colour × size)" },
  { value: "SIMPLE", label: "Simple product" },
  { value: "DIGITAL", label: "Digital product" },
  { value: "BUNDLE", label: "Bundle" },
  { value: "GROUPED", label: "Grouped collection" },
] as const;

const STUDIO_STEPS: Array<{
  id: StudioStepId;
  number: string;
  title: string;
  short: string;
  description: string;
}> = [
  {
    id: "basic",
    number: "01",
    title: "Basic information",
    short: "Basic info",
    description: "Name, brand, descriptions, tags and search keywords. Write once for shoppers on both Bangla and English.",
  },
  {
    id: "category",
    number: "02",
    title: "Category & attributes",
    short: "Category",
    description: "Choose a Mother Category, then a Category, then a Subcategory. Required fields load from that subcategory.",
  },
  {
    id: "variants",
    number: "03",
    title: "Variants",
    short: "Variants",
    description: "Build a colour × size grid with its own SKU, barcode, price and stock. Each combination must be unique.",
  },
  {
    id: "media",
    number: "04",
    title: "Media Studio",
    short: "Media",
    description: "Default picture, gallery, colour-wise pictures and product video. Upload straight away — no draft save needed.",
  },
  {
    id: "pricing",
    number: "05",
    title: "Pricing",
    short: "Pricing",
    description: "Selling price, regular price and private cost price. Amounts are typed in taka and stored as integer paisa.",
  },
  {
    id: "inventory",
    number: "06",
    title: "Inventory",
    short: "Inventory",
    description: "Available stock, low-stock alert, warehouse and stock tracking. Variant stock is the single source of truth when variants exist.",
  },
  {
    id: "shipping",
    number: "07",
    title: "Shipping & policies",
    short: "Shipping",
    description: "Weight, package size, shipping class, returns, warranty, size chart and product specifications.",
  },
  {
    id: "seo",
    number: "08",
    title: "SEO & publishing",
    short: "SEO",
    description: "Search snippet, product video, product type, visibility, URL slug and product code. Admin approval still controls publishing.",
  },
];

let rowSeed = 0;
const nextKey = () => `row-${(rowSeed += 1)}`;

const compactInput =
  "w-full rounded-[4px] border border-[var(--color-border-dark)] bg-white px-2.5 py-2 text-xs text-[var(--color-text-main)] outline-none transition focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-tint)]";

const secondaryButton =
  "inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[var(--color-border-dark)] bg-white px-3 py-2 text-[11px] font-bold uppercase tracking-[.05em] text-[var(--color-text-main)] transition hover:border-[var(--color-text-main)] disabled:cursor-not-allowed disabled:opacity-40";

const invalidInput = "field-input border-red-500 ring-2 ring-red-200";
const invalidCompactInput = `${compactInput} border-red-500 ring-2 ring-red-200`;

/** Small red fix-it note shown directly under the field with the problem. */
function FieldErrorText({ error }: { error?: ProductFieldError }) {
  if (!error) return null;
  return (
    <span role="alert" className="mt-1.5 flex items-start gap-1 text-[11px] font-semibold leading-4 text-red-600">
      <AlertCircle size={12} className="mt-0.5 shrink-0" aria-hidden />
      <span>{error.message}</span>
    </span>
  );
}

/** Common garment colours, ready to pick. Any other colour can be added by
 * name and a swatch, so a seller never has to type hex codes by hand. */
const COLOUR_LIBRARY: Array<{ name: string; hex: string }> = [
  { name: "Black", hex: "#111111" },
  { name: "White", hex: "#FFFFFF" },
  { name: "Off white", hex: "#F3EFE6" },
  { name: "Grey", hex: "#8A8F98" },
  { name: "Navy", hex: "#1F3A5F" },
  { name: "Blue", hex: "#2F6FED" },
  { name: "Sky blue", hex: "#9CC8EA" },
  { name: "Teal", hex: "#17827B" },
  { name: "Green", hex: "#2E7D4F" },
  { name: "Olive", hex: "#6B7A3A" },
  { name: "Red", hex: "#C62828" },
  { name: "Maroon", hex: "#7B1E30" },
  { name: "Pink", hex: "#E88AA6" },
  { name: "Purple", hex: "#6B4CA8" },
  { name: "Brown", hex: "#7B5232" },
  { name: "Beige", hex: "#D9C7A7" },
  { name: "Mustard", hex: "#D4A017" },
  { name: "Gold", hex: "#C9A227" },
];

/** Root-to-node chain for a flat catalogue list, used to seed the cascade. */
function categoryChain(categories: BuilderCategory[], id: string | undefined) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const chain: BuilderCategory[] = [];
  let cursor = id ? byId.get(id) : undefined;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
  return chain;
}

function LivePreview({
  nameEn,
  brand,
  categoryPath,
  pricePaisa,
  comparePaisa,
  discount,
  stockLabel,
  stockTone,
  colourHexes,
  imageUrl,
  visibility,
}: {
  nameEn: string;
  brand: string;
  categoryPath: string;
  pricePaisa: number | null;
  comparePaisa: number | null;
  discount: number | null;
  stockLabel: string;
  stockTone: "ok" | "warn" | "muted";
  colourHexes: string[];
  imageUrl?: string | null;
  visibility: "PUBLIC" | "HIDDEN";
}) {
  const price = pricePaisa !== null && pricePaisa >= 100 ? formatTaka(pricePaisa) : "৳—";
  return (
    <section className="anan-panel overflow-hidden" aria-label="Product card preview">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
        <p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[var(--color-text-sub)]">Product card preview</p>
        <span className="rounded-full bg-[var(--color-brand-tint)] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.06em] text-[var(--color-brand-hover)]">
          {visibility === "PUBLIC" ? "Public view" : "Hidden view"}
        </span>
      </div>
      <div className="p-4">
        <div className="relative aspect-square w-full overflow-hidden rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)]">
          {imageUrl ? (
            <img src={imageUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full place-items-center text-center text-[var(--color-text-muted)]">
              <div>
                <ImageIcon size={28} className="mx-auto" aria-hidden />
                <p className="mt-2 text-[10.5px] font-semibold">Main picture appears here</p>
              </div>
            </div>
          )}
        </div>
        <p className="mt-3 truncate text-[11px] font-extrabold uppercase tracking-[.04em] text-[var(--color-text-main)]">{brand || "Brand"}</p>
        <p className="mt-0.5 line-clamp-2 text-[13px] leading-5 text-[var(--color-text-sub)]">{nameEn || "Product name"}</p>
        <p className="mt-2 flex flex-wrap items-baseline gap-2">
          <span className="text-[15px] font-extrabold text-[var(--color-text-main)]">{price}</span>
          {comparePaisa !== null && pricePaisa !== null && comparePaisa > pricePaisa ? (
            <span className="text-[11px] text-[var(--color-text-muted)] line-through">{formatTaka(comparePaisa)}</span>
          ) : null}
          {discount !== null ? <span className="text-[11px] font-bold text-[#B33E00]">({discount}% OFF)</span> : null}
        </p>
        <p
          className={`mt-2 inline-flex items-center gap-1.5 text-[11px] font-bold ${
            stockTone === "ok"
              ? "text-[var(--color-success)]"
              : stockTone === "warn"
                ? "text-[#B33E00]"
                : "text-[var(--color-text-muted)]"
          }`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
          {stockLabel}
        </p>
        {colourHexes.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--color-border)] pt-3">
            <span className="text-[10px] font-bold uppercase tracking-[.08em] text-[var(--color-text-muted)]">Colours</span>
            {colourHexes.map((hex) => (
              <span
                key={hex}
                className="h-4 w-4 rounded-full border border-[var(--color-border-dark)]"
                style={{ backgroundColor: /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#282C3F" }}
                aria-hidden
              />
            ))}
          </div>
        ) : null}
        <p className="mt-3 truncate text-[10.5px] text-[var(--color-text-muted)]">{categoryPath}</p>
      </div>
      <p className="border-t border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-2.5 text-[10px] leading-4 text-[var(--color-text-muted)]">
        Preview only. The public page uses saved pictures, stock and Admin approval.
      </p>
    </section>
  );
}

function ReadinessPanel({
  readiness,
  activeStep,
  onSelect,
}: {
  readiness: StudioReadiness;
  activeStep: StudioStepId;
  onSelect: (id: StudioStepId) => void;
}) {
  return (
    <section className="anan-panel" aria-label="Listing readiness">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
        <p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[var(--color-text-sub)]">Listing readiness</p>
        <span className="text-[11px] font-extrabold text-[var(--color-text-main)]">{readiness.percent}%</span>
      </div>
      <ul className="divide-y divide-[var(--color-border)]">
        {readiness.steps.map((step) => {
          const meta = STUDIO_STEPS.find((item) => item.id === step.id);
          const active = activeStep === step.id;
          return (
            <li key={step.id}>
              <button
                type="button"
                onClick={() => onSelect(step.id)}
                aria-current={active ? "step" : undefined}
                className={`flex w-full items-start gap-2.5 px-4 py-2.5 text-left transition hover:bg-[var(--color-bg-subtle)] ${
                  active ? "bg-[var(--color-brand-tint)]" : ""
                }`}
              >
                {step.complete ? (
                  <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-[var(--color-success)]" aria-hidden />
                ) : (
                  <AlertCircle size={14} className="mt-0.5 shrink-0 text-[#B33E00]" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-[var(--color-text-main)]">
                      {meta?.number} {meta?.short ?? step.id}
                    </span>
                    <span className={`text-[9.5px] font-bold uppercase tracking-[.05em] ${step.complete ? "text-[var(--color-success)]" : "text-[#B33E00]"}`}>
                      {step.complete ? "Ready" : "Needs attention"}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-4 text-[var(--color-text-sub)]">{step.detail}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SmartChecks({ checks }: { checks: string[] }) {
  return (
    <section className="anan-panel p-4" aria-label="Smart checks">
      <p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[var(--color-text-sub)]">Smart checks</p>
      {checks.length ? (
        <ul className="mt-2.5 grid gap-2">
          {checks.map((check) => (
            <li key={check} className="flex items-start gap-2 text-[11px] leading-4 text-[var(--color-text-sub)]">
              <AlertCircle size={13} className="mt-0.5 shrink-0 text-[#B33E00]" aria-hidden />
              <span>{check}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2.5 flex items-start gap-2 text-[11px] leading-4 text-[var(--color-text-sub)]">
          <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-[var(--color-success)]" aria-hidden />
          No obvious problems found in the details you entered.
        </p>
      )}
    </section>
  );
}

export type ProductPayload = Record<string, unknown>;
export type DuplicateMatch = DuplicateProductMatch;
export type { DuplicateWarning };
export type MediaSlotContext = { colours: Array<{ name: string; hex: string }>; videoUrl: string; setVideoUrl: (value: string) => void };

export function ProductBuilder({
  categories,
  product,
  submitLabel,
  onSubmit,
  busy,
  error,
  message,
  afterForm,
  mediaCount = 0,
  mediaSlot,
  previewImageUrl,
  duplicateLookup,
  duplicateWarning,
  reviewHighlights,
  validationRequest = 0,
  onValidationResult,
}: {
  categories: BuilderCategory[];
  product?: BuilderProduct | null;
  submitLabel: string;
  onSubmit: (payload: ProductPayload) => void | Promise<void>;
  busy: boolean;
  error?: string;
  message?: string;
  afterForm?: React.ReactNode;
  /** Pictures already saved for this listing. */
  mediaCount?: number;
  /** Media Studio uploader, or a render function that receives the colour list and video URL state. */
  mediaSlot?: React.ReactNode | ((context: MediaSlotContext) => React.ReactNode);
  /** Main picture used in the live card preview. */
  previewImageUrl?: string | null;
  /** Optional duplicate-name lookup, run while the seller types the product name. */
  duplicateLookup?: (nameEn: string) => Promise<DuplicateMatch[]>;
  /** Warning re-checked by the server on the last save/submit; shown by the name field while the name still matches. */
  duplicateWarning?: DuplicateWarning | null;
  /** Field names flagged by reviewers; matching inputs get a highlight. */
  reviewHighlights?: Set<string>;
  /** Increment to run review validation (mark fields, scroll to first problem). */
  validationRequest?: number;
  /** Called after a validationRequest with the review field errors (empty = ready). */
  onValidationResult?: (errors: ProductFieldError[]) => void;
}) {
  const editing = Boolean(product);
  const isFlagged = (field: string) => (reviewHighlights ? reviewHighlights.has(field.toLowerCase().replace(/\s+/g, "")) : false);
  const [activeStep, setActiveStep] = useState<StudioStepId>("basic");
  const [nameEn, setNameEn] = useState(product?.nameEn ?? "");
  const [nameBn, setNameBn] = useState(product?.nameBn ?? "");
  const [brand, setBrand] = useState(product?.brand ?? "");
  const initialChain = categoryChain(categories, product?.categoryId);
  const [motherId, setMotherId] = useState(initialChain[0]?.id ?? "");
  const [branchId, setBranchId] = useState(initialChain[1]?.id ?? "");
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const [attributeDefs, setAttributeDefs] = useState<CategoryAttributeDef[]>([]);
  const [attributeValues, setAttributeValues] = useState<Record<string, string>>(
    Object.fromEntries((product?.attributeValues ?? []).map((entry) => [entry.attributeId, entry.value])),
  );
  const [attributeState, setAttributeState] = useState<"idle" | "loading" | "error">("idle");
  const [shortDescriptionEn, setShortDescriptionEn] = useState(product?.shortDescriptionEn ?? "");
  const [shortDescriptionBn, setShortDescriptionBn] = useState(product?.shortDescriptionBn ?? "");
  const [descriptionEn, setDescriptionEn] = useState(product?.descriptionEn ?? "");
  const [descriptionBn, setDescriptionBn] = useState(product?.descriptionBn ?? "");
  const [tags, setTags] = useState((product?.tags ?? []).join(", "));
  const [searchKeywords, setSearchKeywords] = useState(product?.searchKeywords ?? "");
  const [productType, setProductType] = useState(product?.productType ?? "PHYSICAL");
  const [visibility, setVisibility] = useState(product?.visibility ?? "PUBLIC");

  const [price, setPrice] = useState(product ? paisaToTakaInput(product.pricePaisa) : "");
  const [compareAt, setCompareAt] = useState(product ? paisaToTakaInput(product.compareAtPricePaisa) : "");
  const [cost, setCost] = useState(product ? paisaToTakaInput(product.costPricePaisa) : "");
  const [stock, setStock] = useState(product ? String(product.stockOnHand) : "0");
  const [lowStockAlert, setLowStockAlert] = useState(product ? String(product.lowStockAlert) : "5");
  const [trackInventory, setTrackInventory] = useState(product?.trackInventory ?? true);
  const [warehouse, setWarehouse] = useState(product?.warehouse ?? "");

  const [weightGrams, setWeightGrams] = useState(product?.weightGrams ? String(product.weightGrams) : "");
  const [lengthMm, setLengthMm] = useState(product?.lengthMm ? String(product.lengthMm) : "");
  const [widthMm, setWidthMm] = useState(product?.widthMm ? String(product.widthMm) : "");
  const [heightMm, setHeightMm] = useState(product?.heightMm ? String(product.heightMm) : "");
  const [shippingClass, setShippingClass] = useState(product?.shippingClass ?? "");
  const [manufacturer, setManufacturer] = useState(product?.manufacturer ?? "");
  const [countryOfOrigin, setCountryOfOrigin] = useState(product?.countryOfOrigin ?? "Bangladesh");
  const [warrantyDays, setWarrantyDays] = useState(product?.warrantyDays ? String(product.warrantyDays) : "");
  const [returnDays, setReturnDays] = useState(product?.returnDays ? String(product.returnDays) : "7");
  const [returnEligible, setReturnEligible] = useState(product?.returnEligible ?? true);

  const [videoUrl, setVideoUrl] = useState(product?.videoUrl ?? "");
  const [seoTitle, setSeoTitle] = useState(product?.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(product?.seoDescription ?? "");

  const [attributeRows, setAttributeRows] = useState<AttributeRow[]>(
    (product?.attributes ?? []).map((row) => ({ key: nextKey(), label: row.label, value: row.value })),
  );
  const [chartEnabled, setChartEnabled] = useState(Boolean(product?.sizeChart));
  const [chartUnit, setChartUnit] = useState<"cm" | "inch">(product?.sizeChart?.unit ?? "cm");
  const [chartHeaders, setChartHeaders] = useState<string[]>(product?.sizeChart?.headers ?? ["Chest", "Length"]);
  const [chartRows, setChartRows] = useState<ChartRow[]>(
    (product?.sizeChart?.rows ?? []).map((row) => ({ key: nextKey(), size: row.size, cells: row.cells })),
  );

  const [variantRows, setVariantRows] = useState<VariantRow[]>(
    (product?.variants ?? []).map((variant) => ({
      key: nextKey(),
      colorName: variant.colorName,
      colorHex: variant.colorHex,
      size: variant.size,
      sku: variant.sku,
      barcode: variant.barcode ?? "",
      price: paisaToTakaInput(variant.pricePaisa),
      stock: String(variant.stockOnHand),
    })),
  );
  const [colourList, setColourList] = useState<Array<{ name: string; hex: string }>>(() => {
    const seen = new Map<string, { name: string; hex: string }>();
    for (const variant of product?.variants ?? []) {
      if (!variant.colorName.trim()) continue;
      const key = variant.colorName.trim().toLowerCase();
      if (!seen.has(key)) seen.set(key, { name: variant.colorName.trim(), hex: variant.colorHex });
    }
    return [...seen.values()];
  });
  const [customColour, setCustomColour] = useState({ name: "", hex: "#282C3F" });
  const [sizeDraft, setSizeDraft] = useState("");
  const [localError, setLocalError] = useState("");
  const [saveAttempted, setSaveAttempted] = useState(false);
  const [reviewAttempted, setReviewAttempted] = useState(false);
  const [touchedFields, setTouchedFields] = useState<Set<string>>(new Set());
  const [serverFieldError, setServerFieldError] = useState<ProductFieldError | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const duplicateLookupRef = useRef(duplicateLookup);
  duplicateLookupRef.current = duplicateLookup;

  useEffect(() => {
    const name = nameEn.trim();
    if (!duplicateLookupRef.current || name.length < 3) {
      setDuplicates([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      duplicateLookupRef.current?.(name)
        .then((rows) => {
          if (!cancelled) setDuplicates(rows);
        })
        .catch(() => {
          if (!cancelled) setDuplicates([]);
        });
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [nameEn]);

  // The server re-check from the last save wins over the typing lookup while
  // the name is unchanged; editing the name drops it and the lookup takes over.
  const savedDuplicateWarning = duplicateWarningForName(duplicateWarning ?? null, nameEn);
  const shownDuplicates = savedDuplicateWarning?.duplicates ?? duplicates;

  function addColour(name: string, hex: string) {
    setColourList((current) =>
      current.some((entry) => entry.name.toLowerCase() === name.toLowerCase())
        ? current
        : [...current, { name, hex: /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toUpperCase() : "#282C3F" }],
    );
  }

  function removeColour(name: string) {
    setColourList((current) => current.filter((entry) => entry.name.toLowerCase() !== name.toLowerCase()));
  }

  useEffect(() => {
    if (!categoryId) {
      setAttributeDefs([]);
      setAttributeState("idle");
      return;
    }
    let cancelled = false;
    setAttributeState("loading");
    fetch(`/api/catalog/category-attributes?categoryId=${encodeURIComponent(categoryId)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("unavailable");
        return (await response.json()) as CategoryAttributeDef[];
      })
      .then((definitions) => {
        if (cancelled) return;
        setAttributeDefs(definitions);
        setAttributeState("idle");
        const allowed = new Set(definitions.map((definition) => definition.id));
        setAttributeValues((current) => Object.fromEntries(Object.entries(current).filter(([id]) => allowed.has(id))));
      })
      .catch(() => {
        if (!cancelled) {
          setAttributeDefs([]);
          setAttributeState("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [categoryId]);

  const pricePaisa = takaToPaisa(price);
  const comparePaisa = compareAt.trim() ? takaToPaisa(compareAt) : null;
  const costPaisa = cost.trim() ? takaToPaisa(cost) : null;
  const discount = useMemo(() => {
    if (pricePaisa === null || comparePaisa === null || comparePaisa <= pricePaisa) return null;
    return Math.round(((comparePaisa - pricePaisa) / comparePaisa) * 100);
  }, [pricePaisa, comparePaisa]);
  const margin =
    pricePaisa !== null && costPaisa !== null && pricePaisa >= 100 && costPaisa <= pricePaisa
      ? pricePaisa - costPaisa
      : null;
  const marginPercent = margin !== null && pricePaisa ? Math.round((margin / pricePaisa) * 100) : null;
  const totalVariantStock = variantRows.reduce((sum, row) => sum + (Number.parseInt(row.stock, 10) || 0), 0);
  const colourCount = new Set(variantRows.map((row) => row.colorName.trim().toLowerCase()).filter(Boolean)).size;
  const sizeCount = new Set(variantRows.map((row) => row.size.trim().toLowerCase()).filter(Boolean)).size;
  const variantsValid = variantRowInputsValid(variantRows);
  const requiredAttributesMissing = attributeDefs.filter(
    (definition) => definition.isRequired && !(attributeValues[definition.id] ?? "").trim(),
  ).length;
  const stockUnits = variantRows.length
    ? totalVariantStock
    : Number.parseInt(stock, 10) || 0;
  const stockLabel = !trackInventory
    ? "Stock not tracked"
    : stockUnits > 0
      ? `In stock · ${stockUnits} unit${stockUnits === 1 ? "" : "s"}`
      : "Out of stock";
  const stockTone: "ok" | "warn" | "muted" = !trackInventory ? "muted" : stockUnits > 0 ? "ok" : "warn";
  const categoryPath = categoryId
    ? categoryChain(categories, categoryId).map((category) => category.nameEn).join(" → ")
    : "Subcategory not set";
  const activeIndex = STUDIO_STEPS.findIndex((step) => step.id === activeStep);
  const activeMeta = STUDIO_STEPS[activeIndex] ?? STUDIO_STEPS[0];

  const readinessInput: StudioReadinessInput = {
    nameEn,
    categoryId,
    attributeState,
    requiredAttributesMissing,
    mediaCount,
    variantRowCount: variantRows.length,
    variantsValid,
    productType,
    pricePaisa,
    compareRaw: compareAt,
    comparePaisa,
    costRaw: cost,
    costPaisa,
    stockRaw: stock,
    variantStockTotal: totalVariantStock,
    lowStockAlertRaw: lowStockAlert,
    weightGramsRaw: weightGrams,
    videoUrl,
    seoTitle,
    seoDescription,
  };
  const readiness = studioReadiness(readinessInput);
  const checks = studioChecks(readinessInput);

  const missingRequiredDef = attributeDefs.find(
    (definition) => definition.isRequired && !(attributeValues[definition.id] ?? "").trim(),
  );
  const sizeChartInvalid = chartEnabled && (!chartHeaders.some((header) => header.trim()) || !chartRows.some((row) => row.size.trim()));
  const formInput: ProductFormInput = {
    nameEn,
    categoryId,
    attributeState,
    missingRequiredAttribute: missingRequiredDef?.labelEn ?? null,
    pricePaisa,
    compareRaw: compareAt,
    comparePaisa,
    costRaw: cost,
    costPaisa,
    variantsValid,
    sizeChartInvalid,
    seoTitle,
    seoDescription,
    shortDescriptionEn,
    descriptionEn,
    mediaCount,
  };
  const saveErrors = validateProductForm(formInput, "save");
  const reviewErrors = validateProductForm(formInput, "review");
  const descriptionState = effectiveDescription({ seoDescription, shortDescriptionEn, descriptionEn });
  // Errors shown inline: everything after a save/review attempt, otherwise
  // only fields the seller has already touched — and a mapped server refusal.
  const shownFieldErrors = (() => {
    const base = reviewAttempted
      ? reviewErrors
      : saveAttempted
        ? [...saveErrors, ...reviewErrors.filter((e) => touchedFields.has(e.field))]
        : reviewErrors.filter((e) => touchedFields.has(e.field));
    const merged = [...base];
    if (serverFieldError && !merged.some((e) => e.field === serverFieldError.field)) merged.push(serverFieldError);
    return merged;
  })();
  const errorFor = (field: ProductFieldId) => shownFieldErrors.find((e) => e.field === field);
  const markTouched = (field: string) =>
    setTouchedFields((current) => (current.has(field) ? current : new Set(current).add(field)));

  function focusFieldError(error: ProductFieldError) {
    setActiveStep(error.step);
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`[data-field="${error.field}"]`);
        el?.scrollIntoView({ block: "center", behavior: "smooth" });
        el?.focus({ preventScroll: true });
      }, 60);
    }
  }

  // A server refusal that names a field becomes that field's inline error.
  useEffect(() => {
    if (!error) return;
    const mapped = mapServerErrorToField(error);
    if (mapped) {
      setServerFieldError(mapped);
      setReviewAttempted(true);
    }
  }, [error]);

  const reviewErrorsRef = useRef(reviewErrors);
  reviewErrorsRef.current = reviewErrors;
  const onValidationResultRef = useRef(onValidationResult);
  onValidationResultRef.current = onValidationResult;
  useEffect(() => {
    if (!validationRequest) return;
    setReviewAttempted(true);
    const errors = reviewErrorsRef.current;
    if (errors.length) focusFieldError(errors[0]);
    onValidationResultRef.current?.(errors);
  }, [validationRequest]);
  const stepReady = (id: StudioStepId) => readiness.steps.some((step) => step.id === id && step.complete);
  const previewColours = Array.from(
    new Map(
      variantRows
        .filter((row) => row.colorName.trim())
        .map((row) => [row.colorName.trim().toLowerCase(), row.colorHex] as const),
    ).values(),
  ).slice(0, 5);
  const variantColours = variantRows
    .filter((row) => row.colorName.trim())
    .map((row) => ({ name: row.colorName.trim(), hex: /^#[0-9a-fA-F]{6}$/.test(row.colorHex) ? row.colorHex : "#282C3F" }));
  const mediaColours = Array.from(
    new Map(
      [...variantColours, ...colourList]
        .filter((colour) => colour.name.trim())
        .map((colour) => [colour.name.trim().toLowerCase(), { name: colour.name.trim(), hex: colour.hex }] as const),
    ).values(),
  );

  function selectStep(id: StudioStepId) {
    setActiveStep(id);
    setLocalError("");
  }

  function focusStep(id: StudioStepId) {
    setActiveStep(id);
    if (typeof window !== "undefined") {
      document.getElementById("product-studio")?.scrollIntoView({ block: "start" });
    }
  }

  function updateVariant(key: string, patch: Partial<VariantRow>) {
    setVariantRows((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function buildGrid() {
    const colours = colourList;
    const sizes = sizeDraft
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (!colours.length || !sizes.length) {
      setLocalError("Pick at least one colour and type at least one size, for example S, M, L.");
      return;
    }
    setLocalError("");
    const existing = new Map(variantRows.map((row) => [`${row.colorName.toLowerCase()}::${row.size.toLowerCase()}`, row]));
    const next: VariantRow[] = [];
    for (const colour of colours) {
      for (const size of sizes) {
        const match = existing.get(`${colour.name.toLowerCase()}::${size.toLowerCase()}`);
        next.push(
          match ?? {
            key: nextKey(),
            colorName: colour.name,
            colorHex: colour.hex,
            size,
            sku: "",
            barcode: "",
            price: "",
            stock: "0",
          },
        );
      }
    }
    setVariantRows(next);
    if (!product && productType === "PHYSICAL") setProductType("VARIABLE");
  }

  function updateChartHeader(index: number, value: string) {
    setChartHeaders((headers) => headers.map((header, position) => (position === index ? value : header)));
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError("");
    setSaveAttempted(true);
    // Draft saving is blocked only by save rules, never by review rules
    // (description length, picture) — those are marked inline instead.
    if (saveErrors.length) {
      focusFieldError(saveErrors[0]);
      return;
    }

    const variants = variantRows.map((row) => ({
      colorName: row.colorName.trim(),
      colorHex: /^#[0-9a-fA-F]{6}$/.test(row.colorHex) ? row.colorHex : "#282C3F",
      size: row.size.trim(),
      ...(row.sku.trim() ? { sku: row.sku.trim() } : {}),
      ...(row.barcode.trim() ? { barcode: row.barcode.trim() } : {}),
      stockOnHand: Number.parseInt(row.stock, 10) || 0,
      ...(row.price.trim() && takaToPaisa(row.price) !== null ? { pricePaisa: takaToPaisa(row.price) } : {}),
    }));

    const headers = chartHeaders.map((header) => header.trim());
    const sizeChart = chartEnabled
      ? {
          unit: chartUnit,
          headers: headers.filter(Boolean),
          rows: chartRows
            .filter((row) => row.size.trim())
            .map((row) => ({ size: row.size.trim(), cells: headers.map((_, index) => (row.cells[index] ?? "").trim()) })),
        }
      : null;
    const payload: ProductPayload = {
      nameEn: nameEn.trim(),
      nameBn: nameBn.trim() || undefined,
      brand: brand.trim() || undefined,
      categoryId,
      attributeValues: attributeDefs
        .map((definition) => ({ attributeId: definition.id, value: (attributeValues[definition.id] ?? "").trim() }))
        .filter((entry) => entry.value),
      shortDescriptionEn: shortDescriptionEn.trim() || undefined,
      shortDescriptionBn: shortDescriptionBn.trim() || undefined,
      descriptionEn: descriptionEn.trim() || undefined,
      descriptionBn: descriptionBn.trim() || undefined,
      tags: tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      searchKeywords: searchKeywords.trim() || undefined,
      productType: variants.length ? "VARIABLE" : productType,
      visibility,
      pricePaisa,
      compareAtPricePaisa: comparePaisa,
      costPricePaisa: costPaisa,
      ...(variants.length ? { stockOnHand: variants.reduce((sum, variant) => sum + variant.stockOnHand, 0) } : { stockOnHand: Number.parseInt(stock, 10) || 0 }),
      lowStockAlert: Number.parseInt(lowStockAlert, 10) || 0,
      trackInventory,
      warehouse: warehouse.trim() || undefined,
      weightGrams: weightGrams ? Number.parseInt(weightGrams, 10) : null,
      lengthMm: lengthMm ? Number.parseInt(lengthMm, 10) : null,
      widthMm: widthMm ? Number.parseInt(widthMm, 10) : null,
      heightMm: heightMm ? Number.parseInt(heightMm, 10) : null,
      shippingClass: shippingClass.trim() || undefined,
      manufacturer: manufacturer.trim() || undefined,
      countryOfOrigin: countryOfOrigin.trim() || undefined,
      warrantyDays: warrantyDays ? Number.parseInt(warrantyDays, 10) : null,
      returnDays: returnDays ? Number.parseInt(returnDays, 10) : null,
      returnEligible,
      videoUrl: videoUrl.trim() || null,
      seoTitle: seoTitle.trim() || undefined,
      seoDescription: seoDescription.trim() || undefined,
      attributes: attributeRows
        .filter((row) => row.label.trim() && row.value.trim())
        .map((row) => ({ label: row.label.trim(), value: row.value.trim() })),
      sizeChart,
      variants,
    };
    void onSubmit(payload);
  }

  const unmappedServerError = error && !mapServerErrorToField(error) ? error : "";
  const shownError = localError || unmappedServerError;
  const slug = editing && product?.slug ? product.slug : productSlug(nameEn);

  return (
    <form
      id="product-studio"
      onSubmit={submit}
      noValidate
      className="product-studio overflow-hidden rounded-[4px] border border-[var(--color-border)] bg-white shadow-[0_1px_2px_rgba(40,44,63,.04)]"
    >
      <header className="border-b border-[var(--color-border)] px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[4px] bg-[linear-gradient(135deg,var(--color-brand-600)_0%,var(--color-offer)_100%)] text-[18px] font-black leading-none text-white"
              aria-hidden
            >
              A
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-[var(--color-brand-hover)]">ANAN Product Studio</p>
              <h2 className="mt-0.5 text-[18px] font-extrabold leading-tight tracking-[-.01em] text-[var(--color-text-main)] sm:text-[20px]">
                {editing ? "Edit product listing" : "Create a new product"}
              </h2>
              <p className="mt-1 text-[11.5px] leading-5 text-[var(--color-text-sub)]">
                Build the listing step by step. Your details stay private until Admin approves it.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.06em] text-[var(--color-text-sub)]">
              {editing ? "Editing listing" : "New listing"}
            </span>
            <span className="rounded-full bg-[var(--color-brand-tint)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.06em] text-[var(--color-brand-hover)]">
              {product?.status ? product.status.replaceAll("_", " ") : "Draft"}
            </span>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
          <div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--color-brand-primary)] transition-[width] duration-300"
                style={{ width: `${readiness.percent}%` }}
              />
            </div>
            <p className="mt-1.5 text-[10.5px] text-[var(--color-text-sub)]">
              {readiness.completed} of {readiness.total} sections ready for publishing. You can still save a draft at any time.
            </p>
          </div>
          <p className="text-[10.5px] text-[var(--color-text-muted)] sm:text-right">
            Product code{" "}
            <span className="font-mono font-bold text-[var(--color-text-main)]">
              {product?.productCode ?? "generated on save"}
            </span>
          </p>
        </div>
      </header>

      <div className="grid gap-5 p-4 sm:p-6">
        <div className="grid min-w-0 content-start gap-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[9.5px] font-extrabold uppercase tracking-[.14em] text-[var(--color-text-muted)]">Creation sections</p>
              <p className="text-[9.5px] text-[var(--color-text-muted)]">A draft is private. A listing goes live only after Admin approval.</p>
            </div>
            <div
              role="tablist"
              aria-label="Product sections"
              className="soft-scrollbar -mx-1 mt-2 flex gap-1.5 overflow-x-auto px-1 pb-1"
            >
              {STUDIO_STEPS.map((step) => {
                const active = activeStep === step.id;
                const complete = stepReady(step.id);
                return (
                  <button
                    key={step.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls="product-studio-step"
                    onClick={() => selectStep(step.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-[4px] border px-2.5 py-2 text-[10.5px] font-bold transition sm:px-3 sm:text-[11px] ${
                      active
                        ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white"
                        : "border-[var(--color-border)] bg-white text-[var(--color-text-sub)] hover:border-[var(--color-border-dark)]"
                    }`}
                  >
                    <span
                      className={`grid h-4 w-4 shrink-0 place-items-center rounded-full text-[8.5px] font-extrabold ${
                        active ? "bg-white/20 text-white" : complete ? "bg-[var(--color-bg-subtle)] text-[var(--color-success)]" : "bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]"
                      }`}
                    >
                      {step.number}
                    </span>
                    {step.short}
                    {complete ? (
                      <CheckCircle2 size={11} className={active ? "text-white" : "text-[var(--color-success)]"} aria-hidden />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {shownFieldErrors.length ? (
            <button
              type="button"
              onClick={() => focusFieldError(shownFieldErrors[0])}
              className="flex w-fit items-center gap-1.5 text-[11.5px] font-bold text-red-600 underline-offset-2 hover:underline"
            >
              <AlertCircle size={13} aria-hidden />
              {shownFieldErrors.length} thing{shownFieldErrors.length === 1 ? "" : "s"} to fix — marked in red below. Tap to go to the first.
            </button>
          ) : null}
          {shownError ? (
            <p role="alert" className="flex items-start gap-2 text-[11.5px] font-semibold leading-5 text-red-600">
              <AlertCircle size={13} className="mt-0.5 shrink-0" aria-hidden />
              {shownError}
            </p>
          ) : null}
          {message ? (
            <p role="status" className="rounded-[4px] border border-[#BFE5D9] bg-[#EFFAF6] p-3 text-xs leading-5 text-[#116B56]">
              {message}
            </p>
          ) : null}

          <section id="product-studio-step" className="anan-panel min-w-0" aria-labelledby="product-studio-step-title">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 py-4 sm:px-6">
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[var(--color-brand-hover)]">
                  Section {activeMeta.number} · {activeIndex + 1} of {STUDIO_STEPS.length}
                </p>
                <h3 id="product-studio-step-title" className="mt-1 text-[17px] font-extrabold tracking-[-.01em] text-[var(--color-text-main)]">
                  {activeMeta.title}
                </h3>
                <p className="mt-1 max-w-2xl text-[11.5px] leading-5 text-[var(--color-text-sub)]">{activeMeta.description}</p>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.05em] ${
                  stepReady(activeStep)
                    ? "bg-[#EFFAF6] text-[var(--color-success)]"
                    : "bg-[#FFF7E6] text-[#92400E]"
                }`}
              >
                {stepReady(activeStep) ? <CheckCircle2 size={12} aria-hidden /> : <AlertCircle size={12} aria-hidden />}
                {stepReady(activeStep) ? "Complete" : "Needs attention"}
              </span>
            </div>

            <div className="grid gap-5 px-4 py-5 sm:px-6 sm:py-6">
              {activeStep === "basic" ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="field-label">
                        Product name (English) *
                        <input
                          value={nameEn}
                          onChange={(event) => setNameEn(event.target.value)}
                          onBlur={() => markTouched("nameEn")}
                          maxLength={160}
                          data-field="nameEn"
                          aria-required="true"
                          aria-invalid={Boolean(errorFor("nameEn"))}
                          aria-describedby={shownDuplicates.length ? "duplicate-product-warning" : undefined}
                          placeholder="e.g. Handwoven cotton panjabi"
                          className={errorFor("nameEn") ? invalidInput : isFlagged("nameen") || isFlagged("name") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"}
                        />
                        <FieldErrorText error={errorFor("nameEn")} />
                        <span className="field-hint flex justify-between gap-2">
                          <span>At least 3 characters.</span>
                          <span>{nameEn.length}/160</span>
                        </span>
                      </label>
                      {shownDuplicates.length ? (
                        <div id="duplicate-product-warning" role="status" className="mt-2 rounded-[4px] border border-[#FFD9AE] bg-[#FFF8EC] p-3 text-[11px] leading-5 text-[#8A5A10]">
                          <p className="font-extrabold">Possible duplicate product in your store</p>
                          <ul className="mt-1 list-disc pl-4">
                            {shownDuplicates.map((item) => (
                              <li key={item.id}>
                                {item.nameEn} · code {item.productCode} · {item.status.replaceAll("_", " ")}
                              </li>
                            ))}
                          </ul>
                          <p className="mt-1">
                            {savedDuplicateWarning
                              ? "Checked again when you saved. This does not block saving — check the old listing before you continue."
                              : "Check the old listing before you save this one. This warning does not block saving."}
                          </p>
                        </div>
                      ) : null}
                    </div>
                    <label className="field-label">
                      Product name (বাংলা)
                      <input value={nameBn} onChange={(event) => setNameBn(event.target.value)} maxLength={160} placeholder="ঐচ্ছিক বাংলা নাম" className={isFlagged("namebn") || isFlagged("name") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint flex justify-between gap-2">
                        <span>Optional Bangla name.</span>
                        <span>{nameBn.length}/160</span>
                      </span>
                    </label>
                    <label className="field-label">
                      Brand
                      <input value={brand} onChange={(event) => setBrand(event.target.value)} maxLength={80} placeholder="e.g. Aarong, ANAN Basics" className={isFlagged("brand") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint">Optional. Shown on the product page and used by brand filters.</span>
                    </label>
                    <label className="field-label">
                      Product type
                      <select value={productType} onChange={(event) => setProductType(event.target.value as typeof productType)} className={isFlagged("producttype") || isFlagged("type") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"}>
                        {PRODUCT_TYPES.map((type) => (
                          <option key={type.value} value={type.value}>{type.label}</option>
                        ))}
                      </select>
                      <span className="field-hint">A listing with colour × size variants is stored as Variable.</span>
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="field-label">
                      Short description (English)
                      <input value={shortDescriptionEn} onChange={(event) => { setShortDescriptionEn(event.target.value); setServerFieldError(null); }} onBlur={() => markTouched("shortDescriptionEn")} maxLength={400} data-field="shortDescriptionEn" aria-invalid={Boolean(errorFor("shortDescriptionEn"))} placeholder="One line that sells it: fabric, fit, finish" className={errorFor("shortDescriptionEn") ? invalidInput : isFlagged("shortdescriptionen") || isFlagged("shortdescription") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint flex justify-between gap-2">
                        <span>Shown on cards and in search. At least {DESCRIPTION_MIN} characters to submit for review.</span>
                        <span className={shortDescriptionEn.trim().length >= DESCRIPTION_MIN ? "font-bold text-[var(--color-success)]" : "font-bold text-red-600"}>{shortDescriptionEn.trim().length}/{DESCRIPTION_MIN}</span>
                      </span>
                      <FieldErrorText error={errorFor("shortDescriptionEn")} />
                    </label>
                    <label className="field-label">
                      Short description (বাংলা)
                      <input value={shortDescriptionBn} onChange={(event) => setShortDescriptionBn(event.target.value)} maxLength={400} placeholder="ঐচ্ছিক এক লাইনের বাংলা বর্ণনা" className={isFlagged("shortdescriptionbn") || isFlagged("shortdescription") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint flex justify-between gap-2">
                        <span>Optional Bangla summary.</span>
                        <span>{shortDescriptionBn.length}/400</span>
                      </span>
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="field-label">
                      Description (English)
                      <textarea value={descriptionEn} onChange={(event) => { setDescriptionEn(event.target.value); setServerFieldError(null); }} onBlur={() => markTouched("descriptionEn")} rows={5} maxLength={5000} data-field="descriptionEn" aria-invalid={Boolean(errorFor("descriptionEn"))} placeholder="Materials, fit, what's included, care instructions…" className={errorFor("descriptionEn") ? `${invalidInput} resize-y` : isFlagged("descriptionen") || isFlagged("description") ? "field-input resize-y ring-2 ring-amber-400 border-amber-400" : "field-input resize-y"} />
                      <span className="field-hint flex justify-between gap-2">
                        <span>{descriptionState.source === "descriptionEn" ? `Used in search results — at least ${DESCRIPTION_MIN} characters to submit.` : "Full details for the product page."}</span>
                        <span className={descriptionState.source === "descriptionEn" ? (descriptionState.text.length >= DESCRIPTION_MIN ? "font-bold text-[var(--color-success)]" : "font-bold text-red-600") : undefined}>{descriptionState.source === "descriptionEn" ? `${descriptionState.text.length}/${DESCRIPTION_MIN}` : `${descriptionEn.length}/5000`}</span>
                      </span>
                      <FieldErrorText error={errorFor("descriptionEn")} />
                    </label>
                    <label className="field-label">
                      Description (বাংলা)
                      <textarea value={descriptionBn} onChange={(event) => setDescriptionBn(event.target.value)} rows={5} maxLength={5000} placeholder="ঐচ্ছিক বাংলা বিবরণ" className={isFlagged("descriptionbn") || isFlagged("description") ? "field-input resize-y ring-2 ring-amber-400 border-amber-400" : "field-input resize-y"} />
                      <span className="field-hint">{descriptionBn.length}/5000</span>
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="field-label">
                      Tags
                      <input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="panjabi, cotton, eid" className={isFlagged("tags") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint">Comma separated. Used for filtering and search.</span>
                    </label>
                    <label className="field-label">
                      Search keywords
                      <input value={searchKeywords} onChange={(event) => setSearchKeywords(event.target.value)} maxLength={300} placeholder="words shoppers might type" className={isFlagged("searchkeywords") || isFlagged("keywords") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint">Optional. Keep this separate from tags.</span>
                    </label>
                  </div>
                </>
              ) : null}

              {activeStep === "category" ? (
                <>
                  <div className="rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3 sm:p-4">
                    <p className="text-[11px] font-bold text-[var(--color-text-main)]">Category path *</p>
                    <p className="mt-0.5 text-[10.5px] leading-4 text-[var(--color-text-sub)]">
                      Mother Category → Category → Subcategory. Products attach only to a subcategory.
                    </p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                      <label className="field-label">
                        1. Mother Category
                        <select
                          value={motherId}
                          onChange={(event) => {
                            setMotherId(event.target.value);
                            setBranchId("");
                            setCategoryId("");
                            setAttributeValues({});
                          }}
                          className="field-input"
                        >
                          <option value="">Choose Mother Category</option>
                          {categories.filter((category) => !category.parentId).map((category) => (
                            <option key={category.id} value={category.id}>{category.nameEn}</option>
                          ))}
                        </select>
                      </label>
                      <label className="field-label">
                        2. Category
                        <select
                          value={branchId}
                          disabled={!motherId}
                          onChange={(event) => {
                            setBranchId(event.target.value);
                            setCategoryId("");
                            setAttributeValues({});
                          }}
                          className="field-input disabled:bg-[var(--color-bg-subtle)] disabled:text-[var(--color-text-muted)]"
                        >
                          <option value="">Choose Category</option>
                          {categories.filter((category) => category.parentId === motherId).map((category) => (
                            <option key={category.id} value={category.id}>{category.nameEn}</option>
                          ))}
                        </select>
                      </label>
                      <label className="field-label">
                        3. Subcategory (required)
                        <select
                          value={categoryId && categoryId !== branchId ? categoryId : ""}
                          disabled={!branchId}
                          onChange={(event) => setCategoryId(event.target.value)}
                          onBlur={() => markTouched("category")}
                          data-field="category"
                          aria-invalid={Boolean(errorFor("category"))}
                          className={errorFor("category") ? `${invalidInput} disabled:bg-[var(--color-bg-subtle)]` : "field-input disabled:bg-[var(--color-bg-subtle)] disabled:text-[var(--color-text-muted)]"}
                        >
                          <option value="">Choose Subcategory</option>
                          {categories.filter((category) => category.parentId === branchId).map((category) => (
                            <option key={category.id} value={category.id}>{category.nameEn}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {categoryId ? (
                      <p className="mt-3 text-[10.5px] font-bold text-[var(--color-success)]">
                        Selected: {categoryPath}
                      </p>
                    ) : null}
                    <FieldErrorText error={errorFor("category")} />
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-[12px] font-extrabold text-[var(--color-text-main)]">Category fields</h4>
                      {categoryId ? (
                        <span className={`text-[10.5px] font-bold ${requiredAttributesMissing ? "text-[#B33E00]" : "text-[var(--color-success)]"}`}>
                          {requiredAttributesMissing ? `${requiredAttributesMissing} required field${requiredAttributesMissing === 1 ? "" : "s"} missing` : "Required fields complete"}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[11px] leading-5 text-[var(--color-text-sub)]">
                      These fields come from the category that ANAN Admin set up. They load automatically when you choose a subcategory, and appear on the product page as specifications and filters.
                    </p>
                    <div className="mt-3">
                      {!categoryId ? (
                        <p className="rounded-[4px] border border-dashed border-[var(--color-border-dark)] p-5 text-center text-[11.5px] text-[var(--color-text-sub)]">
                          Choose a subcategory above to load its product fields.
                        </p>
                      ) : attributeState === "loading" ? (
                        <p className="inline-flex items-center gap-2 text-[11.5px] text-[var(--color-text-sub)]">
                          <LoaderCircle size={14} className="animate-spin" aria-hidden /> Loading category fields…
                        </p>
                      ) : attributeState === "error" ? (
                        <p role="alert" className="rounded-[4px] border border-[#FFD9AE] bg-[#FFF8EC] p-3 text-[11.5px] text-[#8A5A10]">
                          Category fields could not be loaded. Refresh this page before saving.
                        </p>
                      ) : attributeDefs.length ? (
                        <div className="grid gap-4 sm:grid-cols-2" data-field="attributes">
                          {attributeDefs.map((definition) => {
                            const value = attributeValues[definition.id] ?? "";
                            const update = (next: string) => setAttributeValues((current) => ({ ...current, [definition.id]: next }));
                            const label = (
                              <>
                                {definition.labelEn}{definition.isRequired ? " *" : ""}
                                {definition.isFilterable ? (
                                  <span className="ml-1 text-[9px] font-bold uppercase tracking-[.04em] text-[var(--color-success)]">Filter</span>
                                ) : null}
                              </>
                            );
                            if (definition.type === "DROPDOWN") {
                              return (
                                <label key={definition.id} className="field-label">
                                  {label}
                                  <select value={value} onChange={(event) => update(event.target.value)} aria-required={definition.isRequired} aria-invalid={Boolean(definition.isRequired && !value.trim() && errorFor("attributes"))} className={definition.isRequired && !value.trim() && errorFor("attributes") ? invalidInput : "field-input"}>
                                    <option value="">Choose {definition.labelEn.toLowerCase()}</option>
                                    {definition.options.map((option) => (
                                      <option key={option.id} value={option.value}>{option.labelEn}</option>
                                    ))}
                                  </select>
                                </label>
                              );
                            }
                            if (definition.type === "MULTI_SELECT") {
                              const chosen = value.split(",").map((entry) => entry.trim()).filter(Boolean);
                              return (
                                <label key={definition.id} className="field-label">
                                  {label}
                                  <select
                                    multiple
                                    value={chosen}
                                    onChange={(event) => update([...event.target.selectedOptions].map((option) => option.value).join(", "))}
                                    aria-required={definition.isRequired}
                                    className="field-input min-h-[94px]"
                                  >
                                    {definition.options.map((option) => (
                                      <option key={option.id} value={option.value}>{option.labelEn}</option>
                                    ))}
                                  </select>
                                  <span className="field-hint">Hold Ctrl / Cmd to choose more than one.</span>
                                </label>
                              );
                            }
                            if (definition.type === "BOOLEAN") {
                              return (
                                <label key={definition.id} className="field-label">
                                  {label}
                                  <select value={value} onChange={(event) => update(event.target.value)} aria-required={definition.isRequired} aria-invalid={Boolean(definition.isRequired && !value.trim() && errorFor("attributes"))} className={definition.isRequired && !value.trim() && errorFor("attributes") ? invalidInput : "field-input"}>
                                    <option value="">Choose yes or no</option>
                                    <option value="true">Yes</option>
                                    <option value="false">No</option>
                                  </select>
                                </label>
                              );
                            }
                            if (definition.type === "COLOR") {
                              return (
                                <label key={definition.id} className="field-label">
                                  {label}
                                  <span className="flex items-center gap-2">
                                    <input
                                      type="color"
                                      value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#282C3F"}
                                      onChange={(event) => update(event.target.value.toUpperCase())}
                                      aria-label={`${definition.labelEn} colour`}
                                      className="mt-1.5 h-10 w-12 rounded-[4px] border border-[var(--color-border-dark)] bg-white p-1"
                                    />
                                    <input value={value} onChange={(event) => update(event.target.value)} maxLength={7} placeholder="#282C3F" className="field-input font-mono" />
                                  </span>
                                </label>
                              );
                            }
                            return (
                              <label key={definition.id} className="field-label">
                                {label}
                                <input
                                  value={value}
                                  onChange={(event) => update(event.target.value)}
                                  type={definition.type === "NUMBER" ? "number" : definition.type === "DATE" ? "date" : "text"}
                                  aria-required={definition.isRequired}
                                  aria-invalid={Boolean(definition.isRequired && !value.trim() && errorFor("attributes"))}
                                  maxLength={definition.type === "TEXT" ? 1000 : undefined}
                                  className={definition.isRequired && !value.trim() && errorFor("attributes") ? invalidInput : "field-input"}
                                />
                              </label>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="rounded-[4px] border border-dashed border-[var(--color-border-dark)] p-5 text-center text-[11.5px] text-[var(--color-text-sub)]">
                          This category has no extra fields. You can continue to the next section.
                        </p>
                      )}
                      <FieldErrorText error={errorFor("attributes")} />
                    </div>
                  </div>
                </>
              ) : null}

              {activeStep === "media" ? (
                <div className="grid gap-4">
                  {typeof mediaSlot === "function"
                    ? mediaSlot({ colours: mediaColours, videoUrl, setVideoUrl })
                    : mediaSlot ?? (
                        <div className="rounded-[4px] border border-dashed border-[var(--color-border-dark)] bg-[var(--color-bg-subtle)] px-4 py-8 text-center">
                          <ImageIcon size={28} className="mx-auto text-[var(--color-text-muted)]" aria-hidden />
                          <p className="mt-3 text-[13px] font-extrabold text-[var(--color-text-main)]">Media Studio is not available on this page.</p>
                        </div>
                      )}
                  <div className="rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3.5 text-[11px] leading-5 text-[var(--color-text-sub)]">
                    <p className="font-bold text-[var(--color-text-main)]">
                      {mediaCount > 0
                        ? `${mediaCount} picture${mediaCount === 1 ? "" : "s"} added for this listing.`
                        : "No picture added yet."}
                    </p>
                    <p className="mt-1">
                      You can save a draft without pictures, but publishing needs at least one valid picture, a default picture and Admin approval.
                    </p>
                    <span data-field="images" tabIndex={-1} className="block outline-none">
                      <FieldErrorText error={errorFor("images")} />
                    </span>
                  </div>
                </div>
              ) : null}

              {activeStep === "variants" ? (
                <>
                  <div className="grid gap-4 rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3.5 sm:p-4">
                    <div>
                      <p className="text-[11.5px] font-bold text-[var(--color-text-main)]">1. Pick the colours</p>
                      <p className="mt-0.5 text-[10.5px] text-[var(--color-text-sub)]">Tap a colour to add it. Tap again to remove it.</p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {COLOUR_LIBRARY.map((colour) => {
                          const selected = colourList.some((entry) => entry.name.toLowerCase() === colour.name.toLowerCase());
                          return (
                            <button
                              key={colour.name}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => (selected ? removeColour(colour.name) : addColour(colour.name, colour.hex))}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                                selected
                                  ? "border-[var(--color-brand-primary)] bg-white text-[var(--color-brand-hover)] shadow-[0_0_0_2px_var(--color-brand-tint)]"
                                  : "border-[var(--color-border)] bg-white text-[var(--color-text-sub)] hover:border-[var(--color-brand-300)]"
                              }`}
                            >
                              <span className="h-3.5 w-3.5 rounded-full border border-black/10" style={{ backgroundColor: colour.hex }} aria-hidden />
                              {colour.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="field-label max-w-44">
                        Custom colour name
                        <input value={customColour.name} onChange={(event) => setCustomColour((current) => ({ ...current, name: event.target.value }))} maxLength={40} placeholder="Bottle green" className="field-input" />
                      </label>
                      <label className="field-label">
                        Shade
                        <span className="mt-1.5 flex items-center gap-1.5">
                          <input
                            type="color"
                            value={customColour.hex}
                            onChange={(event) => setCustomColour((current) => ({ ...current, hex: event.target.value.toUpperCase() }))}
                            aria-label="Custom colour shade"
                            className="h-9 w-12 rounded-[4px] border border-[var(--color-border-dark)] bg-white p-1"
                          />
                          <span className="font-mono text-[11px] text-[var(--color-text-sub)]">{customColour.hex}</span>
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const name = customColour.name.trim();
                          if (!name) return setLocalError("Write a name for the custom colour.");
                          addColour(name, customColour.hex);
                          setCustomColour({ name: "", hex: "#282C3F" });
                          setLocalError("");
                        }}
                        className={secondaryButton}
                      >
                        <Palette size={13} aria-hidden /> Add custom colour
                      </button>
                    </div>
                    {colourList.length ? (
                      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
                        <p className="text-[10px] font-bold uppercase tracking-[.06em] text-[var(--color-text-muted)]">Chosen</p>
                        {colourList.map((colour) => (
                          <span key={colour.name.toLowerCase()} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-white px-2 py-0.5 text-[11px] font-semibold text-[var(--color-text-main)]">
                            <span className="h-2.5 w-2.5 rounded-full border border-black/10" style={{ backgroundColor: colour.hex }} aria-hidden />
                            {colour.name}
                            <button
                              type="button"
                              onClick={() => removeColour(colour.name)}
                              aria-label={`Remove ${colour.name}`}
                              className="grid h-4 w-4 place-items-center rounded-full text-[var(--color-text-muted)] hover:bg-[var(--color-brand-tint)] hover:text-[var(--color-brand-hover)]"
                            >
                              <X size={10} aria-hidden />
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <div className="grid gap-3 border-t border-[var(--color-border)] pt-3 sm:grid-cols-[1fr_auto] sm:items-end">
                      <label className="field-label">
                        2. Sizes
                        <input value={sizeDraft} onChange={(event) => setSizeDraft(event.target.value)} placeholder="S, M, L, XL" className="field-input" />
                        <span className="field-hint">Comma separated. Every chosen colour gets each size.</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={() => setColourList([])} disabled={!colourList.length} className={secondaryButton}>
                          Clear colours
                        </button>
                        <button
                          type="button"
                          onClick={buildGrid}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[4px] bg-[var(--color-brand-primary)] px-4 py-2.5 text-[11px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[var(--color-brand-hover)]"
                        >
                          <Palette size={14} aria-hidden /> Build grid
                        </button>
                      </div>
                    </div>
                  </div>

                  {variantRows.length ? (
                    <div className="overflow-x-auto soft-scrollbar">
                      <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="bg-[var(--color-bg-subtle)] text-[10px] uppercase tracking-wider text-[var(--color-text-sub)]">
                            <th className="border-b border-[var(--color-border)] px-2.5 py-2.5 font-bold">Colour</th>
                            <th className="border-b border-[var(--color-border)] px-2.5 py-2.5 font-bold">Hex</th>
                            <th className="border-b border-[var(--color-border)] px-2.5 py-2.5 font-bold">Size</th>
                            <th className="border-b border-[var(--color-border)] px-2.5 py-2.5 font-bold">SKU (auto if blank)</th>
                            <th className="border-b border-[var(--color-border)] px-2.5 py-2.5 font-bold">Barcode (auto if blank)</th>
                            <th className="border-b border-[var(--color-border)] px-2.5 py-2.5 font-bold">Price (৳)</th>
                            <th className="border-b border-[var(--color-border)] px-2.5 py-2.5 font-bold">Stock</th>
                            <th className="border-b border-[var(--color-border)] px-2.5 py-2.5 font-bold"><span className="sr-only">Remove</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {variantRows.map((row) => (
                            <tr key={row.key} className="border-b border-[var(--color-border)] last:border-b-0">
                              <td className="p-2"><input value={row.colorName} onChange={(event) => updateVariant(row.key, { colorName: event.target.value })} maxLength={40} aria-label="Colour name" className={compactInput} /></td>
                              <td className="p-2">
                                <span className="flex items-center gap-1.5">
                                  <span className="h-5 w-5 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: /^#[0-9a-fA-F]{6}$/.test(row.colorHex) ? row.colorHex : "#282C3F" }} aria-hidden />
                                  <input value={row.colorHex} onChange={(event) => updateVariant(row.key, { colorHex: event.target.value })} maxLength={7} aria-label="Colour hex" className={`${compactInput} w-20 font-mono text-[11px]`} />
                                </span>
                              </td>
                              <td className="p-2"><input value={row.size} onChange={(event) => updateVariant(row.key, { size: event.target.value })} maxLength={20} aria-label="Size" className={`${compactInput} w-20`} /></td>
                              <td className="p-2"><input value={row.sku} onChange={(event) => updateVariant(row.key, { sku: event.target.value })} maxLength={64} aria-label="SKU" placeholder="auto" className={`${compactInput} font-mono text-[11px]`} /></td>
                              <td className="p-2"><input value={row.barcode} onChange={(event) => updateVariant(row.key, { barcode: event.target.value })} inputMode="numeric" maxLength={14} aria-label="Barcode" placeholder="8–14 digits" className={`${compactInput} font-mono text-[11px]`} /></td>
                              <td className="p-2"><input value={row.price} onChange={(event) => updateVariant(row.key, { price: event.target.value })} inputMode="decimal" aria-label="Variant price" placeholder="same" className={`${compactInput} w-20`} /></td>
                              <td className="p-2"><input value={row.stock} onChange={(event) => updateVariant(row.key, { stock: event.target.value })} inputMode="numeric" aria-label="Variant stock" className={`${compactInput} w-16`} /></td>
                              <td className="p-2">
                                <button
                                  type="button"
                                  onClick={() => setVariantRows((rows) => rows.filter((item) => item.key !== row.key))}
                                  aria-label={`Remove ${row.colorName} ${row.size}`}
                                  className="grid h-8 w-8 place-items-center rounded-[4px] border border-[var(--color-border)] text-[var(--color-text-sub)] transition hover:border-[#FDA4AF] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                                >
                                  <Trash2 size={13} aria-hidden />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="rounded-[4px] border border-dashed border-[var(--color-border-dark)] p-5 text-center text-[11.5px] leading-5 text-[var(--color-text-sub)]">
                      No variants yet. A single-size product can use plain stock; a clothing or shoe listing should build a colour × size grid.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setVariantRows((rows) => [...rows, { key: nextKey(), colorName: "", colorHex: "#282C3F", size: "", sku: "", barcode: "", price: "", stock: "0" }])}
                      className={secondaryButton}
                    >
                      <Plus size={13} aria-hidden /> Add one variant
                    </button>
                    {variantRows.length > 0 ? (
                      <p className="text-[11px] text-[var(--color-text-sub)]">
                        {variantRows.length} combination{variantRows.length === 1 ? "" : "s"} · {colourCount} colour{colourCount === 1 ? "" : "s"} · {sizeCount} size{sizeCount === 1 ? "" : "s"} · {totalVariantStock} units
                      </p>
                    ) : null}
                  </div>
                  <span data-field="variants" tabIndex={-1} className="block outline-none">
                    <FieldErrorText error={errorFor("variants")} />
                  </span>
                </>
              ) : null}

              {activeStep === "pricing" ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className="field-label">
                      Selling price (৳) *
                      <input value={price} onChange={(event) => setPrice(event.target.value)} onBlur={() => markTouched("price")} inputMode="decimal" data-field="price" aria-required="true" aria-invalid={Boolean(errorFor("price"))} placeholder="2200" className={errorFor("price") ? invalidInput : isFlagged("price") || isFlagged("pricepaisa") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint">What the customer pays.</span>
                      <FieldErrorText error={errorFor("price")} />
                    </label>
                    <label className="field-label">
                      Regular price / compare-at (৳)
                      <input value={compareAt} onChange={(event) => setCompareAt(event.target.value)} onBlur={() => markTouched("compareAt")} inputMode="decimal" data-field="compareAt" aria-invalid={Boolean(errorFor("compareAt"))} placeholder="2500" className={errorFor("compareAt") ? invalidInput : isFlagged("compareat") || isFlagged("compareatprice") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint">Optional. Shown struck through; must be higher than the selling price.</span>
                      <FieldErrorText error={errorFor("compareAt")} />
                    </label>
                    <label className="field-label">
                      Cost price (৳)
                      <input value={cost} onChange={(event) => setCost(event.target.value)} onBlur={() => markTouched("cost")} inputMode="decimal" data-field="cost" aria-invalid={Boolean(errorFor("cost"))} placeholder="1500" className={errorFor("cost") ? invalidInput : isFlagged("cost") || isFlagged("costprice") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint">Private to you and Admin. Never shown to shoppers.</span>
                      <FieldErrorText error={errorFor("cost")} />
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-4">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-sub)]">Storefront price preview</p>
                      <p className="mt-1.5 flex flex-wrap items-baseline gap-2">
                        <span className="text-lg font-extrabold text-[var(--color-text-main)]">{pricePaisa !== null && pricePaisa >= 100 ? formatTaka(pricePaisa) : "৳—"}</span>
                        {comparePaisa !== null && pricePaisa !== null && comparePaisa > pricePaisa ? (
                          <span className="text-xs text-[var(--color-text-muted)] line-through">{formatTaka(comparePaisa)}</span>
                        ) : null}
                        {discount !== null ? <span className="text-xs font-bold text-[#B33E00]">({discount}% OFF)</span> : null}
                      </p>
                    </div>
                    <div className="rounded-[4px] border border-[var(--color-border)] bg-white p-4">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-sub)]">Private margin estimate</p>
                      {margin !== null ? (
                        <p className="mt-1.5 flex flex-wrap items-baseline gap-2">
                          <span className="text-lg font-extrabold text-[var(--color-text-main)]">{formatTaka(margin)}</span>
                          {marginPercent !== null ? <span className="text-xs font-bold text-[var(--color-success)]">{marginPercent}% margin</span> : null}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">Add a cost price to see an estimate.</p>
                      )}
                      <p className="mt-1 text-[10.5px] leading-4 text-[var(--color-text-muted)]">Selling price minus cost price, before any marketplace charges.</p>
                    </div>
                  </div>
                </>
              ) : null}

              {activeStep === "inventory" ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className="field-label">
                      {variantRows.length ? "Stock (from variants)" : "Available stock *"}
                      <input
                        value={variantRows.length ? String(totalVariantStock) : stock}
                        onChange={(event) => setStock(event.target.value)}
                        disabled={variantRows.length > 0}
                        inputMode="numeric"
                        className="field-input disabled:bg-[var(--color-bg-subtle)] disabled:text-[var(--color-text-sub)]"
                      />
                      <span className="field-hint">
                        {variantRows.length ? "Sum of the variant stock below. Change stock in the Variants section." : "Whole units available to sell."}
                      </span>
                    </label>
                    <label className="field-label">
                      Low stock alert at
                      <input value={lowStockAlert} onChange={(event) => setLowStockAlert(event.target.value)} inputMode="numeric" className={isFlagged("lowstockalert") || isFlagged("lowstock") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint">Alert when stock reaches this number.</span>
                    </label>
                    <label className="field-label">
                      Warehouse / location
                      <input value={warehouse} onChange={(event) => setWarehouse(event.target.value)} maxLength={80} placeholder="Dhaka main warehouse" className={isFlagged("warehouse") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint">Optional. Where this item ships from.</span>
                    </label>
                  </div>
                  <label className="flex items-start gap-2.5 text-[12px] font-semibold leading-5 text-[var(--color-text-sub)]">
                    <input type="checkbox" checked={trackInventory} onChange={(event) => setTrackInventory(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-brand-primary)]" />
                    Track inventory and stop orders when stock reaches zero
                  </label>
                  {variantRows.length > 0 ? (
                    <p className="rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3 text-[11px] leading-5 text-[var(--color-text-sub)]">
                      Variant stock is the source of truth for this listing. Add or change stock in the Variants section so the total stays in sync.
                    </p>
                  ) : null}
                </>
              ) : null}

              {activeStep === "shipping" ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-4">
                    <label className="field-label">Weight (g)<input value={weightGrams} onChange={(event) => setWeightGrams(event.target.value)} inputMode="numeric" placeholder="450" className={isFlagged("weight") || isFlagged("weightgrams") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} /></label>
                    <label className="field-label">Length (mm)<input value={lengthMm} onChange={(event) => setLengthMm(event.target.value)} inputMode="numeric" placeholder="300" className={isFlagged("length") || isFlagged("lengthmm") || isFlagged("dimensions") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} /></label>
                    <label className="field-label">Width (mm)<input value={widthMm} onChange={(event) => setWidthMm(event.target.value)} inputMode="numeric" placeholder="220" className={isFlagged("width") || isFlagged("widthmm") || isFlagged("dimensions") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} /></label>
                    <label className="field-label">Height (mm)<input value={heightMm} onChange={(event) => setHeightMm(event.target.value)} inputMode="numeric" placeholder="40" className={isFlagged("height") || isFlagged("heightmm") || isFlagged("dimensions") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} /></label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className="field-label">Shipping class<input value={shippingClass} onChange={(event) => setShippingClass(event.target.value)} maxLength={60} placeholder="Standard / Fragile" className={isFlagged("shippingclass") || isFlagged("shipping") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} /></label>
                    <label className="field-label">Manufacturer<input value={manufacturer} onChange={(event) => setManufacturer(event.target.value)} maxLength={120} placeholder="Factory or brand" className={isFlagged("manufacturer") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} /></label>
                    <label className="field-label">Country of origin<input value={countryOfOrigin} onChange={(event) => setCountryOfOrigin(event.target.value)} maxLength={80} placeholder="Bangladesh" className={isFlagged("countryoforigin") || isFlagged("country") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} /></label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className="field-label">Warranty (days)<input value={warrantyDays} onChange={(event) => setWarrantyDays(event.target.value)} inputMode="numeric" placeholder="0" className={isFlagged("warranty") || isFlagged("warrantydays") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} /></label>
                    <label className="field-label">Return window (days)<input value={returnDays} onChange={(event) => setReturnDays(event.target.value)} inputMode="numeric" placeholder="7" className={isFlagged("returndays") || isFlagged("returnwindow") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} /></label>
                    <label className="flex items-end gap-2.5 pb-2 text-[12px] font-semibold text-[var(--color-text-sub)]">
                      <input type="checkbox" checked={returnEligible} onChange={(event) => setReturnEligible(event.target.checked)} className="h-4 w-4 accent-[var(--color-brand-primary)]" />
                      Returns allowed
                    </label>
                  </div>

                  <div className="border-t border-[var(--color-border)] pt-4">
                    <label className="flex items-start gap-2.5 text-[12px] font-semibold leading-5 text-[var(--color-text-sub)]">
                      <input type="checkbox" checked={chartEnabled} onChange={(event) => setChartEnabled(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-brand-primary)]" />
                      Show a size chart on this product
                    </label>
                    <span data-field="sizeChart" tabIndex={-1} className="block outline-none">
                      <FieldErrorText error={errorFor("sizeChart")} />
                    </span>
                    {chartEnabled ? (
                      <div className="mt-3 grid gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--color-text-sub)]"><Ruler size={13} aria-hidden /> Unit</span>
                          <select value={chartUnit} onChange={(event) => setChartUnit(event.target.value === "inch" ? "inch" : "cm")} aria-label="Size chart unit" className={compactInput}>
                            <option value="cm">Centimetres</option>
                            <option value="inch">Inches</option>
                          </select>
                          <button type="button" onClick={() => setChartHeaders((headers) => [...headers, `Column ${headers.length + 1}`].slice(0, 6))} disabled={chartHeaders.length >= 6} className={secondaryButton}>
                            <Plus size={12} aria-hidden /> Measurement column
                          </button>
                          <button type="button" onClick={() => setChartRows((rows) => [...rows, { key: nextKey(), size: "", cells: chartHeaders.map(() => "") }])} className={secondaryButton}>
                            <Plus size={12} aria-hidden /> Size row
                          </button>
                        </div>
                        <div className="overflow-x-auto soft-scrollbar">
                          <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                            <thead>
                              <tr className="bg-[var(--color-bg-subtle)]">
                                <th className="border-b border-[var(--color-border)] p-2 text-[10px] uppercase tracking-wider text-[var(--color-text-sub)]">Size</th>
                                {chartHeaders.map((header, index) => (
                                  <th key={index} className="border-b border-[var(--color-border)] p-2">
                                    <input value={header} onChange={(event) => updateChartHeader(index, event.target.value)} maxLength={24} aria-label={`Measurement column ${index + 1}`} className={compactInput} />
                                  </th>
                                ))}
                                <th className="border-b border-[var(--color-border)] p-2"><span className="sr-only">Remove</span></th>
                              </tr>
                            </thead>
                            <tbody>
                              {chartRows.map((row) => (
                                <tr key={row.key} className="border-b border-[var(--color-border)] last:border-b-0">
                                  <td className="p-2"><input value={row.size} onChange={(event) => setChartRows((rows) => rows.map((item) => (item.key === row.key ? { ...item, size: event.target.value } : item)))} maxLength={20} aria-label="Size label" placeholder="M" className={`${compactInput} w-20`} /></td>
                                  {chartHeaders.map((_, index) => (
                                    <td key={index} className="p-2">
                                      <input
                                        value={row.cells[index] ?? ""}
                                        onChange={(event) => setChartRows((rows) => rows.map((item) => (item.key === row.key ? { ...item, cells: chartHeaders.map((__, position) => (position === index ? event.target.value : (item.cells[position] ?? ""))) } : item)))}
                                        maxLength={20}
                                        aria-label={`${row.size || "Size"} ${chartHeaders[index] || "measurement"}`}
                                        className={`${compactInput} w-24`}
                                      />
                                    </td>
                                  ))}
                                  <td className="p-2">
                                    <button type="button" onClick={() => setChartRows((rows) => rows.filter((item) => item.key !== row.key))} aria-label="Remove size row" className="grid h-8 w-8 place-items-center rounded-[4px] border border-[var(--color-border)] text-[var(--color-text-sub)] transition hover:border-[#FDA4AF] hover:bg-[#FFF1F2] hover:text-[#BE123C]">
                                      <Trash2 size={13} aria-hidden />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <div className="grid gap-2 border-t border-[var(--color-border)] pt-4">
                    <p className="text-[11px] font-bold text-[var(--color-text-sub)]">Specifications (shown in Product details)</p>
                    {attributeRows.map((row) => (
                      <div key={row.key} className="flex flex-wrap gap-2">
                        <input value={row.label} onChange={(event) => setAttributeRows((rows) => rows.map((item) => (item.key === row.key ? { ...item, label: event.target.value } : item)))} maxLength={60} aria-label="Specification label" placeholder="Fabric" className={`${compactInput} w-40`} />
                        <input value={row.value} onChange={(event) => setAttributeRows((rows) => rows.map((item) => (item.key === row.key ? { ...item, value: event.target.value } : item)))} maxLength={300} aria-label="Specification value" placeholder="100% cotton" className={`${compactInput} min-w-[180px] flex-1`} />
                        <button type="button" onClick={() => setAttributeRows((rows) => rows.filter((item) => item.key !== row.key))} aria-label="Remove specification" className="grid h-9 w-9 place-items-center rounded-[4px] border border-[var(--color-border)] text-[var(--color-text-sub)] transition hover:border-[#FDA4AF] hover:bg-[#FFF1F2] hover:text-[#BE123C]">
                          <Trash2 size={13} aria-hidden />
                        </button>
                      </div>
                    ))}
                    <button type="button" onClick={() => setAttributeRows((rows) => [...rows, { key: nextKey(), label: "", value: "" }])} className={`${secondaryButton} w-fit`}>
                      <Plus size={13} aria-hidden /> Add specification
                    </button>
                  </div>
                </>
              ) : null}

              {activeStep === "seo" ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="field-label">
                      SEO title
                      <input value={seoTitle} onChange={(event) => setSeoTitle(event.target.value)} onBlur={() => markTouched("seoTitle")} maxLength={70} data-field="seoTitle" aria-invalid={Boolean(errorFor("seoTitle"))} placeholder={nameEn.slice(0, 70) || "Product title for search"} className={errorFor("seoTitle") ? invalidInput : isFlagged("seotitle") || isFlagged("title") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"} />
                      <span className="field-hint flex justify-between gap-2">
                        <span>Up to 70 characters.</span>
                        <span className={(seoTitle.trim() || nameEn.trim()).length > 70 ? "font-bold text-red-600" : undefined}>{(seoTitle.trim() || nameEn.trim()).length}/70</span>
                      </span>
                      <FieldErrorText error={errorFor("seoTitle")} />
                    </label>
                    <label className="field-label">
                      Meta description
                      <textarea value={seoDescription} onChange={(event) => { setSeoDescription(event.target.value); setServerFieldError(null); }} onBlur={() => markTouched("seoDescription")} rows={3} maxLength={320} data-field="seoDescription" aria-invalid={Boolean(errorFor("seoDescription"))} placeholder={shortDescriptionEn.slice(0, 320) || "One or two sentences for search results"} className={errorFor("seoDescription") ? `${invalidInput} resize-y` : isFlagged("seodescription") || isFlagged("metadescription") ? "field-input resize-y ring-2 ring-amber-400 border-amber-400" : "field-input resize-y"} />
                      <span className="field-hint flex justify-between gap-2">
                        <span>Between {DESCRIPTION_MIN} and 320 characters if you write one.</span>
                        <span className={seoDescription.trim() ? (seoDescription.trim().length >= DESCRIPTION_MIN ? "font-bold text-[var(--color-success)]" : "font-bold text-red-600") : undefined}>{seoDescription.trim().length}/{DESCRIPTION_MIN}</span>
                      </span>
                      <FieldErrorText error={errorFor("seoDescription")} />
                    </label>
                  </div>
                  <div className="rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-4">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-sub)]">Search snippet preview</p>
                    <p className="mt-2 break-words text-[15px] font-semibold leading-5 text-[var(--color-brand-hover)]">
                      {seoTitle.trim() || nameEn.trim() || "Product title in search"}
                    </p>
                    <p className="mt-0.5 break-all text-[11px] text-[var(--color-success)]">/products/{slug}</p>
                    <p className="mt-1 line-clamp-2 break-words text-[11.5px] leading-5 text-[var(--color-text-sub)]">
                      {seoDescription.trim() || shortDescriptionEn.trim() || "Add a meta description to show a useful summary in search results."}
                    </p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="field-label">
                      Visibility
                      <select value={visibility} onChange={(event) => setVisibility(event.target.value as "PUBLIC" | "HIDDEN")} className={isFlagged("visibility") ? "field-input ring-2 ring-amber-400 border-amber-400" : "field-input"}>
                        <option value="PUBLIC">Public — show in the catalogue once approved</option>
                        <option value="HIDDEN">Hidden — approved but not listed</option>
                      </select>
                      <span className="field-hint">Public does not mean live. Admin approval is still required.</span>
                    </label>
                    <div className="rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3.5 text-[11px] leading-5 text-[var(--color-text-sub)]">
                      <p>
                        {editing && product
                          ? `Product code ${product.productCode}. The code is kept after the first save.`
                          : "A unique 8-digit product code is generated when you save."}
                      </p>
                      <p className="mt-1 break-all">
                        URL slug: <span className="font-mono text-[var(--color-text-main)]">{slug}</span>
                        {editing ? " (kept from the first save)" : ""}
                      </p>
                    </div>
                  </div>
                </>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] px-4 py-3 sm:px-6">
              <button
                type="button"
                onClick={() => selectStep(STUDIO_STEPS[Math.max(0, activeIndex - 1)].id)}
                disabled={activeIndex === 0}
                className={secondaryButton}
              >
                <ChevronLeft size={13} aria-hidden /> Previous
              </button>
              <p className="order-last w-full text-center text-[10.5px] text-[var(--color-text-muted)] sm:order-none sm:w-auto">
                Your work stays here when you switch sections.
              </p>
              <button
                type="button"
                onClick={() => selectStep(STUDIO_STEPS[Math.min(STUDIO_STEPS.length - 1, activeIndex + 1)].id)}
                disabled={activeIndex === STUDIO_STEPS.length - 1}
                className={secondaryButton}
              >
                Next <ChevronRight size={13} aria-hidden />
              </button>
            </div>
          </section>

        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <LivePreview
            nameEn={nameEn}
            brand={brand}
            categoryPath={categoryPath}
            pricePaisa={pricePaisa}
            comparePaisa={comparePaisa}
            discount={discount}
            stockLabel={stockLabel}
            stockTone={stockTone}
            colourHexes={previewColours}
            imageUrl={previewImageUrl}
            visibility={visibility}
          />
          <ReadinessPanel readiness={readiness} activeStep={activeStep} onSelect={selectStep} />
          <SmartChecks checks={checks} />
        </div>
      </div>

      <div className="safe-bottom sticky bottom-0 z-20 flex flex-col gap-2 border-t border-[var(--color-border)] bg-white/95 px-4 py-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6">
        <p className="text-[10.5px] leading-4 text-[var(--color-text-sub)] sm:max-w-lg">
          Nothing is public until the listing has a picture and Admin approves it. You can save a draft at any time.
          {shownFieldErrors.length ? " Fix the fields marked in red, then save again." : ""}
        </p>
        <button type="submit" disabled={busy || !categories.length} className="cta-primary min-h-[44px] w-full disabled:cursor-not-allowed sm:w-auto">
          {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />}
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
      {afterForm}
    </form>
  );
}
