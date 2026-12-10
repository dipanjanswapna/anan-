"use client";

import { useMemo, useState } from "react";

export type CouponProductOption = {
  id: string;
  nameEn: string;
  productCode?: string;
  sku?: string | null;
  categoryName: string;
  categoryPath?: string;
  storeName?: string;
  pricePaisa?: string;
};

export type CouponCategoryOption = {
  id: string;
  nameEn: string;
  path?: string;
  parentId?: string | null;
};

function norm(value: string | undefined | null) {
  return (value ?? "").toLowerCase().trim();
}

function productSearchText(product: CouponProductOption) {
  return [product.nameEn, product.productCode, product.sku, product.categoryName, product.categoryPath, product.storeName].map(norm).join(" ");
}

function categorySearchText(category: CouponCategoryOption) {
  return [category.nameEn, category.path].map(norm).join(" ");
}

/**
 * Searchable multi-select with removable chips. Selected items stay visible
 * as chips even when they do not match the current search text.
 */
export function CouponMultiSelect({
  label,
  hint,
  placeholder,
  items,
  selectedIds,
  onToggle,
  onClear,
  itemLabel,
  itemSub,
  searchText,
  emptyText,
  limit = 120,
}: {
  label: string;
  hint: string;
  placeholder: string;
  items: { id: string; label: string; sub?: string; search: string }[];
  selectedIds: string[];
  onToggle: (id: string, checked: boolean) => void;
  onClear: () => void;
  itemLabel: (id: string) => string;
  itemSub?: (id: string) => string | undefined;
  searchText: (id: string) => string;
  emptyText: string;
  limit?: number;
}) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const needle = norm(query);
  const matches = useMemo(
    () => (needle ? items.filter((item) => item.search.includes(needle)) : items),
    [items, needle],
  );
  const visible = showAll || needle ? matches : matches.slice(0, limit);
  const hiddenCount = matches.length - visible.length;

  return (
    <div className="rounded-[4px] border border-[#EAEAEC] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[.08em] text-[#94969F]">{label}</p>
          <p className="mt-1 max-w-[560px] text-[10.5px] leading-4 text-[#94969F]">{hint}</p>
        </div>
        {selectedIds.length > 0 && (
          <span className="rounded-full bg-[#EEF4FF] px-2 py-0.5 text-[10.5px] font-bold text-[#3155a6]">
            {selectedIds.length} selected
          </span>
        )}
      </div>

      {selectedIds.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {selectedIds.map((id) => (
            <span key={id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#F5F5F6] py-0.5 pl-2 pr-1 text-[10.5px] font-bold text-[#282C3F]">
              <span className="truncate">{itemLabel(id)}</span>
              <button type="button" aria-label={`Remove ${itemLabel(id)}`} onClick={() => onToggle(id, false)} className="shrink-0 rounded-full px-1 text-[#d92c52]">×</button>
            </span>
          ))}
          <button type="button" onClick={onClear} className="text-[10.5px] font-bold text-[#FF3F6C] underline">Clear all</button>
        </div>
      )}

      <input value={query} onChange={(event) => setQuery(event.target.value)} className="field-input mt-2" placeholder={placeholder} aria-label={`Search ${label}`} />
      <span className="mt-1 block text-[10px] text-[#94969F]">
        {matches.length} match{matches.length === 1 ? "" : "es"} · showing {visible.length}
      </span>

      <div className="mt-1 max-h-44 space-y-1 overflow-auto pr-1">
        {visible.map((item) => {
          const checked = selectedIds.includes(item.id);
          return (
            <label key={item.id} className="flex items-center gap-2 rounded bg-[#FAFAFB] px-2 py-1.5 text-[11.5px] text-[#535766]">
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => onToggle(item.id, event.target.checked)}
                className="accent-[#FF3F6C]"
              />
              <span className="min-w-0">
                <span className="block truncate font-semibold">{item.label}</span>
                {item.sub && <span className="block truncate text-[10px] text-[#94969F]">{item.sub}</span>}
              </span>
            </label>
          );
        })}
        {!visible.length && <p className="px-1 py-2 text-[11px] text-[#94969F]">{needle ? "No match for this search." : emptyText}</p>}
      </div>

      {hiddenCount > 0 && (
        <button type="button" onClick={() => setShowAll(true)} className="mt-1 text-[11px] font-bold text-[#FF3F6C] underline">
          Show {hiddenCount} more
        </button>
      )}
      {showAll && !needle && matches.length > visible.length && (
        <button type="button" onClick={() => setShowAll(false)} className="mt-1 text-[11px] font-bold text-[#535766] underline">Show less</button>
      )}
    </div>
  );
}

export function CouponProductPicker({
  products,
  selectedIds,
  onToggle,
  onClear,
  sellerScoped,
}: {
  products: CouponProductOption[];
  selectedIds: string[];
  onToggle: (id: string, checked: boolean) => void;
  onClear: () => void;
  sellerScoped?: boolean;
}) {
  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const items = useMemo(
    () =>
      products.map((product) => ({
        id: product.id,
        label: product.nameEn,
        sub: [product.productCode ? `Code ${product.productCode}` : null, product.sku ? `SKU ${product.sku}` : null, product.categoryPath ?? product.categoryName, product.storeName ?? null].filter(Boolean).join(" · ") || undefined,
        search: productSearchText(product),
      })),
    [products],
  );
  const labelFor = (id: string) => byId.get(id)?.nameEn ?? id;
  const subFor = (id: string) => {
    const product = byId.get(id);
    if (!product) return undefined;
    return [product.productCode, product.categoryPath ?? product.categoryName].filter(Boolean).join(" · ") || undefined;
  };
  return (
    <CouponMultiSelect
      label="Limit to certain products"
      hint={sellerScoped ? "Limit this coupon to only work with certain products. Search by name, product code or SKU. Only your products are listed. Leave empty for all your products." : "Limit this coupon to only work with certain products. Search by name, product code, SKU, category or store. Leave empty for all products."}
      placeholder="Search products by name, code or SKU…"
      items={items}
      selectedIds={selectedIds}
      onToggle={onToggle}
      onClear={onClear}
      itemLabel={labelFor}
      itemSub={subFor}
      searchText={(id) => productSearchText(byId.get(id) ?? ({ nameEn: "", categoryName: "" } as CouponProductOption))}
      emptyText={sellerScoped ? "You have no products yet." : "No approved products loaded."}
    />
  );
}

export function CouponCategoryPicker({
  categories,
  selectedIds,
  onToggle,
  onClear,
  sellerScoped,
}: {
  categories: CouponCategoryOption[];
  selectedIds: string[];
  onToggle: (id: string, checked: boolean) => void;
  onClear: () => void;
  sellerScoped?: boolean;
}) {
  const byId = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const items = useMemo(
    () =>
      categories.map((category) => ({
        id: category.id,
        label: category.path ?? category.nameEn,
        sub: undefined,
        search: categorySearchText(category),
      })),
    [categories],
  );
  return (
    <CouponMultiSelect
      label="Apply to categories"
      hint={sellerScoped ? "Apply this coupon to every product under the selected categories. You can pick categories from different groups. Leave empty for all your categories." : "Apply this coupon to every product under the selected categories. You can pick categories from different groups. Leave empty for all categories."}
      placeholder="Search categories…"
      items={items}
      selectedIds={selectedIds}
      onToggle={onToggle}
      onClear={onClear}
      itemLabel={(id) => byId.get(id)?.path ?? byId.get(id)?.nameEn ?? id}
      searchText={(id) => categorySearchText(byId.get(id) ?? ({ id, nameEn: "" } as CouponCategoryOption))}
      emptyText="No categories loaded."
    />
  );
}
