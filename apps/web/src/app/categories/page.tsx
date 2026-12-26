import { serverFetch } from "@/lib/server-fetch";
import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { CategoryShowcase } from "@/components/category-showcase";
import type { CatalogCategory } from "@/lib/category-tree";

type Category = CatalogCategory;

// Catalogue prices, stock and store data must be live on every request; a
// prerendered page would show numbers that are already out of date.
export const dynamic = "force-dynamic";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getCategories(): Promise<Category[] | null> {
  try {
    const response = await serverFetch(`${apiUrl}/catalog/categories`, { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as Category[];
  } catch {
    return null;
  }
}

export const metadata = {
  title: "Shop by category",
  description: "Browse every ANAN category — electronics, fashion, beauty, home, grocery and books — from approved sellers across Bangladesh.",
  alternates: { canonical: "/categories" },
};

export default async function CategoriesPage() {
  const loaded = await getCategories();
  const tree = loaded ?? [];
  const unreachable = loaded === null;

  return (
    <main className="min-h-screen bg-white">
      <SiteHeader />
      <section className="border-b border-[#EAEAEC]">
        <div className="container-shell py-5 sm:py-6">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[11px] text-[#5F636E]">
            <Link href="/" className="hover:text-[#C21847]">Home</Link>
            <span aria-hidden>/</span>
            <span className="text-[#282C3F]">Categories</span>
          </nav>
          <h1 className="mt-2 text-[20px] font-bold text-[#282C3F] sm:text-[24px]">Shop by category</h1>
          <p className="mt-1 text-[13px] font-bold text-[#535766]">Find your something</p>
          <p className="mt-0.5 max-w-xl text-[12px] leading-5 text-[#5F636E]">
            A little inspiration for every part of your day.
          </p>
        </div>
      </section>

      <section className="container-shell py-7 sm:py-9">
        {unreachable && !tree.length ? (
          <div className="rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-16 text-center">
            <LayoutGrid className="mx-auto text-[#BFC0C6]" size={32} aria-hidden />
            <h2 className="mt-3 text-[14px] font-bold text-[#282C3F]">Categories are loading soon</h2>
            <p className="mx-auto mt-1.5 max-w-sm text-[12px] leading-5 text-[#5F636E]">
              The catalogue service is not reachable. Start the ANAN API and refresh.
            </p>
            <Link href="/products" className="mt-4 inline-flex rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-4 py-2.5 text-[12px] font-bold uppercase tracking-[.06em] text-white">
              Browse all products
            </Link>
          </div>
        ) : (
          <CategoryShowcase categories={tree} title="Find your something" detail="A little inspiration for every part of your day." grid />
        )}
      </section>
      <SiteFooter />
    </main>
  );
}
