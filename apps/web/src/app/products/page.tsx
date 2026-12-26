import { serverFetch } from "@/lib/server-fetch";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, PackageSearch } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { CatalogProductCard, type CatalogProduct } from "@/components/catalog-product-card";
import { ProductFilterBar } from "@/components/product-filter-bar";
import { SearchBox } from "@/components/search-box";
import { CategoryCascade } from "@/components/category-cascade";
import { takaToPaisa } from "@/lib/format";
import { getCategoryTree, type CatalogCategory } from "@/lib/category-tree";

type CatalogResponse = { items: CatalogProduct[]; pagination: { page: number; limit: number; total: number; totalPages: number; nextCursor?: string | null } };
type CreatorPick = { id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption: string | null; creator: { handle: string; displayName: string }; products: { product: { id: string; nameEn: string; slug: string } }[] };
type CreatorFeed = { items: CreatorPick[] };
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type FilterAttribute = {
  id: string;
  labelEn: string;
  labelBn: string | null;
  type: string;
  options: { id: string; value: string; labelEn: string; labelBn: string | null }[];
};

// Catalogue prices, stock and store data must be live on every request; a
// prerendered page would show numbers that are already out of date.
export const dynamic = "force-dynamic";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
const sorts = [
  { value: "newest", label: "Recommended" },
  { value: "popular", label: "Most popular" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "name_asc", label: "Name: A to Z" },
];
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = await searchParams;
  const q = first(params.q)?.trim() ?? "";
  const category = first(params.category)?.trim() ?? "";
  const page = Math.max(1, Number.parseInt(first(params.page) ?? "1", 10) || 1);
  const hasPrivateFilters = Boolean(
    first(params.min) || first(params.max) || first(params.stock) || first(params.sale) ||
    first(params.preorder) || first(params.brand) || first(params.rating) ||
    Object.keys(params).some((key) => key.startsWith("attr_")),
  );
  const title = q ? `Search: ${q}` : category ? `${category} products` : "All products";
  const description = q
    ? `Search ANAN for “${q}” from approved sellers across Bangladesh.`
    : category
      ? `Shop ${category} on ANAN from approved sellers, with cash on delivery across Bangladesh.`
      : "Browse all approved ANAN products from sellers across Bangladesh, with cash on delivery.";
  const canonical = page > 1 ? `/products?category=${encodeURIComponent(category)}&page=${page}` : category ? `/products?category=${encodeURIComponent(category)}` : "/products";
  return {
    title,
    description,
    alternates: { canonical },
    robots: q || hasPrivateFilters ? { index: false, follow: true } : undefined,
    openGraph: { title, description, url: canonical },
  };
}

async function getCategories(): Promise<CatalogCategory[]> {
  return getCategoryTree();
}

async function getCategoryFilters(categoryId?: string): Promise<FilterAttribute[]> {
  if (!categoryId) return [];
  try {
    const response = await serverFetch(`${apiUrl}/catalog/category-attributes?categoryId=${encodeURIComponent(categoryId)}`, { cache: "no-store" });
    if (!response.ok) return [];
    const attributes = (await response.json()) as FilterAttribute[];
    return attributes.filter((attribute) => attribute.type === "DROPDOWN" && attribute.options.length);
  } catch {
    return [];
  }
}

async function getCreatorPicks(): Promise<CreatorPick[]> {
  try {
    const response = await serverFetch(`${apiUrl}/social/shop/highlights?limit=6`, { cache: "no-store" });
    if (!response.ok) return [];
    const data = (await response.json()) as CreatorFeed;
    return (data.items ?? []).filter((post) => post.products?.length);
  } catch {
    return [];
  }
}

async function getCatalog(query: URLSearchParams) {
  try {
    const response = await serverFetch(`${apiUrl}/catalog/products?${query.toString()}`, { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as CatalogResponse;
  } catch {
    return null;
  }
}

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const q = first(params.q)?.trim() ?? "";
  const category = first(params.category) ?? "";
  const sort = sorts.some((option) => option.value === first(params.sort)) ? first(params.sort)! : "newest";
  const min = first(params.min) ?? "";
  const max = first(params.max) ?? "";
  const inStock = first(params.stock) === "true";
  const onSale = first(params.sale) === "true";
  const preorderOnly = first(params.preorder) === "true";
  const brand = first(params.brand)?.trim() ?? "";
  const ratingParam = Number.parseInt(first(params.rating) ?? "", 10);
  const sellerRating = [1, 2, 3, 4, 5].includes(ratingParam) ? String(ratingParam) : "";
  const page = Math.max(1, Number.parseInt(first(params.page) ?? "1", 10) || 1);
  // The cursor names the last product of the previous page, so a product added
  // or removed between two requests cannot repeat or skip a card (KI-062).
  const cursor = first(params.cursor) ?? "";

  const categories = await getCategories();
  const activeCategory = categories.find((item) => item.slug === category);
  const filters = await getCategoryFilters(activeCategory?.id);
  const selectedFilters = filters
    .map((attribute) => ({
      id: attribute.id,
      value: first(params[`attr_${attribute.id}`]) ?? "",
    }))
    .filter((entry) => entry.value);

  const query = new URLSearchParams({ page: String(page), limit: "24", sort });
  if (cursor) query.set("cursor", cursor);
  if (q) query.set("search", q);
  if (category) query.set("category", category);
  const minPaisa = min ? takaToPaisa(min) : null;
  const maxPaisa = max ? takaToPaisa(max) : null;
  if (minPaisa !== null) query.set("minPrice", String(minPaisa));
  if (maxPaisa !== null) query.set("maxPrice", String(maxPaisa));
  if (inStock) query.set("inStock", "true");
  if (onSale) query.set("onSale", "true");
  if (preorderOnly) query.set("availability", "preorder");
  if (brand) query.set("brand", brand);
  if (sellerRating) query.set("sellerRating", sellerRating);
  if (selectedFilters.length) {
    query.set("attrs", JSON.stringify(Object.fromEntries(selectedFilters.map((entry) => [entry.id, [entry.value]]))));
  }

  const [data, creatorPicks] = await Promise.all([
    getCatalog(query),
    page === 1 && !q && !category ? getCreatorPicks() : Promise.resolve([]),
  ]);
  const resultCount = data?.pagination.total ?? 0;
  const totalPages = data?.pagination.totalPages ?? 1;

  const hrefFor = (overrides: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const current: Record<string, string | undefined> = {
      q,
      category: category || undefined,
      sort: sort === "newest" ? undefined : sort,
      min: min || undefined,
      max: max || undefined,
      stock: inStock ? "true" : undefined,
      sale: onSale ? "true" : undefined,
      preorder: preorderOnly ? "true" : undefined,
      brand: brand || undefined,
      rating: sellerRating || undefined,
      page: page > 1 ? String(page) : undefined,
      // A cursor belongs to one page step only, so it is passed explicitly by
      // the Next link and never carried into a filter change.
      ...Object.fromEntries(selectedFilters.map((entry) => [`attr_${entry.id}`, entry.value])),
    };
    for (const [key, value] of Object.entries({ ...current, ...overrides })) {
      if (value) next.set(key, value);
    }
    const queryString = next.toString();
    return queryString ? `/products?${queryString}` : "/products";
  };

  const hasFilters = Boolean(q || category || min || max || inStock || onSale || preorderOnly || brand || sellerRating || selectedFilters.length);
  const summaryTitle = q ? `Results for “${q}”` : activeCategory ? activeCategory.nameEn : preorderOnly ? "Open pre-orders" : onSale ? "Deals and markdowns" : brand ? brand : "All products";

  return (
    <main className="min-h-screen bg-white pb-16 lg:pb-0">
      <SiteHeader />

      <section className="border-b border-[#EAEAEC]">
        <div className="container-shell py-4 sm:py-5">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[11px] text-[#5F636E]">
            <Link href="/" className="hover:text-[#C21847]">Home</Link>
            <span aria-hidden>/</span>
            <Link href="/categories" className="hover:text-[#C21847]">Categories</Link>
            <span aria-hidden>/</span>
            <span className="text-[#282C3F]">{activeCategory ? activeCategory.nameEn : "All products"}</span>
          </nav>
          <div className="mt-2 flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div>
              <h1 className="text-[20px] font-bold text-[#282C3F] sm:text-[24px]">{summaryTitle}</h1>
              <p className="mt-0.5 text-[12px] text-[#535766]">
                {data
                  ? `${resultCount} approved ${resultCount === 1 ? "product" : "products"} from verified sellers`
                  : "Discover products from approved sellers across Bangladesh"}
                {activeCategory && activeCategory.level > 1 ? ` · includes subcategories` : ""}
              </p>
            </div>
            <SearchBox initialQuery={q} category={category} />
          </div>

          {categories.length ? (
            <div className="soft-scrollbar -mx-3 mt-1.5 flex gap-1.5 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
              {categories.filter((item) => item.parentId === null).map((item) => (
                <Link
                  key={item.id}
                  href={hrefFor({ category: item.slug, page: undefined })}
                  aria-current={category === item.slug ? "true" : undefined}
                  className={`inline-flex shrink-0 whitespace-nowrap rounded-[4px] border px-2.5 py-1.5 text-[11px] font-semibold leading-4 transition ${
                    category === item.slug
                      ? "border-[#FF3F6C] bg-[#FFF0F4] text-[#C21847]"
                      : "border-[#EAEAEC] text-[#535766] hover:border-[#D4D5D9] hover:text-[#282C3F]"
                  }`}
                >
                  {item.nameEn}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {creatorPicks.length ? (
        <section className="container-shell pt-5">
          <div className="rounded-[4px] border border-[#EAEAEC] p-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#C21847]">Creator commerce</p>
                <h2 className="mt-0.5 text-[14px] font-bold text-[#282C3F]">Discover products through creators</h2>
                <p className="mt-0.5 text-[11.5px] leading-5 text-[#5F636E]">Real creator posts connected to approved ANAN products. Organic recommendations, not paid placements.</p>
              </div>
              <Link href="/social" className="text-[11px] font-bold uppercase tracking-[.06em] text-[#C21847] hover:underline">Open Social Studio →</Link>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {creatorPicks.slice(0, 6).map((post) => (
                <article key={post.id} className="overflow-hidden rounded-[4px] border border-[#EAEAEC]">
                  <div className="aspect-[4/3] bg-[#F5F5F6]">
                    {post.mediaType === "IMAGE" ? (
                      <img src={post.mediaUrl} alt={post.caption || "Creator product discovery"} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <video src={post.mediaUrl} controls playsInline preload="metadata" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="p-3">
                    <Link href={`/social/creators/${encodeURIComponent(post.creator.handle)}`} className="text-[11.5px] font-bold text-[#C21847]">
                      {post.creator.displayName} · @{post.creator.handle}
                    </Link>
                    {post.caption ? <p className="mt-1 line-clamp-2 text-[11.5px] leading-5 text-[#535766]">{post.caption}</p> : null}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {post.products.slice(0, 3).map(({ product }) => (
                        <Link key={product.id} href={`/products/${product.slug}`} className="rounded-[4px] bg-[#FFF0F4] px-2 py-1 text-[10px] font-bold text-[#C21847]">
                          Shop: {product.nameEn}
                        </Link>
                      ))}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="container-shell py-5">
        <div className="grid gap-5 lg:grid-cols-[250px_minmax(0,1fr)] lg:gap-7">
          <aside className="hidden lg:block">
            <div className="sticky top-[150px]">
              <div className="flex items-center justify-between border-b border-[#EAEAEC] pb-2.5">
                <h2 className="text-[13px] font-bold uppercase tracking-[.06em] text-[#282C3F]">Filters</h2>
                {hasFilters ? (
                  <Link href="/products" className="text-[11px] font-bold uppercase tracking-[.04em] text-[#C21847] hover:underline">
                    Clear all
                  </Link>
                ) : null}
              </div>

              <form action="/products">
                {q ? <input type="hidden" name="q" value={q} /> : null}
                <fieldset className="border-b border-[#EAEAEC] py-3">
                  <legend className="text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">Categories</legend>
                  <CategoryCascade categories={categories} value={category} idPrefix="sidebar" />
                </fieldset>

                {filters.map((attribute) => (
                  <fieldset key={attribute.id} className="border-b border-[#EAEAEC] py-3">
                    <legend className="text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">{attribute.labelEn}</legend>
                    <select
                      name={`attr_${attribute.id}`}
                      defaultValue={selectedFilters.find((entry) => entry.id === attribute.id)?.value ?? ""}
                      className="mt-2 h-9 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-2 text-[12px] text-[#282C3F] outline-none focus:border-[#FF3F6C]"
                    >
                      <option value="">Any {attribute.labelEn.toLowerCase()}</option>
                      {attribute.options.map((option) => (
                        <option key={option.id} value={option.value}>{option.labelEn}</option>
                      ))}
                    </select>
                  </fieldset>
                ))}

                <fieldset className="border-b border-[#EAEAEC] py-3">
                  <legend className="text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">Price (৳)</legend>
                  <div className="mt-2 flex items-center gap-2">
                    <label className="flex-1">
                      <span className="sr-only">Minimum price</span>
                      <input name="min" defaultValue={min} inputMode="numeric" placeholder="Min" className="h-9 w-full rounded-[4px] border border-[#D4D5D9] px-2 text-[12px] text-[#282C3F] outline-none focus:border-[#FF3F6C]" />
                    </label>
                    <span className="text-[#5F636E]" aria-hidden>–</span>
                    <label className="flex-1">
                      <span className="sr-only">Maximum price</span>
                      <input name="max" defaultValue={max} inputMode="numeric" placeholder="Max" className="h-9 w-full rounded-[4px] border border-[#D4D5D9] px-2 text-[12px] text-[#282C3F] outline-none focus:border-[#FF3F6C]" />
                    </label>
                  </div>
                </fieldset>

                <fieldset className="border-b border-[#EAEAEC] py-3">
                  <legend className="text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">Availability</legend>
                  <div className="mt-2 space-y-2">
                    <label className="flex items-center gap-2 text-[12px] text-[#535766]">
                      <input type="checkbox" name="stock" value="true" defaultChecked={inStock} className="h-4 w-4 accent-[#FF3F6C]" /> In stock only
                    </label>
                    <label className="flex items-center gap-2 text-[12px] text-[#535766]">
                      <input type="checkbox" name="preorder" value="true" defaultChecked={preorderOnly} className="h-4 w-4 accent-[#FF3F6C]" /> Pre-order only
                    </label>
                    <label className="flex items-center gap-2 text-[12px] text-[#535766]">
                      <input type="checkbox" name="sale" value="true" defaultChecked={onSale} className="h-4 w-4 accent-[#FF3F6C]" /> On sale
                    </label>
                  </div>
                </fieldset>

                <fieldset className="border-b border-[#EAEAEC] py-3">
                  <legend className="text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">Seller rating</legend>
                  <select name="rating" aria-label="Seller rating" defaultValue={sellerRating} className="mt-2 h-9 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-2 text-[12px] text-[#282C3F] outline-none focus:border-[#FF3F6C]">
                    <option value="">Any rating</option>
                    <option value="4">4 stars and above</option>
                    <option value="3">3 stars and above</option>
                    <option value="2">2 stars and above</option>
                  </select>
                </fieldset>

                {brand ? (
                  <input type="hidden" name="brand" value={brand} />
                ) : null}

                <div className="border-b border-[#EAEAEC] py-3">
                  <label className="block text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">
                    Sort by
                    <select name="sort" defaultValue={sort} className="mt-2 h-9 w-full rounded-[4px] border border-[#D4D5D9] px-2 text-[12px] font-normal text-[#282C3F]">
                      {sorts.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <button type="submit" className="cta-primary mt-3 w-full">Apply filters</button>
              </form>
            </div>
          </aside>

          <div className="min-w-0">
            {!data ? (
              <div className="rounded-[4px] border border-dashed border-[#D4D5D9] px-6 py-14 text-center">
                <PackageSearch className="mx-auto text-[#BFC0C6]" size={30} aria-hidden />
                <h2 className="mt-3 text-[14px] font-bold text-[#282C3F]">The catalogue is getting ready</h2>
                <p className="mx-auto mt-1.5 max-w-sm text-[12px] leading-5 text-[#5F636E]">The product service is not reachable yet. Start PostgreSQL and the ANAN API, then refresh this page.</p>
              </div>
            ) : !data.items.length ? (
              <div className="rounded-[4px] border border-dashed border-[#D4D5D9] px-6 py-14 text-center">
                <PackageSearch className="mx-auto text-[#BFC0C6]" size={30} aria-hidden />
                <h2 className="mt-3 text-[14px] font-bold text-[#282C3F]">No products match these filters</h2>
                <p className="mx-auto mt-1.5 max-w-sm text-[12px] leading-5 text-[#5F636E]">Try a different keyword, widen the price range or clear a filter.</p>
                <Link href="/products" className="cta-outline mt-4">Clear filters</Link>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5 xl:grid-cols-4">
                  {data.items.map((product, index) => (
                    <CatalogProductCard key={product.id} product={product} priority={index < 4} />
                  ))}
                </div>
                {totalPages > 1 && (
                  <nav aria-label="Product pages" className="mt-7 flex flex-wrap items-center justify-center gap-2">
                    {page > 1 ? (
                      <Link href={hrefFor({ page: String(page - 1) })} rel="prev" className="inline-flex h-9 items-center gap-1 rounded-[4px] border border-[#D4D5D9] px-3 text-[11px] font-bold uppercase tracking-[.04em] text-[#282C3F] hover:border-[#282C3F]">
                        <ChevronLeft size={14} aria-hidden /> Previous
                      </Link>
                    ) : (
                      <span aria-hidden className="inline-flex h-9 items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-bold uppercase tracking-[.04em] text-[#5F636E]">
                        <ChevronLeft size={14} /> Previous
                      </span>
                    )}
                    <span className="px-2 text-[11px] text-[#535766]">Page {page} of {totalPages}</span>
                    {page < totalPages ? (
                      <Link href={hrefFor({ page: String(page + 1), cursor: data?.pagination.nextCursor ?? undefined })} rel="next" className="inline-flex h-9 items-center gap-1 rounded-[4px] border border-[#D4D5D9] px-3 text-[11px] font-bold uppercase tracking-[.04em] text-[#282C3F] hover:border-[#282C3F]">
                        Next <ChevronRight size={14} aria-hidden />
                      </Link>
                    ) : (
                      <span aria-hidden className="inline-flex h-9 items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-bold uppercase tracking-[.04em] text-[#5F636E]">
                        Next <ChevronRight size={14} />
                      </span>
                    )}
                  </nav>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      <ProductFilterBar
        categories={categories}
        current={{ q, category, sort, min, max, inStock, onSale, preorder: preorderOnly, rating: sellerRating, brand, attributes: Object.fromEntries(selectedFilters.map((entry) => [entry.id, entry.value])) }}
        attributes={filters}
        resultCount={resultCount}
      />

      <SiteFooter />
    </main>
  );
}
