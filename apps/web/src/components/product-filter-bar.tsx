"use client";

import Link from "next/link";
import { ArrowUpDown, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { CatalogCategory } from "@/lib/category-tree";
import { CategoryCascade } from "@/components/category-cascade";

const sorts = [
  { value: "newest", label: "Recommended" },
  { value: "popular", label: "Most popular" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "name_asc", label: "Name: A to Z" },
];

export type ListingFilters = {
  q: string;
  category: string;
  sort: string;
  min: string;
  max: string;
  inStock: boolean;
  onSale: boolean;
  preorder: boolean;
  rating: string;
  brand: string;
  attributes: Record<string, string>;
};

export type ListingFilterAttribute = {
  id: string;
  labelEn: string;
  options: { id: string; value: string; labelEn: string }[];
};

function buildHref(current: ListingFilters, overrides: Partial<ListingFilters>) {
  const merged = { ...current, ...overrides };
  const params = new URLSearchParams();
  if (merged.q) params.set("q", merged.q);
  if (merged.category) params.set("category", merged.category);
  if (merged.sort && merged.sort !== "newest") params.set("sort", merged.sort);
  if (merged.min) params.set("min", merged.min);
  if (merged.max) params.set("max", merged.max);
  if (merged.inStock) params.set("stock", "true");
  if (merged.preorder) params.set("preorder", "true");
  if (merged.onSale) params.set("sale", "true");
  if (merged.rating) params.set("rating", merged.rating);
  if (merged.brand) params.set("brand", merged.brand);
  for (const [id, value] of Object.entries(merged.attributes)) {
    if (value) params.set(`attr_${id}`, value);
  }
  const query = params.toString();
  return query ? `/products?${query}` : "/products";
}

/**
 * Mobile action bar from the brand guidelines: a fixed 48px strip split 50/50
 * into SORT and FILTER, each opening a bottom sheet. Desktop uses the sidebar.
 */
export function ProductFilterBar({
  categories,
  current,
  resultCount,
  attributes = [],
}: {
  categories: CatalogCategory[];
  current: ListingFilters;
  resultCount: number;
  attributes?: ListingFilterAttribute[];
}) {
  const [sheet, setSheet] = useState<"sort" | "filter" | null>(null);

  useEffect(() => {
    if (!sheet) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSheet(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [sheet]);

  return (
    <>
      <div className="fixed inset-x-0 bottom-0 z-30 flex h-12 border-t border-[#EAEAEC] bg-white shadow-[0_-2px_12px_rgba(40,44,63,0.07)] lg:hidden">
        <button
          type="button"
          onClick={() => setSheet("sort")}
          className="flex flex-1 items-center justify-center gap-2 text-[12px] font-bold uppercase tracking-[.08em] text-[#282C3F]"
        >
          <ArrowUpDown size={15} aria-hidden /> Sort
        </button>
        <span className="my-2 w-px bg-[#EAEAEC]" aria-hidden />
        <button
          type="button"
          onClick={() => setSheet("filter")}
          className="flex flex-1 items-center justify-center gap-2 text-[12px] font-bold uppercase tracking-[.08em] text-[#282C3F]"
        >
          <SlidersHorizontal size={15} aria-hidden /> Filter
        </button>
      </div>

      {sheet ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Close" onClick={() => setSheet(null)} className="absolute inset-0 bg-black/50" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={sheet === "sort" ? "Sort products" : "Filter products"}
            className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-[8px] bg-white"
          >
            <div className="sticky top-0 flex items-center justify-between border-b border-[#EAEAEC] bg-white px-4 py-3">
              <p className="text-[13px] font-bold uppercase tracking-[.06em] text-[#282C3F]">
                {sheet === "sort" ? "Sort by" : "Filters"}
              </p>
              <button type="button" onClick={() => setSheet(null)} aria-label="Close sheet" className="text-[#535766]">
                <X size={18} aria-hidden />
              </button>
            </div>

            {sheet === "sort" ? (
              <ul className="py-1">
                {sorts.map((option) => (
                  <li key={option.value}>
                    <Link
                      href={buildHref(current, { sort: option.value })}
                      scroll={false}
                      onClick={() => setSheet(null)}
                      className={`block px-4 py-3 text-[13px] ${
                        current.sort === option.value ? "font-bold text-[#C21847]" : "text-[#282C3F]"
                      }`}
                    >
                      {option.label}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <form action="/products" className="px-4 py-4">
                {current.q ? <input type="hidden" name="q" value={current.q} /> : null}
                {current.sort !== "newest" ? <input type="hidden" name="sort" value={current.sort} /> : null}
                <p className="text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">
                  {resultCount} {resultCount === 1 ? "product" : "products"}
                </p>
                <div className="mt-3">
                  <p className="text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Category</p>
                  <CategoryCascade categories={categories} value={current.category} idPrefix="sheet" />
                </div>
                {attributes.map((attribute) => (
                  <label key={attribute.id} className="mt-3 block text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">
                    {attribute.labelEn}
                    <select
                      name={`attr_${attribute.id}`}
                      defaultValue={current.attributes[attribute.id] ?? ""}
                      className="mt-1.5 h-10 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-2 text-[13px] font-normal normal-case tracking-normal text-[#282C3F]"
                    >
                      <option value="">Any {attribute.labelEn.toLowerCase()}</option>
                      {attribute.options.map((option) => (
                        <option key={option.id} value={option.value}>{option.labelEn}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <div className="mt-3 flex gap-2">
                  <label className="flex-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">
                    Min ৳
                    <input name="min" defaultValue={current.min} inputMode="numeric" className="mt-1.5 h-10 w-full rounded-[4px] border border-[#D4D5D9] px-2 text-[13px] font-normal" />
                  </label>
                  <label className="flex-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">
                    Max ৳
                    <input name="max" defaultValue={current.max} inputMode="numeric" className="mt-1.5 h-10 w-full rounded-[4px] border border-[#D4D5D9] px-2 text-[13px] font-normal" />
                  </label>
                </div>
                <label className="mt-3 block text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">
                  Seller rating
                  <select name="rating" defaultValue={current.rating} className="mt-1.5 h-10 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-2 text-[13px] font-normal normal-case tracking-normal text-[#282C3F]">
                    <option value="">Any rating</option>
                    <option value="4">4 stars and above</option>
                    <option value="3">3 stars and above</option>
                    <option value="2">2 stars and above</option>
                  </select>
                </label>
                <div className="mt-4 space-y-2.5 border-t border-[#EAEAEC] pt-3">
                  <label className="flex items-center gap-2 text-[12.5px] text-[#282C3F]">
                    <input type="checkbox" name="stock" value="true" defaultChecked={current.inStock} className="h-4 w-4 accent-[#FF3F6C]" /> In stock only
                  </label>
                  <label className="flex items-center gap-2 text-[12.5px] text-[#282C3F]">
                    <input type="checkbox" name="preorder" value="true" defaultChecked={current.preorder} className="h-4 w-4 accent-[#FF3F6C]" /> Pre-order only
                  </label>
                  <label className="flex items-center gap-2 text-[12.5px] text-[#282C3F]">
                    <input type="checkbox" name="sale" value="true" defaultChecked={current.onSale} className="h-4 w-4 accent-[#FF3F6C]" /> On sale
                  </label>
                </div>
                <div className="mt-4 flex gap-2">
                  <Link href="/products" className="cta-outline flex-1">Clear all</Link>
                  <button type="submit" className="cta-primary flex-[1.4]">Apply</button>
                </div>
                <div className="h-14" aria-hidden />
              </form>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
