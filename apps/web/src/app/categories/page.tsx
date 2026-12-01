import Link from "next/link";
import { ArrowRight, LayoutGrid } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

type Category = {
  id: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  parentId: string | null;
  level: number;
  productCount: number;
};

/** Direct children of a mother category, used as the card's category preview. */
function childNames(categories: Category[], parentId: string) {
  return categories
    .filter((category) => category.parentId === parentId)
    .slice(0, 3)
    .map((category) => category.nameEn);
}
const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

const art: Record<string, { tone: string; ink: string; glyph: string; blurb: string }> = {
  electronics: { tone: "bg-[#FFF0F4]", ink: "text-[#FF3F6C]", glyph: "⌁", blurb: "Phones, audio, accessories and everyday tech." },
  fashion: { tone: "bg-[#FFF1EC]", ink: "text-[#E2643F]", glyph: "✳", blurb: "Wardrobe staples and pieces that feel like you." },
  beauty: { tone: "bg-[#FFF0F7]", ink: "text-[#C2387A]", glyph: "✿", blurb: "Skincare, makeup and small daily rituals." },
  "home-kitchen": { tone: "bg-[#EDF7F2]", ink: "text-[#03A685]", glyph: "⌂", blurb: "Make your space warmer, calmer and more useful." },
  grocery: { tone: "bg-[#FFF6E8]", ink: "text-[#B3761C]", glyph: "◉", blurb: "Pantry basics and daily essentials." },
  books: { tone: "bg-[#EEF3FF]", ink: "text-[#3D64B0]", glyph: "▤", blurb: "Stories, ideas and stationery for slower days." },
  "ai-software": { tone: "bg-[#EEF0FF]", ink: "text-[#5B4BC4]", glyph: "✧", blurb: "Subscriptions, creative tools and software licences." },
  gaming: { tone: "bg-[#F1EDFF]", ink: "text-[#7A3BB5]", glyph: "◈", blurb: "Top-ups, credits and gear for every kind of player." },
  "gift-cards-vouchers": { tone: "bg-[#FFF4E6]", ink: "text-[#B3761C]", glyph: "▣", blurb: "Digital gifts, vouchers and credit for someone special." },
};
const fallback = { tone: "bg-[#F5F5F6]", ink: "text-[#535766]", glyph: "✦", blurb: "A little something for every part of your day." };

async function getCategories(): Promise<Category[] | null> {
  try {
    const response = await fetch(`${apiUrl}/catalog/categories`, { next: { revalidate: 300 } });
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
  const categories = tree.filter((category) => category.parentId === null);
  const unreachable = loaded === null;

  return (
    <main className="min-h-screen bg-white">
      <SiteHeader />
      <section className="border-b border-[#EAEAEC]">
        <div className="container-shell py-5 sm:py-6">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[11px] text-[#94969F]">
            <Link href="/" className="hover:text-[#FF3F6C]">Home</Link>
            <span aria-hidden>/</span>
            <span className="text-[#282C3F]">Categories</span>
          </nav>
          <h1 className="mt-2 text-[20px] font-bold text-[#282C3F] sm:text-[24px]">Shop by category</h1>
          <p className="mt-1 text-[13px] font-bold text-[#535766]">Find your something</p>
          <p className="mt-0.5 max-w-xl text-[12px] leading-5 text-[#94969F]">
            A little inspiration for every part of your day.
          </p>
        </div>
      </section>

      <section className="container-shell py-7 sm:py-9">
        {unreachable && !categories.length ? (
          <div className="rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-16 text-center">
            <LayoutGrid className="mx-auto text-[#BFC0C6]" size={32} aria-hidden />
            <h2 className="mt-3 text-[14px] font-bold text-[#282C3F]">Categories are loading soon</h2>
            <p className="mx-auto mt-1.5 max-w-sm text-[12px] leading-5 text-[#94969F]">
              The catalogue service is not reachable. Start the ANAN API and refresh.
            </p>
            <Link href="/products" className="mt-4 inline-flex rounded-[4px] bg-[#FF3F6C] px-4 py-2.5 text-[12px] font-bold uppercase tracking-[.06em] text-white">
              Browse all products
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {categories.map((category) => {
              const style = art[category.slug] ?? fallback;
              const children = childNames(tree, category.id);
              return (
                <Link
                  key={category.id}
                  href={`/categories/${category.slug}`}
                  className="group flex flex-col justify-between rounded-[4px] border border-[#EAEAEC] bg-white p-3.5 transition hover:border-[#D4D5D9] hover:shadow-[0_2px_12px_rgba(0,0,0,0.06)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className={`grid h-10 w-10 place-items-center rounded-[4px] text-xl ${style.tone} ${style.ink}`} aria-hidden>{style.glyph}</div>
                    <span className="rounded-[4px] bg-[#F5F5F6] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[.04em] text-[#535766]">
                      {category.productCount} {category.productCount === 1 ? "item" : "items"}
                    </span>
                  </div>
                  <div className="mt-3">
                    <h2 className="text-[13px] font-bold leading-5 text-[#282C3F] group-hover:text-[#FF3F6C]">{category.nameEn}</h2>
                    {category.nameBn ? <p className="mt-0.5 text-[11px] text-[#94969F]">{category.nameBn}</p> : null}
                    {children.length ? (
                      <p className="mt-1 text-[10.5px] leading-4 text-[#535766]">{children.join(" · ")}</p>
                    ) : (
                      <p className="mt-1 text-[10.5px] leading-4 text-[#94969F]">{style.blurb}</p>
                    )}
                  </div>
                  <span className="mt-3 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] transition group-hover:gap-1.5">
                    Browse <ArrowRight size={12} aria-hidden />
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>
      <SiteFooter />
    </main>
  );
}
