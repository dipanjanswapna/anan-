"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Search, ShoppingBag, Tag, X } from "lucide-react";
import { formatPaisa } from "./social-ui";

export type TaggableProduct = {
  id: string;
  nameEn: string;
  nameBn?: string | null;
  slug: string;
  pricePaisa: string;
  images?: Array<{ url?: string | null }>;
  imageUrl?: string | null;
  seller?: { storeName?: string } | null;
};

type Props = {
  value: TaggableProduct[];
  onChange: (products: TaggableProduct[]) => void;
  required?: boolean;
  max?: number;
  hint?: string;
};

const imageOf = (product: TaggableProduct) => product.imageUrl ?? product.images?.[0]?.url ?? null;

export function ProductTagger({ value, onChange, required = true, max = 5, hint }: Props) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<TaggableProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ limit: "8", sort: "newest" });
      if (query.trim()) params.set("search", query.trim());
      fetch(`/api/social/products?${params.toString()}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data?.message ?? "Could not load the catalogue.");
          return data as { items?: TaggableProduct[] };
        })
        .then((data) => {
          if (id !== requestId.current) return;
          setOptions(data.items ?? []);
          setError("");
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted || id !== requestId.current) return;
          setOptions([]);
          setError(cause instanceof Error ? cause.message : "Could not load the catalogue.");
        })
        .finally(() => {
          if (id === requestId.current) setLoading(false);
        });
    }, query ? 250 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const selectedIds = useMemo(() => new Set(value.map((product) => product.id)), [value]);
  const atLimit = value.length >= max;

  const toggle = (product: TaggableProduct) => {
    if (selectedIds.has(product.id)) {
      onChange(value.filter((item) => item.id !== product.id));
      return;
    }
    if (atLimit) return;
    onChange([...value, product]);
  };

  return (
    <div className="rounded-[6px] border border-[#EAEAEC] bg-white p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-[#282C3F]">
            <Tag size={13} className="text-brand-600" aria-hidden />
            Product tag
            {required ? (
              <span className="rounded-[3px] bg-[#FFF0F4] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-[.08em] text-brand-700">
                Required
              </span>
            ) : (
              <span className="text-[10px] font-semibold text-[#94969F]">Optional</span>
            )}
          </p>
          <p className="mt-0.5 text-[10.5px] leading-4 text-[#94969F]">
            {hint ?? "Shoppers see a buy button on your post — tagged products come from the live ANAN catalogue."}
          </p>
        </div>
        <span className="shrink-0 text-[10.5px] font-bold text-[#94969F]">
          {value.length}/{max}
        </span>
      </div>

      {value.length ? (
        <ul className="mt-2.5 flex flex-wrap gap-1.5">
          {value.map((product) => (
            <li key={product.id} className="flex items-center gap-1.5 rounded-full bg-[#FFF7F9] py-1 pl-2 pr-1 text-[11px] font-bold text-[#282C3F] ring-1 ring-brand-100">
              <ShoppingBag size={11} className="text-brand-600" aria-hidden />
              <span className="max-w-[150px] truncate">{product.nameEn}</span>
              <button
                type="button"
                onClick={() => toggle(product)}
                aria-label={`Remove ${product.nameEn}`}
                className="grid h-5 w-5 place-items-center rounded-full text-[#94969F] transition hover:bg-white hover:text-brand-700"
              >
                <X size={11} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="relative mt-2.5">
        <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#94969F]" aria-hidden />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search products by name"
          aria-label="Search products to tag"
          className="w-full rounded-[4px] border border-[#EAEAEC] bg-white py-2 pl-8 pr-3 text-[12.5px] text-[#282C3F] outline-none transition focus:border-brand-400"
        />
      </div>

      <div className="soft-scrollbar mt-2 max-h-[168px] space-y-1 overflow-y-auto">
        {loading ? (
          <p className="flex items-center gap-1.5 px-1 py-3 text-[11px] text-[#94969F]">
            <Loader2 size={12} className="animate-spin" aria-hidden /> Loading catalogue…
          </p>
        ) : error ? (
          <p className="px-1 py-3 text-[11px] font-semibold text-brand-700">{error}</p>
        ) : options.length === 0 ? (
          <p className="px-1 py-3 text-[11px] text-[#94969F]">No approved product matches that search.</p>
        ) : (
          options.map((product) => {
            const selected = selectedIds.has(product.id);
            return (
              <button
                key={product.id}
                type="button"
                onClick={() => toggle(product)}
                disabled={!selected && atLimit}
                aria-pressed={selected}
                className={`flex w-full items-center gap-2 rounded-[4px] px-1.5 py-1.5 text-left transition ${
                  selected ? "bg-[#FFF0F4]" : "hover:bg-[#F5F5F6]"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-[4px] bg-[#F5F5F6]">
                  {imageOf(product) ? (
                    <img src={imageOf(product) ?? ""} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <ShoppingBag size={13} className="text-[#94969F]" aria-hidden />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-bold text-[#282C3F]">{product.nameEn}</span>
                  <span className="block truncate text-[10px] text-[#94969F]">
                    {product.seller?.storeName ? `${product.seller.storeName} · ` : ""}
                    {formatPaisa(product.pricePaisa)}
                  </span>
                </span>
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full ${selected ? "bg-brand-600 text-white" : "border border-[#D4D5D9] text-transparent"}`}>
                  <Check size={12} aria-hidden />
                </span>
              </button>
            );
          })
        )}
      </div>

      {required && value.length === 0 ? (
        <p role="status" className="mt-2 text-[10.5px] font-semibold text-brand-700">
          Add at least one product to publish.
        </p>
      ) : null}
    </div>
  );
}
