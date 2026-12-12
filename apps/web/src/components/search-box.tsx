"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatTaka } from "@/lib/format";

type Suggestion = {
  id: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  brand: string | null;
  pricePaisa: string;
  inStock: boolean;
  imageUrl: string | null;
};
type Payload = {
  products: Suggestion[];
  brands: string[];
  categories: { slug: string; nameEn: string; nameBn: string | null }[];
};

const empty: Payload = { products: [], brands: [], categories: [] };

/**
 * Instant search box.
 *
 * Typing suggests products (name, brand, SKU, category) after a short pause.
 * The same form still submits to /products, so search works without JavaScript
 * and the suggestion panel is only an accelerator.
 */
export function SearchBox({ initialQuery = "", category = "" }: { initialQuery?: string; category?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initialQuery);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<Payload>(empty);
  const [active, setActive] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = value.trim();
    if (query.length < 2 || query === initialQuery) {
      setData(empty);
      setLoading(false);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/catalog/search/suggestions?q=${encodeURIComponent(query)}`, { cache: "no-store", signal: controller.signal })
        .then((response) => (response.ok ? response.json() : empty))
        .then((payload: Payload) => {
          setData({
            products: payload.products ?? [],
            brands: payload.brands ?? [],
            categories: payload.categories ?? [],
          });
          setActive(-1);
        })
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, 180);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [value, initialQuery]);

  useEffect(() => {
    function onClickOutside(event: MouseEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const items = data.products;
  const hasSuggestions = items.length > 0 || data.brands.length > 0 || data.categories.length > 0;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setOpen(false);
    const params = new URLSearchParams();
    if (value.trim()) params.set("q", value.trim());
    if (category) params.set("category", category);
    router.push(params.toString() ? `/products?${params.toString()}` : "/products");
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(items.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(-1, index - 1));
    } else if (event.key === "Enter" && active >= 0 && items[active]) {
      event.preventDefault();
      setOpen(false);
      router.push(`/products/${encodeURIComponent(items[active].slug)}`);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div ref={wrapRef} className="relative w-full max-w-md">
      <form action="/products" role="search" onSubmit={submit} className="flex w-full gap-2">
        <label className="flex h-10 flex-1 items-center gap-2 rounded-[4px] bg-[#F5F5F6] px-3 focus-within:bg-white focus-within:ring-1 focus-within:ring-[#EAEAEC]">
          <Search size={15} className="text-[#94969F]" aria-hidden />
          <input
            name="q"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            autoComplete="off"
            aria-label="Search products"
            role="combobox"
            aria-expanded={open}
            aria-controls="search-suggestions"
            aria-autocomplete="list"
            placeholder="Search name, brand, SKU or বাংলা"
            className="w-full bg-transparent text-[13px] text-[#282C3F] outline-none placeholder:text-[#94969F]"
          />
          {value ? (
            <button type="button" aria-label="Clear search" onClick={() => { setValue(""); setData(empty); }} className="text-[#94969F] hover:text-[#282C3F]">
              <X size={14} aria-hidden />
            </button>
          ) : null}
        </label>
        {category && <input type="hidden" name="category" value={category} />}
        <button className="cta-primary h-10 shrink-0 px-4">Search</button>
      </form>

      {open && value.trim().length >= 2 ? (
        <div id="search-suggestions" role="listbox" className="absolute left-0 right-0 top-[46px] z-40 max-h-[70vh] overflow-y-auto rounded-[4px] border border-[#EAEAEC] bg-white shadow-[0_12px_32px_rgba(40,44,63,.14)]">
          {loading && !hasSuggestions ? (
            <p className="flex items-center gap-2 px-3 py-3 text-[12px] text-[#94969F]"><LoaderCircle size={13} className="animate-spin" aria-hidden /> Searching…</p>
          ) : null}
          {!loading && !hasSuggestions ? (
            <p className="px-3 py-3 text-[12px] text-[#94969F]">No match yet. Try another word or a brand name.</p>
          ) : null}

          {items.length ? (
            <ul className="py-1">
              {items.map((item, index) => (
                <li key={item.id}>
                  <Link
                    href={`/products/${encodeURIComponent(item.slug)}`}
                    onClick={() => setOpen(false)}
                    role="option"
                    aria-selected={active === index}
                    className={`flex items-center gap-2.5 px-3 py-2 ${active === index ? "bg-[#F5F5F6]" : "hover:bg-[#FAFAFB]"}`}
                  >
                    <span className="h-9 w-9 shrink-0 overflow-hidden rounded bg-[#F5F5F6]">
                      {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-semibold text-[#282C3F]">{item.nameEn}</span>
                      <span className="block truncate text-[10.5px] text-[#94969F]">
                        {item.brand ? `${item.brand} · ` : ""}{item.inStock ? "In stock" : "Pre-order / out of stock"}
                      </span>
                    </span>
                    <span className="shrink-0 text-[12px] font-bold text-[#282C3F]">{formatTaka(item.pricePaisa)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}

          {data.brands.length ? (
            <div className="border-t border-[#F5F5F6] px-3 py-2">
              <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#94969F]">Brands</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {data.brands.map((brand) => (
                  <Link key={brand} href={`/products?brand=${encodeURIComponent(brand)}`} onClick={() => setOpen(false)} className="rounded-[4px] border border-[#EAEAEC] px-2 py-1 text-[11px] font-semibold text-[#535766] hover:border-[#FF3F6C]">
                    {brand}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {data.categories.length ? (
            <div className="border-t border-[#F5F5F6] px-3 py-2">
              <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#94969F]">Categories</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {data.categories.map((categoryRow) => (
                  <Link key={categoryRow.slug} href={`/products?category=${encodeURIComponent(categoryRow.slug)}`} onClick={() => setOpen(false)} className="rounded-[4px] bg-[#FFF0F4] px-2 py-1 text-[11px] font-semibold text-[#FF3F6C]">
                    {categoryRow.nameEn}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              router.push(`/products?q=${encodeURIComponent(value.trim())}`);
            }}
            className="block w-full border-t border-[#F5F5F6] px-3 py-2.5 text-left text-[11.5px] font-bold text-[#FF3F6C] hover:bg-[#FAFAFB]"
          >
            See all results for “{value.trim()}”
          </button>
        </div>
      ) : null}
    </div>
  );
}
