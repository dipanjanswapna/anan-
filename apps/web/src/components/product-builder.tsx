"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, LoaderCircle, Palette, Plus, Ruler, Save, Trash2, X } from "lucide-react";
import { formatTaka, paisaToTakaInput, takaToPaisa } from "@/lib/format";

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

let rowSeed = 0;
const nextKey = () => `row-${(rowSeed += 1)}`;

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

function Section({
  step,
  title,
  description,
  children,
}: {
  step: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-[#F2F4F8] px-4 py-5 first:border-t-0 sm:px-6 sm:py-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-[#FFF3F7] px-2.5 py-1 text-[9.5px] font-extrabold tracking-[.12em] text-[#D2406B]">{step}</span>
        <h2 className="text-[15px] font-extrabold text-[#33384A] sm:text-[16px]">{title}</h2>
      </div>
      <p className="mt-2 max-w-2xl text-[11.5px] leading-5 text-[#8C92A0]">{description}</p>
      <div className="mt-4 grid gap-4 sm:mt-5 sm:gap-5">{children}</div>
    </section>
  );
}

export type ProductPayload = Record<string, unknown>;

export function ProductBuilder({
  categories,
  product,
  submitLabel,
  onSubmit,
  busy,
  error,
  message,
  afterForm,
}: {
  categories: BuilderCategory[];
  product?: BuilderProduct | null;
  submitLabel: string;
  onSubmit: (payload: ProductPayload) => void | Promise<void>;
  busy: boolean;
  error?: string;
  message?: string;
  afterForm?: React.ReactNode;
}) {
  const editing = Boolean(product);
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
  const [customColour, setCustomColour] = useState({ name: "", hex: "#2F8A5B" });
  const [sizeDraft, setSizeDraft] = useState("");
  const [localError, setLocalError] = useState("");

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
  const discount = useMemo(() => {
    if (pricePaisa === null || comparePaisa === null || comparePaisa <= pricePaisa) return null;
    return Math.round(((comparePaisa - pricePaisa) / comparePaisa) * 100);
  }, [pricePaisa, comparePaisa]);
  const totalVariantStock = variantRows.reduce((sum, row) => sum + (Number.parseInt(row.stock, 10) || 0), 0);
  const colourCount = new Set(variantRows.map((row) => row.colorName.trim().toLowerCase()).filter(Boolean)).size;
  const sizeCount = new Set(variantRows.map((row) => row.size.trim().toLowerCase()).filter(Boolean)).size;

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
    if (nameEn.trim().length < 3) return setLocalError("Enter a product name of at least 3 characters.");
    if (!categoryId) return setLocalError("Choose a Mother Category, then a Category.");
    if (attributeState === "loading") return setLocalError("Category fields are still loading. Try saving again in a moment.");
    if (attributeState === "error") return setLocalError("Category fields could not be loaded. Refresh the page before saving.");
    const missingRequired = attributeDefs.find((definition) => definition.isRequired && !(attributeValues[definition.id] ?? "").trim());
    if (missingRequired) return setLocalError(`${missingRequired.labelEn} is required for this category.`);
    if (pricePaisa === null || pricePaisa < 100) return setLocalError("Enter a price of at least ৳1.");
    if (compareAt.trim() && comparePaisa === null) return setLocalError("The compare-at price is not a valid amount.");
    if (comparePaisa !== null && comparePaisa <= pricePaisa) return setLocalError("The compare-at price must be higher than the selling price.");
    const costPaisa = cost.trim() ? takaToPaisa(cost) : null;
    if (cost.trim() && costPaisa === null) return setLocalError("The cost price is not a valid amount.");

    const variants = variantRows
      .filter((row) => row.colorName.trim() && row.size.trim())
      .map((row) => ({
        colorName: row.colorName.trim(),
        colorHex: /^#[0-9a-fA-F]{6}$/.test(row.colorHex) ? row.colorHex : "#282C3F",
        size: row.size.trim(),
        ...(row.sku.trim() ? { sku: row.sku.trim() } : {}),
        ...(row.barcode.trim() ? { barcode: row.barcode.trim() } : {}),
        stockOnHand: Number.parseInt(row.stock, 10) || 0,
        ...(row.price.trim() && takaToPaisa(row.price) !== null ? { pricePaisa: takaToPaisa(row.price) } : {}),
      }));
    const duplicate = variants.find(
      (variant, index) =>
        variants.findIndex((other) => `${other.colorName.toLowerCase()}::${other.size.toLowerCase()}` === `${variant.colorName.toLowerCase()}::${variant.size.toLowerCase()}`) !== index,
    );
    if (duplicate) return setLocalError(`${duplicate.colorName} / ${duplicate.size} is listed twice. Each colour and size combination must be unique.`);
    if (variants.length && variants.some((variant) => variant.stockOnHand < 0)) return setLocalError("Variant stock cannot be negative.");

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
    if (sizeChart && (!sizeChart.headers.length || !sizeChart.rows.length)) {
      return setLocalError("A size chart needs at least one measurement column and one size row, or turn it off.");
    }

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

  const shownError = localError || error;

  return (
    <form onSubmit={submit} className="product-studio overflow-hidden rounded-[4px] border border-[#EFF1F6] bg-white shadow-[0_1px_2px_rgba(40,44,63,.04)]">
      <Section step="A · 01" title="Basic information" description="What the product is, who it is for and where it belongs in the catalogue.">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field-label">
            Product name (English) *
            <input value={nameEn} onChange={(event) => setNameEn(event.target.value)} maxLength={160} required minLength={3} placeholder="e.g. Handwoven cotton panjabi" className="field-input" />
          </label>
          <label className="field-label">
            Product name (বাংলা)
            <input value={nameBn} onChange={(event) => setNameBn(event.target.value)} maxLength={160} placeholder="ঐচ্ছিক বাংলা নাম" className="field-input" />
          </label>
          <label className="field-label">
            Brand
            <input value={brand} onChange={(event) => setBrand(event.target.value)} maxLength={80} placeholder="e.g. Aarong, ANAN Basics" className="field-input" />
            <span className="field-hint">Optional. Shown on the product page and used by brand filters.</span>
          </label>
          <div className="field-label">
            Category path *
            <div className="mt-1 grid gap-2 rounded-[4px] border border-[#EAEAEC] bg-[#FAFAFB] p-3 sm:grid-cols-3">
              <select
                value={motherId}
                onChange={(event) => {
                  setMotherId(event.target.value);
                  setBranchId("");
                  setCategoryId("");
                  setAttributeValues({});
                }}
                aria-label="Mother Category"
                className="rounded-[4px] border border-[#D4D5D9] bg-white px-2 py-2 text-[11.5px]"
              >
                <option value="">1. Mother Category</option>
                {categories.filter((category) => !category.parentId).map((category) => (
                  <option key={category.id} value={category.id}>{category.nameEn}</option>
                ))}
              </select>
              <select
                value={branchId}
                disabled={!motherId}
                onChange={(event) => {
                  setBranchId(event.target.value);
                  setCategoryId(event.target.value);
                  setAttributeValues({});
                }}
                aria-label="Category"
                className="rounded-[4px] border border-[#D4D5D9] bg-white px-2 py-2 text-[11.5px] disabled:bg-[#F5F5F6] disabled:text-[#94969F]"
              >
                <option value="">2. Category</option>
                {categories.filter((category) => category.parentId === motherId).map((category) => (
                  <option key={category.id} value={category.id}>{category.nameEn}</option>
                ))}
              </select>
              <select
                value={categoryId && categoryId !== branchId ? categoryId : branchId}
                disabled={!branchId}
                onChange={(event) => setCategoryId(event.target.value)}
                aria-label="Subcategory"
                className="rounded-[4px] border border-[#D4D5D9] bg-white px-2 py-2 text-[11.5px] disabled:bg-[#F5F5F6] disabled:text-[#94969F]"
              >
                <option value="">3. Subcategory</option>
                {branchId ? <option value={branchId}>Use this Category itself (no subcategory)</option> : null}
                {categories.filter((category) => category.parentId === branchId).map((category) => (
                  <option key={category.id} value={category.id}>{category.nameEn}</option>
                ))}
              </select>
            </div>
            {categoryId ? (
              <span className="mt-1 block text-[10.5px] font-semibold text-[#03A685]">
                Selected: {categoryChain(categories, categoryId).map((category) => category.nameEn).join(" → ")}
              </span>
            ) : (
              <span className="field-hint">Choose a Mother Category, then a Category. Pick a Subcategory when one applies.</span>
            )}
          </div>
        </div>
        <label className="field-label">
          Short description (English)
          <input value={shortDescriptionEn} onChange={(event) => setShortDescriptionEn(event.target.value)} maxLength={400} placeholder="One line that sells it: fabric, fit, finish" className="field-input" />
        </label>
        <label className="field-label">
          Short description (বাংলা)
          <input value={shortDescriptionBn} onChange={(event) => setShortDescriptionBn(event.target.value)} maxLength={400} placeholder="ঐচ্ছিক এক লাইনের বাংলা বর্ণনা" className="field-input" />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field-label">
            Description (English)
            <textarea value={descriptionEn} onChange={(event) => setDescriptionEn(event.target.value)} rows={5} maxLength={5000} placeholder="Materials, fit, what's included, care instructions…" className="field-input resize-y" />
          </label>
          <label className="field-label">
            Description (বাংলা)
            <textarea value={descriptionBn} onChange={(event) => setDescriptionBn(event.target.value)} rows={5} maxLength={5000} placeholder="ঐচ্ছিক বাংলা বিবরণ" className="field-input resize-y" />
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field-label">
            Tags
            <input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="panjabi, cotton, eid" className="field-input" />
            <span className="field-hint">Comma separated. Used for filtering and search.</span>
          </label>
          <label className="field-label">
            Search keywords
            <input value={searchKeywords} onChange={(event) => setSearchKeywords(event.target.value)} maxLength={300} placeholder="words shoppers might type" className="field-input" />
          </label>
        </div>
      </Section>

      <Section step="A · 01b" title="Category fields" description="These fields come from the category that ANAN Admin set up. They load automatically after you choose a category, and they appear on the product page as specifications and filters. A field marked * is required, so the product cannot be saved until you fill it in.">
        {!categoryId ? (
          <p className="rounded-[4px] border border-dashed border-[#D4D5D9] p-5 text-center text-[11.5px] text-[#94969F]">Choose a category above to load its product fields.</p>
        ) : attributeState === "loading" ? (
          <p className="inline-flex items-center gap-2 text-[11.5px] text-[#535766]"><LoaderCircle size={14} className="animate-spin" aria-hidden /> Loading category fields…</p>
        ) : attributeState === "error" ? (
          <p className="rounded-[4px] bg-amber-50 p-3 text-[11.5px] text-amber-900">Category fields could not be loaded. Refresh this page before saving.</p>
        ) : attributeDefs.length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {attributeDefs.map((definition) => {
              const value = attributeValues[definition.id] ?? "";
              const update = (next: string) => setAttributeValues((current) => ({ ...current, [definition.id]: next }));
              const label = (
                <>
                  {definition.labelEn}{definition.isRequired ? " *" : ""}
                  {definition.isFilterable ? <span className="ml-1 text-[9px] font-bold uppercase tracking-[.04em] text-[#03A685]">Filter</span> : null}
                </>
              );
              if (definition.type === "DROPDOWN") {
                return (
                  <label key={definition.id} className="field-label">
                    {label}
                    <select value={value} onChange={(event) => update(event.target.value)} required={definition.isRequired} className="field-input">
                      <option value="">Choose {definition.labelEn.toLowerCase()}</option>
                      {definition.options.map((option) => <option key={option.id} value={option.value}>{option.labelEn}</option>)}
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
                      required={definition.isRequired}
                      className="field-input min-h-[94px]"
                    >
                      {definition.options.map((option) => <option key={option.id} value={option.value}>{option.labelEn}</option>)}
                    </select>
                    <span className="field-hint">Hold Ctrl / Cmd to choose more than one.</span>
                  </label>
                );
              }
              if (definition.type === "BOOLEAN") {
                return (
                  <label key={definition.id} className="field-label">
                    {label}
                    <select value={value} onChange={(event) => update(event.target.value)} required={definition.isRequired} className="field-input">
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
                      <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#282C3F"} onChange={(event) => update(event.target.value.toUpperCase())} aria-label={`${definition.labelEn} colour`} className="h-9 w-12 rounded-[4px] border border-[#D4D5D9] bg-white p-1" />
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
                    required={definition.isRequired}
                    maxLength={definition.type === "TEXT" ? 1000 : undefined}
                    className="field-input"
                  />
                </label>
              );
            })}
          </div>
        ) : (
          <p className="rounded-[4px] border border-dashed border-[#D4D5D9] p-5 text-center text-[11.5px] text-[#94969F]">This category has no extra fields. You can save the product now.</p>
        )}
      </Section>

      <Section step="A · 02" title="Pricing" description="All amounts are in taka. Money is stored as integer paisa on the server.">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="field-label">
            Selling price (৳) *
            <input value={price} onChange={(event) => setPrice(event.target.value)} inputMode="decimal" required placeholder="2200" className="field-input" />
          </label>
          <label className="field-label">
            Regular price / compare-at (৳)
            <input value={compareAt} onChange={(event) => setCompareAt(event.target.value)} inputMode="decimal" placeholder="2500" className="field-input" />
            <span className="field-hint">Shown struck through. Must be higher than the selling price.</span>
          </label>
          <label className="field-label">
            Cost price (৳)
            <input value={cost} onChange={(event) => setCost(event.target.value)} inputMode="decimal" placeholder="1500" className="field-input" />
            <span className="field-hint">Private to you and Admin. Never shown to shoppers.</span>
          </label>
        </div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-[#fcfbfe] p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#94969F]">Storefront preview</p>
          <p className="mt-1.5 flex flex-wrap items-baseline gap-2">
            <span className="text-lg font-extrabold text-[#282C3F]">{pricePaisa !== null ? formatTaka(pricePaisa) : "৳—"}</span>
            {comparePaisa !== null && <span className="text-xs text-[#94969F] line-through">{formatTaka(comparePaisa)}</span>}
            {discount !== null && <span className="text-xs font-bold text-[#FF905A]">({discount}% OFF)</span>}
          </p>
        </div>
      </Section>

      <Section step="A · 03" title="Inventory" description="Stock, low-stock alerts and where the item ships from.">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="field-label">
            {variantRows.length ? "Stock (from variants)" : "Available stock *"}
            <input value={variantRows.length ? String(totalVariantStock) : stock} onChange={(event) => setStock(event.target.value)} disabled={variantRows.length > 0} inputMode="numeric" className="field-input disabled:bg-[#F5F5F6]" />
            <span className="field-hint">{variantRows.length ? "Sum of the variant stock below." : "Whole units available to sell."}</span>
          </label>
          <label className="field-label">
            Low stock alert at
            <input value={lowStockAlert} onChange={(event) => setLowStockAlert(event.target.value)} inputMode="numeric" className="field-input" />
          </label>
          <label className="field-label">
            Warehouse / location
            <input value={warehouse} onChange={(event) => setWarehouse(event.target.value)} maxLength={80} placeholder="Dhaka main warehouse" className="field-input" />
          </label>
        </div>
        <label className="flex items-center gap-2.5 text-[12px] font-semibold text-[#535766]">
          <input type="checkbox" checked={trackInventory} onChange={(event) => setTrackInventory(event.target.checked)} className="h-4 w-4 accent-[#FF3F6C]" />
          Track inventory and stop orders when stock reaches zero
        </label>
      </Section>

      <Section step="A · 04" title="Variants — colour and size" description="Pick a colour from the palette or add your own custom shade. Each colour × size combination gets its own stock, price, SKU and barcode. Leave SKU blank and ANAN generates it from the product code.">
        <div className="grid gap-4 rounded-xl border border-[#E9F0EA] bg-[linear-gradient(120deg,#F7FCF8_0%,#F6FBFF_100%)] p-4">
          <div>
            <p className="text-[11.5px] font-bold text-[#42505F]">1. Pick the colours</p>
            <p className="mt-0.5 text-[10.5px] text-[#7C8794]">Tap a colour to add it. Tap again to remove it.</p>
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
                      selected ? "border-[#2F8A5B] bg-white text-[#1F6B4A] shadow-[0_0_0_2px_rgba(47,138,91,.14)]" : "border-[#DCE5EC] bg-white/80 text-[#55606D] hover:border-[#B9DEC9]"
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
              <span className="flex items-center gap-1.5">
                <input type="color" value={customColour.hex} onChange={(event) => setCustomColour((current) => ({ ...current, hex: event.target.value.toUpperCase() }))} aria-label="Custom colour shade" className="h-9 w-12 rounded-[4px] border border-[#D4D5D9] bg-white p-1" />
                <span className="font-mono text-[11px] text-[#55606D]">{customColour.hex}</span>
              </span>
            </label>
            <button
              type="button"
              onClick={() => {
                const name = customColour.name.trim();
                if (!name) return setLocalError("Write a name for the custom colour.");
                addColour(name, customColour.hex);
                setCustomColour({ name: "", hex: "#2F8A5B" });
                setLocalError("");
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBE7D5] bg-white px-3 text-[11px] font-bold text-[#2F7A56] hover:border-[#9FD6B8]"
            >
              <Palette size={13} aria-hidden /> Add custom colour
            </button>
          </div>
          {colourList.length ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#E9F0EA] pt-2.5">
              <p className="text-[10.5px] font-bold uppercase tracking-[.06em] text-[#7C8794]">Chosen</p>
              {colourList.map((colour) => (
                <span key={colour.name.toLowerCase()} className="inline-flex items-center gap-1.5 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[#22303F] shadow-[0_1px_2px_rgba(34,48,63,.06)]">
                  <span className="h-2.5 w-2.5 rounded-full border border-black/10" style={{ backgroundColor: colour.hex }} aria-hidden />
                  {colour.name}
                  <button type="button" onClick={() => removeColour(colour.name)} aria-label={`Remove ${colour.name}`} className="grid h-4 w-4 place-items-center rounded-full text-[#9AA3AF] hover:bg-[#FFEDEF] hover:text-[#B0243F]">
                    <X size={10} aria-hidden />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <div className="grid gap-3 border-t border-[#E9F0EA] pt-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="field-label">
              2. Sizes
              <input value={sizeDraft} onChange={(event) => setSizeDraft(event.target.value)} placeholder="S, M, L, XL" className="field-input" />
              <span className="field-hint">Comma separated. Every chosen colour gets each size.</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setColourList([])}
                disabled={!colourList.length}
                className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-3 text-xs font-bold text-[#535766] disabled:opacity-40"
              >
                Clear colours
              </button>
              <button type="button" onClick={buildGrid} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2F8A5B] px-4 py-3 text-xs font-bold text-white hover:bg-[#277A50]">
                <Palette size={14} aria-hidden /> Build grid
              </button>
            </div>
          </div>
        </div>

        {variantRows.length ? (
          <div className="overflow-x-auto soft-scrollbar">
            <table className="w-full min-w-[720px] border-separate border-spacing-y-2 text-left text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider text-[#94969F]">
                  <th className="px-2 font-bold">Colour</th>
                  <th className="px-2 font-bold">Hex</th>
                  <th className="px-2 font-bold">Size</th>
                  <th className="px-2 font-bold">SKU (auto if blank)</th>
                  <th className="px-2 font-bold">Barcode (auto if blank)</th>
                  <th className="px-2 font-bold">Price (৳)</th>
                  <th className="px-2 font-bold">Stock</th>
                  <th className="px-2 font-bold"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody>
                {variantRows.map((row) => (
                  <tr key={row.key} className="bg-white">
                    <td className="px-2"><input value={row.colorName} onChange={(event) => updateVariant(row.key, { colorName: event.target.value })} maxLength={40} aria-label="Colour name" className="w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2" /></td>
                    <td className="px-2">
                      <span className="flex items-center gap-1.5">
                        <span className="h-5 w-5 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: /^#[0-9a-fA-F]{6}$/.test(row.colorHex) ? row.colorHex : "#282C3F" }} aria-hidden />
                        <input value={row.colorHex} onChange={(event) => updateVariant(row.key, { colorHex: event.target.value })} maxLength={7} aria-label="Colour hex" className="w-20 rounded-[4px] border border-[#EAEAEC] px-1.5 py-2 font-mono text-[11px]" />
                      </span>
                    </td>
                    <td className="px-2"><input value={row.size} onChange={(event) => updateVariant(row.key, { size: event.target.value })} maxLength={20} aria-label="Size" className="w-20 rounded-[4px] border border-[#EAEAEC] px-2 py-2" /></td>
                    <td className="px-2"><input value={row.sku} onChange={(event) => updateVariant(row.key, { sku: event.target.value })} maxLength={64} aria-label="SKU" placeholder="auto" className="w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 font-mono text-[11px]" /></td>
                    <td className="px-2"><input value={row.barcode} onChange={(event) => updateVariant(row.key, { barcode: event.target.value })} inputMode="numeric" maxLength={14} aria-label="Barcode" placeholder="8–14 digits" className="w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 font-mono text-[11px]" /></td>
                    <td className="px-2"><input value={row.price} onChange={(event) => updateVariant(row.key, { price: event.target.value })} inputMode="decimal" aria-label="Variant price" placeholder="same" className="w-20 rounded-[4px] border border-[#EAEAEC] px-2 py-2" /></td>
                    <td className="px-2"><input value={row.stock} onChange={(event) => updateVariant(row.key, { stock: event.target.value })} inputMode="numeric" aria-label="Variant stock" className="w-16 rounded-[4px] border border-[#EAEAEC] px-2 py-2" /></td>
                    <td className="px-2">
                      <button type="button" onClick={() => setVariantRows((rows) => rows.filter((item) => item.key !== row.key))} aria-label={`Remove ${row.colorName} ${row.size}`} className="grid h-8 w-8 place-items-center rounded-[4px] border border-[#EAEAEC] text-[#94969F] hover:border-rose-200 hover:text-rose-700">
                        <Trash2 size={13} aria-hidden />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-[4px] border border-dashed border-[#D4D5D9] p-5 text-center text-[11.5px] text-[#94969F]">
            No variants yet. A single-size product can use plain stock; a clothing or shoe listing should build a colour × size grid.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setVariantRows((rows) => [...rows, { key: nextKey(), colorName: "", colorHex: "#282C3F", size: "", sku: "", barcode: "", price: "", stock: "0" }])}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] hover:border-brand-300"
          >
            <Plus size={13} aria-hidden /> Add one variant
          </button>
          {variantRows.length > 0 && (
            <p className="text-[11px] text-[#94969F]">
              {variantRows.length} combinations · {colourCount} colours · {sizeCount} sizes · {totalVariantStock} units
            </p>
          )}
        </div>
      </Section>

      <Section step="A · 05" title="Size chart" description="Optional measurement table shown as “Size chart” on the product page, in centimetres or inches.">
        <label className="flex items-center gap-2.5 text-[12px] font-semibold text-[#535766]">
          <input type="checkbox" checked={chartEnabled} onChange={(event) => setChartEnabled(event.target.checked)} className="h-4 w-4 accent-[#FF3F6C]" />
          Show a size chart on this product
        </label>
        {chartEnabled && (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#535766]"><Ruler size={13} aria-hidden /> Unit</span>
              <select value={chartUnit} onChange={(event) => setChartUnit(event.target.value === "inch" ? "inch" : "cm")} aria-label="Size chart unit" className="rounded-[4px] border border-[#EAEAEC] px-2 py-1.5 text-xs">
                <option value="cm">Centimetres</option>
                <option value="inch">Inches</option>
              </select>
              <button type="button" onClick={() => setChartHeaders((headers) => [...headers, `Column ${headers.length + 1}`].slice(0, 6))} disabled={chartHeaders.length >= 6} className="inline-flex items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[11px] font-bold text-[#535766] disabled:opacity-40"><Plus size={12} aria-hidden /> Measurement column</button>
              <button type="button" onClick={() => setChartRows((rows) => [...rows, { key: nextKey(), size: "", cells: chartHeaders.map(() => "") }])} className="inline-flex items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[11px] font-bold text-[#535766]"><Plus size={12} aria-hidden /> Size row</button>
            </div>
            <div className="overflow-x-auto soft-scrollbar">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr>
                    <th className="p-1.5 text-[10px] uppercase tracking-wider text-[#94969F]">Size</th>
                    {chartHeaders.map((header, index) => (
                      <th key={index} className="p-1.5">
                        <input value={header} onChange={(event) => updateChartHeader(index, event.target.value)} maxLength={24} aria-label={`Measurement column ${index + 1}`} className="w-full rounded-[4px] border border-[#EAEAEC] px-2 py-1.5 text-[11px]" />
                      </th>
                    ))}
                    <th className="p-1.5"><span className="sr-only">Remove</span></th>
                  </tr>
                </thead>
                <tbody>
                  {chartRows.map((row) => (
                    <tr key={row.key}>
                      <td className="p-1.5"><input value={row.size} onChange={(event) => setChartRows((rows) => rows.map((item) => (item.key === row.key ? { ...item, size: event.target.value } : item)))} maxLength={20} aria-label="Size label" placeholder="M" className="w-20 rounded-[4px] border border-[#EAEAEC] px-2 py-1.5" /></td>
                      {chartHeaders.map((_, index) => (
                        <td key={index} className="p-1.5">
                          <input
                            value={row.cells[index] ?? ""}
                            onChange={(event) => setChartRows((rows) => rows.map((item) => (item.key === row.key ? { ...item, cells: chartHeaders.map((__, position) => (position === index ? event.target.value : (item.cells[position] ?? ""))) } : item)))}
                            maxLength={20}
                            aria-label={`${row.size || "Size"} ${chartHeaders[index] || "measurement"}`}
                            className="w-24 rounded-[4px] border border-[#EAEAEC] px-2 py-1.5"
                          />
                        </td>
                      ))}
                      <td className="p-1.5">
                        <button type="button" onClick={() => setChartRows((rows) => rows.filter((item) => item.key !== row.key))} aria-label="Remove size row" className="grid h-8 w-8 place-items-center rounded-[4px] border border-[#EAEAEC] text-[#94969F] hover:border-rose-200 hover:text-rose-700"><Trash2 size={13} aria-hidden /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Section>

      <Section step="A · 06" title="Shipping & specifications" description="Needed for accurate delivery fees and the Product details panel.">
        <div className="grid gap-4 sm:grid-cols-4">
          <label className="field-label">Weight (g)<input value={weightGrams} onChange={(event) => setWeightGrams(event.target.value)} inputMode="numeric" placeholder="450" className="field-input" /></label>
          <label className="field-label">Length (mm)<input value={lengthMm} onChange={(event) => setLengthMm(event.target.value)} inputMode="numeric" placeholder="300" className="field-input" /></label>
          <label className="field-label">Width (mm)<input value={widthMm} onChange={(event) => setWidthMm(event.target.value)} inputMode="numeric" placeholder="220" className="field-input" /></label>
          <label className="field-label">Height (mm)<input value={heightMm} onChange={(event) => setHeightMm(event.target.value)} inputMode="numeric" placeholder="40" className="field-input" /></label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="field-label">Shipping class<input value={shippingClass} onChange={(event) => setShippingClass(event.target.value)} maxLength={60} placeholder="Standard / Fragile" className="field-input" /></label>
          <label className="field-label">Manufacturer<input value={manufacturer} onChange={(event) => setManufacturer(event.target.value)} maxLength={120} placeholder="Factory or brand" className="field-input" /></label>
          <label className="field-label">Country of origin<input value={countryOfOrigin} onChange={(event) => setCountryOfOrigin(event.target.value)} maxLength={80} placeholder="Bangladesh" className="field-input" /></label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="field-label">Warranty (days)<input value={warrantyDays} onChange={(event) => setWarrantyDays(event.target.value)} inputMode="numeric" placeholder="0" className="field-input" /></label>
          <label className="field-label">Return window (days)<input value={returnDays} onChange={(event) => setReturnDays(event.target.value)} inputMode="numeric" placeholder="7" className="field-input" /></label>
          <label className="flex items-end gap-2.5 pb-2 text-[12px] font-semibold text-[#535766]">
            <input type="checkbox" checked={returnEligible} onChange={(event) => setReturnEligible(event.target.checked)} className="h-4 w-4 accent-[#FF3F6C]" />
            Returns and exchanges allowed
          </label>
        </div>
        <div className="grid gap-2">
          <p className="text-[11px] font-bold text-[#535766]">Specifications (shown in Product details)</p>
          {attributeRows.map((row) => (
            <div key={row.key} className="flex flex-wrap gap-2">
              <input value={row.label} onChange={(event) => setAttributeRows((rows) => rows.map((item) => (item.key === row.key ? { ...item, label: event.target.value } : item)))} maxLength={60} aria-label="Specification label" placeholder="Fabric" className="w-40 rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs" />
              <input value={row.value} onChange={(event) => setAttributeRows((rows) => rows.map((item) => (item.key === row.key ? { ...item, value: event.target.value } : item)))} maxLength={300} aria-label="Specification value" placeholder="100% cotton" className="min-w-[180px] flex-1 rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs" />
              <button type="button" onClick={() => setAttributeRows((rows) => rows.filter((item) => item.key !== row.key))} aria-label="Remove specification" className="grid h-9 w-9 place-items-center rounded-[4px] border border-[#EAEAEC] text-[#94969F] hover:border-rose-200 hover:text-rose-700"><Trash2 size={13} aria-hidden /></button>
            </div>
          ))}
          <button type="button" onClick={() => setAttributeRows((rows) => [...rows, { key: nextKey(), label: "", value: "" }])} className="inline-flex w-fit items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] hover:border-brand-300"><Plus size={13} aria-hidden /> Add specification</button>
        </div>
      </Section>

      <Section step="A · 07" title="SEO & publishing" description="Search preview, visibility and product video. A listing still goes live only after Admin approval.">
        <label className="field-label">Product video URL<input value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} maxLength={500} placeholder="https://…/product-demo.mp4" className="field-input" /><span className="field-hint">Optional direct video link. Media moderation applies.</span></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field-label">
            SEO title
            <input value={seoTitle} onChange={(event) => setSeoTitle(event.target.value)} maxLength={70} placeholder={nameEn.slice(0, 70) || "Product title for search"} className="field-input" />
            <span className="field-hint">{seoTitle.length}/70 characters</span>
          </label>
          <label className="field-label">
            Meta description
            <textarea value={seoDescription} onChange={(event) => setSeoDescription(event.target.value)} rows={3} maxLength={320} placeholder={shortDescriptionEn.slice(0, 320) || "One or two sentences for search results"} className="field-input resize-y" />
            <span className="field-hint">{seoDescription.length}/320 characters</span>
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field-label">
            Product type
            <select value={productType} onChange={(event) => setProductType(event.target.value as typeof productType)} className="field-input">
              {PRODUCT_TYPES.map((type) => (
                <option key={type.value} value={type.value}>{type.label}</option>
              ))}
            </select>
            <span className="field-hint">A listing with variants is always stored as Variable.</span>
          </label>
          <label className="field-label">
            Visibility
            <select value={visibility} onChange={(event) => setVisibility(event.target.value as "PUBLIC" | "HIDDEN")} className="field-input">
              <option value="PUBLIC">Public — show in the catalogue once approved</option>
              <option value="HIDDEN">Hidden — approved but not listed</option>
            </select>
          </label>
        </div>
        <p className="break-all text-[11px] text-[#94969F]">
          {editing && product ? `Product code ${product.productCode}` : "A unique 8-digit product code is generated when you save."}
          {" · URL slug: "}
          {(nameEn || "product").toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-") || "product"}
          {editing && product ? " (kept from the first save)" : ""}
        </p>
      </Section>

      {(shownError || message) && (
        <div className="px-5 pb-2 sm:px-7">
          {shownError && <p role="alert" className="flex items-start gap-2 rounded-[4px] bg-red-50 p-3 text-xs leading-5 text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />{shownError}</p>}
          {message && <p role="status" className="rounded-[4px] bg-emerald-50 p-3 text-xs leading-5 text-emerald-700">{message}</p>}
        </div>
      )}

      <div className="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-[#F2F4F8] bg-white/95 px-4 py-4 backdrop-blur sm:flex-row sm:items-center sm:gap-3 sm:px-6 lg:px-8">
        <button disabled={busy || !categories.length} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#2F8A5B_0%,#3FA0C9_100%)] px-5 py-3 text-xs font-bold text-white transition hover:brightness-105 disabled:opacity-50 sm:w-auto">
          {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />}
          {submitLabel}
        </button>
        <p className="text-[10.5px] leading-4 text-[#8C92A0] sm:text-[11px]">Nothing is public until the listing has a picture and Admin approves it. You can save a draft at any time.</p>
      </div>
      {afterForm}
    </form>
  );
}
