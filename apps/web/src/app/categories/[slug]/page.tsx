import { serverFetch } from "@/lib/server-fetch";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronRight, PackageSearch } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { CatalogProductCard, type CatalogProduct } from "@/components/catalog-product-card";
import { categoryBreadcrumb, childCategories, getCategoryTree } from "@/lib/category-tree";
import { breadcrumbJsonLd, cleanDescription, cleanTitle, jsonLdString } from "@/lib/seo";

type CatalogResponse = { items: CatalogProduct[]; pagination: { page: number; limit: number; total: number; totalPages: number } };
type Context = { params: Promise<{ slug: string }> };
// Catalogue prices, stock and store data must be live on every request; a
// prerendered page would show numbers that are already out of date.
export const dynamic = "force-dynamic";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getCategoryPage(slug: string) {
  try {
    const [categories, productsResponse] = await Promise.all([
      getCategoryTree(),
      serverFetch(`${apiUrl}/catalog/products?category=${encodeURIComponent(slug)}&limit=48&sort=newest`, { cache: "no-store" }),
    ]);
    const category = categories.find((item) => item.slug === slug) ?? null;
    const products = productsResponse.ok ? ((await productsResponse.json()) as CatalogResponse) : null;
    return { categories, category, products };
  } catch {
    return { categories: [], category: null, products: null };
  }
}

export async function generateMetadata({ params }: Context): Promise<Metadata> {
  const { slug } = await params;
  const { category } = await getCategoryPage(slug);
  if (!category) return { title: "Category not found", robots: { index: false, follow: false } };
  const fallback = `Shop ${category.nameEn} from approved ANAN sellers. ${category.productCount} products with cash on delivery across Bangladesh.`;
  const description = cleanDescription(category.seoDescription ?? category.descriptionEn, fallback);
  const title = cleanTitle(category.seoTitle, category.nameEn);
  const image = category.imageUrl ?? undefined;
  return {
    title,
    description,
    alternates: { canonical: `/categories/${category.slug}` },
    openGraph: { title, description, url: `/categories/${category.slug}`, ...(image ? { images: [{ url: image, alt: category.nameEn }] } : {}) },
    twitter: { card: "summary_large_image", title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function CategoryPage({ params }: Context) {
  const { slug } = await params;
  const { categories, category, products } = await getCategoryPage(slug);

  if (!category) {
    if (categories.length === 0 && products === null) {
      return (
        <main className="min-h-screen bg-white">
          <SiteHeader />
          <section className="container-shell py-16">
            <div className="rounded-[4px] border border-dashed border-[#D4D5D9] px-6 py-14 text-center">
              <PackageSearch className="mx-auto text-[#BFC0C6]" size={30} aria-hidden />
              <h1 className="mt-3 text-[16px] font-bold text-[#282C3F]">Catalogue is getting ready</h1>
              <p className="mx-auto mt-1.5 max-w-sm text-[12px] text-[#5F636E]">The product service is not reachable yet.</p>
              <Link href="/categories" className="cta-primary mt-4">Back to categories</Link>
            </div>
          </section>
          <SiteFooter />
        </main>
      );
    }
    notFound();
  }

  const trail = categoryBreadcrumb(categories, category.slug);
  const children = childCategories(categories, category.slug);
  const crumbs = breadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Categories", path: "/categories" },
    ...trail.map((node) => ({ name: node.nameEn, path: `/categories/${node.slug}` })),
  ]);

  return (
    <main className="min-h-screen bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(crumbs) }} />
      <SiteHeader />

      <section className="border-b border-[#EAEAEC]">
        <div className="container-shell py-4 sm:py-5">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[11px] text-[#5F636E]">
            <Link href="/" className="hover:text-[#C21847]">Home</Link>
            <span aria-hidden>/</span>
            <Link href="/categories" className="hover:text-[#C21847]">Categories</Link>
            {trail.map((node) => (
              <span key={node.id} className="flex items-center gap-1">
                <span aria-hidden>/</span>
                {node.slug === category.slug ? (
                  <span className="text-[#282C3F]">{node.nameEn}</span>
                ) : (
                  <Link href={`/categories/${encodeURIComponent(node.slug)}`} className="hover:text-[#C21847]">
                    {node.nameEn}
                  </Link>
                )}
              </span>
            ))}
          </nav>

          <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-[20px] font-bold text-[#282C3F] sm:text-[24px]">{category.nameEn}</h1>
              {category.nameBn ? <p className="mt-0.5 text-[13px] text-[#5F636E]">{category.nameBn}</p> : null}
              <p className="mt-1 text-[12px] text-[#535766]">
                {category.productCount} approved {category.productCount === 1 ? "product" : "products"}
                {children.length ? " · includes subcategories" : ""}
              </p>
            </div>
            <Link
              href={`/products?category=${encodeURIComponent(category.slug)}`}
              className="cta-outline h-9"
            >
              Filter & sort
            </Link>
          </div>

          {children.length ? (
            <div className="soft-scrollbar mt-3 flex gap-1.5 overflow-x-auto">
              {children.map((child) => (
                <Link
                  key={child.id}
                  href={`/categories/${encodeURIComponent(child.slug)}`}
                  className="shrink-0 rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[11px] font-semibold text-[#535766] transition hover:border-[#FF3F6C] hover:text-[#C21847]"
                >
                  {child.nameEn}
                  <span className="ml-1 text-[10px] text-[#5F636E]">({child.productCount})</span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <section className="container-shell py-5">
        {!products ? (
          <div className="rounded-[4px] border border-dashed border-[#D4D5D9] px-6 py-14 text-center">
            <PackageSearch className="mx-auto text-[#BFC0C6]" size={30} aria-hidden />
            <h2 className="mt-3 text-[14px] font-bold text-[#282C3F]">This category is getting ready</h2>
            <p className="mx-auto mt-1.5 max-w-sm text-[12px] text-[#5F636E]">The catalogue service is not reachable right now.</p>
          </div>
        ) : products.items.length ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5 xl:grid-cols-4">
            {products.items.map((product, index) => (
              <CatalogProductCard key={product.id} product={product} priority={index < 4} />
            ))}
          </div>
        ) : (
          <div className="rounded-[4px] border border-dashed border-[#D4D5D9] px-6 py-14 text-center">
            <PackageSearch className="mx-auto text-[#BFC0C6]" size={30} aria-hidden />
            <h2 className="mt-3 text-[14px] font-bold text-[#282C3F]">Nothing here just yet</h2>
            <p className="mx-auto mt-1.5 max-w-sm text-[12px] leading-5 text-[#5F636E]">
              No approved products in this category. Explore the full marketplace in the meantime.
            </p>
            <Link href="/products" className="cta-primary mt-4">Browse all products</Link>
          </div>
        )}

        {children.length ? (
          <div className="mt-8 border-t border-[#EAEAEC] pt-5">
            <h2 className="text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F]">Shop {category.nameEn} by category</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {children.map((child) => (
                <Link
                  key={child.id}
                  href={`/categories/${encodeURIComponent(child.slug)}`}
                  className="inline-flex items-center gap-1 rounded-[4px] bg-[#F5F5F6] px-3 py-2 text-[12px] font-semibold text-[#282C3F] transition hover:bg-[#FFF0F4] hover:text-[#C21847]"
                >
                  {child.nameEn} <ChevronRight size={12} aria-hidden />
                </Link>
              ))}
            </div>
          </div>
        ) : null}
      </section>
      <SiteFooter />
    </main>
  );
}
