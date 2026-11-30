"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { CatalogCategory } from "@/lib/category-tree";

/**
 * Mother category → category → subcategory picker used by the product filters.
 *
 * It reads the same catalogue tree as the header, so a new node added through
 * the catalogue (seed or admin) shows up here without code changes. The picker
 * only chooses a target; the enclosing `<form>` submits it as `category`, and
 * the API expands the slug to that node plus all of its descendants.
 */
export function CategoryCascade({
  categories,
  value,
  idPrefix,
}: {
  categories: CatalogCategory[];
  /** Slug currently filtered on, so the picker opens on the right chain. */
  value: string;
  idPrefix: string;
}) {
  const chain = useMemo(() => {
    const byId = new Map(categories.map((category) => [category.id, category]));
    const target = categories.find((category) => category.slug === value);
    const ancestors: CatalogCategory[] = [];
    let node = target;
    while (node) {
      ancestors.unshift(node);
      node = node.parentId ? byId.get(node.parentId) : undefined;
    }
    return [ancestors[0]?.slug ?? "", ancestors[1]?.slug ?? "", ancestors[2]?.slug ?? ""];
  }, [categories, value]);

  const [selected, setSelected] = useState<string[]>(chain);
  const chainKey = chain.join("|");

  useEffect(() => {
    setSelected(chainKey ? chainKey.split("|") : ["", "", ""]);
  }, [chainKey]);

  const roots = useMemo(() => categories.filter((category) => category.parentId === null), [categories]);
  const mother = categories.find((category) => category.slug === selected[0]);
  const children = mother ? categories.filter((category) => category.parentId === mother.id) : [];
  const child = categories.find((category) => category.slug === selected[1]);
  const grandchildren = child ? categories.filter((category) => category.parentId === child.id) : [];
  const effective = selected[2] || selected[1] || selected[0] || "";

  const selectClass =
    "h-9 w-full appearance-none rounded-[4px] border border-[#D4D5D9] bg-white pl-2.5 pr-7 text-[12px] text-[#282C3F] outline-none transition focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4] disabled:cursor-not-allowed disabled:bg-[#F5F5F6] disabled:text-[#94969F]";
  const labelClass = "block text-[10px] font-bold uppercase tracking-[.08em] text-[#94969F]";

  return (
    <div className="mt-2.5 space-y-2">
      <input type="hidden" name="category" value={effective} />

      <label className="block">
        <span className={labelClass}>Mother category</span>
        <span className="relative mt-1 block">
          <select
            id={`${idPrefix}-mother`}
            value={selected[0]}
            onChange={(event) => setSelected([event.target.value, "", ""])}
            className={selectClass}
          >
            <option value="">All categories</option>
            {roots.map((category) => (
              <option key={category.id} value={category.slug}>
                {category.nameEn}
              </option>
            ))}
          </select>
          <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94969F]" aria-hidden />
        </span>
      </label>

      <label className="block">
        <span className={labelClass}>Category</span>
        <span className="relative mt-1 block">
          <select
            id={`${idPrefix}-child`}
            value={selected[1]}
            disabled={!children.length}
            onChange={(event) => setSelected([selected[0], event.target.value, ""])}
            className={selectClass}
          >
            <option value="">{mother ? `All ${mother.nameEn}` : "Choose a mother category"}</option>
            {children.map((category) => (
              <option key={category.id} value={category.slug}>
                {category.nameEn}
              </option>
            ))}
          </select>
          <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94969F]" aria-hidden />
        </span>
      </label>

      <label className="block">
        <span className={labelClass}>Subcategory</span>
        <span className="relative mt-1 block">
          <select
            id={`${idPrefix}-leaf`}
            value={selected[2]}
            disabled={!grandchildren.length}
            onChange={(event) => setSelected([selected[0], selected[1], event.target.value])}
            className={selectClass}
          >
            <option value="">{child ? `All ${child.nameEn}` : "Choose a category"}</option>
            {grandchildren.map((category) => (
              <option key={category.id} value={category.slug}>
                {category.nameEn}
              </option>
            ))}
          </select>
          <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94969F]" aria-hidden />
        </span>
      </label>

      {selected[0] || selected[1] || selected[2] ? (
        <button
          type="button"
          onClick={() => setSelected(["", "", ""])}
          className="text-[10.5px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] hover:underline"
        >
          Clear category
        </button>
      ) : (
        <p className="text-[10.5px] leading-4 text-[#94969F]">
          Pick a mother category, then a category, then a subcategory.
        </p>
      )}
    </div>
  );
}
