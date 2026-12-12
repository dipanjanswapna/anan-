import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Headphones,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { HeroCarousel, type HeroSlide } from "@/components/hero-carousel";
import { CatalogProductCard, type CatalogProduct } from "@/components/catalog-product-card";
import { CategoryShowcase } from "@/components/category-showcase";
import { getCmsHome, trackLink } from "@/lib/cms";
import { deliverySummary, getCommercePolicy, paymentSummary } from "@/lib/commerce-policy";
import { CmsHomeSectionsBlock } from "@/components/cms/cms-home-sections-block";
import { ProductRail } from "@/components/product-rail";
import type { CatalogCategory } from "@/lib/category-tree";

type Category = CatalogCategory;
type Store = { storeName: string; storeSlug: string; joinedAt: string; productCount: number };
type CatalogPage = { items: CatalogProduct[]; pagination: { total: number } };

// Catalogue prices, stock and store data must be live on every request; a
// prerendered page would show numbers that are already out of date.
export const dynamic = "force-dynamic";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

// Banner art carries its own copy, so each slide is only a link plus a 16:5 image.
const heroSlides: HeroSlide[] = [
  {
    id: "edit",
    href: "/products",
    label: "The ANAN edit — shop the collection",
    image: "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1920&h=600&q=80",
    imageAlt: "Curated clothing in soft natural light",
  },
  {
    id: "deals",
    href: "/deals",
    label: "Deals worth catching — shop today’s deals",
    image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1920&h=600&q=80",
    imageAlt: "Wireless headphones on a warm background",
  },
  {
    id: "sellers",
    href: "/sell",
    label: "Sell on ANAN — open your storefront",
    image: "https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=1920&h=600&q=80",
    imageAlt: "Warm, thoughtfully styled home interior",
  },
];

const trust: { icon: LucideIcon; title: string; detail: string }[] = [
  { icon: Truck, title: "Nationwide delivery", detail: "Delivery confirmed at checkout" },
  { icon: ShieldCheck, title: "Reviewed sellers", detail: "Every store approved by ANAN" },
  { icon: RotateCcw, title: "Fair returns", detail: "Request within the return window" },
  { icon: Headphones, title: "Real support", detail: "Clear answers in the help centre" },
];

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${apiUrl}${path}`, { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function SectionHeading({
  eyebrow,
  title,
  detail,
  href,
  linkLabel = "View all",
}: {
  eyebrow: string;
  title: string;
  detail: string;
  href: string;
  linkLabel?: string;
}) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4 sm:mb-7">
      <div className="min-w-0">
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[.18em] text-[#FF3F6C]">{eyebrow}</p>
        <h2 className="text-[20px] font-bold tracking-[.01em] text-[#282C3F] sm:text-[24px]">{title}</h2>
        <p className="mt-1 text-[12px] text-[#535766] sm:text-[13px]">{detail}</p>
      </div>
      <Link
        href={href}
        className="flex shrink-0 items-center gap-1 pb-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] transition hover:gap-2"
      >
        {linkLabel} <ArrowRight size={15} aria-hidden />
      </Link>
    </div>
  );
}

export default async function HomePage() {
  const [categories, newest, deals, stores, cmsHome, commerce] = await Promise.all([
    getJson<Category[]>("/catalog/categories"),
    getJson<CatalogPage>("/catalog/products?limit=16&sort=newest"),
    getJson<CatalogPage>("/catalog/products?limit=10&onSale=true"),
    getJson<{ stores: Store[] }>("/catalog/stores"),
    getCmsHome("en"),
    getCommercePolicy(),
  ]);
  const trustItems = trust.map((item) =>
    item.title === "Nationwide delivery"
      ? { ...item, detail: deliverySummary(commerce) }
      : item,
  );

  // Only mother categories are rendered as tiles; their children power the mega
  // menu, the tile subtitles, category pages and filters.
  const activeCategories = categories ?? [];
  const newestItems = newest?.items ?? [];
  const featured = newestItems.slice(0, 4);
  const moreToExplore = newestItems.slice(4, 14);
  const dealItems = deals?.items ?? [];
  const storeItems = (stores?.stores ?? []).slice(0, 4);
  const catalogueReady = newestItems.length > 0;
  const cmsSlides = (cmsHome?.heroSlides ?? [])
    .filter((slide) => slide.desktopImageUrl)
    .map((slide) => ({
      id: slide.id,
      href: trackLink("hero", slide.id, slide.ctaUrl ?? "/"),
      image: slide.desktopImageUrl,
      imageAlt: slide.title || "Promotion",
      label: slide.ctaText ?? slide.title ?? "View offer",
    }));
  const displaySlides = cmsSlides.length ? cmsSlides : heroSlides;

  return (
    <main className="min-h-screen overflow-x-clip bg-white">
      <SiteHeader />

      <section className="mx-auto w-full max-w-[1440px] px-3 pt-3 sm:px-0 sm:pt-0">
        <HeroCarousel slides={displaySlides} />
      </section>

      <section className="container-shell pt-6 sm:pt-8">
        <div className="grid grid-cols-2 gap-x-4 gap-y-4 border-y border-[#EAEAEC] py-4 sm:grid-cols-4 sm:gap-3">
          {trust.map((item) => (
            <div key={item.title} className="flex items-start gap-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[4px] bg-[#FFF0F4] text-[#FF3F6C]">
                <item.icon size={17} aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[.03em] leading-tight text-[#282C3F] sm:text-xs">{item.title}</p>
                <p className="mt-1 text-[10.5px] leading-4 text-[#94969F]">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {(cmsHome?.banners ?? []).filter((banner) => banner.imageUrl).slice(0, 2).map((banner) => (
        <section key={banner.id} className="container-shell pt-6">
          <a href={trackLink("banner", banner.id, banner.ctaUrl ?? "/")} aria-label={banner.title ?? banner.name} className="block overflow-hidden rounded-[4px] border border-[#EAEAEC]">
            
            <img src={banner.mobileImageUrl || banner.imageUrl} alt={banner.title ?? banner.name} className="h-36 w-full object-cover sm:h-52" />
            {banner.title ? <span className="sr-only">{banner.title}</span> : null}
          </a>
        </section>
      ))}

      <section className="container-shell py-10 sm:py-14">
        <SectionHeading
          eyebrow="Shop by category"
          title="Find your something"
          detail="A little inspiration for every part of your day."
          href="/categories"
          linkLabel="All categories"
        />
        <CategoryShowcase
          categories={activeCategories}
          fallback={
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { name: "Electronics", slug: "electronics" },
                { name: "Fashion", slug: "fashion" },
                { name: "Beauty", slug: "beauty" },
                { name: "Home & Kitchen", slug: "home-kitchen" },
              ].map((category) => (
                <Link
                  key={category.slug}
                  href={`/categories/${category.slug}`}
                  className="rounded-[4px] border border-[#EAEAEC] bg-[#FAFBFC] p-4 text-sm font-bold text-[#282C3F] hover:border-[#FF3F6C]"
                >
                  {category.name}
                </Link>
              ))}
            </div>
          }
        />
      </section>

      {catalogueReady ? (
        <>
          <section className="border-y border-[#EAEAEC] bg-[#F5F5F6] py-10 sm:py-12">
            <div className="container-shell">
              <SectionHeading
                eyebrow="Handpicked for you"
                title="The good stuff"
                detail="Fresh arrivals from approved ANAN sellers."
                href="/products?sort=newest"
              />
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                {featured.map((product, index) => (
                  <CatalogProductCard key={product.id} product={product} priority={index < 2} />
                ))}
              </div>
            </div>
          </section>

          {dealItems.length ? (
            <section className="container-shell py-10 sm:py-14">
              <ProductRail
                eyebrow="Deals of the week"
                title="Marked down, not marked up"
                detail="Real price drops from sellers — no invented urgency."
                href="/deals"
                linkLabel="All deals"
              >
                {dealItems.map((product) => (
                  <CatalogProductCard key={product.id} product={product} />
                ))}
              </ProductRail>
            </section>
          ) : null}

          <section className="container-shell pb-2">
            <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
              <div className="relative isolate overflow-hidden rounded-[4px] bg-[#282C3F] px-6 py-7 text-white sm:px-8 sm:py-9">
                <div className="absolute -right-10 -top-16 h-52 w-52 rounded-full border border-white/10" aria-hidden />
                <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#FF905A]">Grow with ANAN</p>
                <h2 className="mt-2 max-w-[280px] text-[20px] font-bold leading-tight sm:text-[22px]">
                  Turn your products into a nationwide shop.
                </h2>
                <Link
                  href="/sell"
                  className="mt-5 inline-flex h-10 items-center gap-2 rounded-[4px] bg-[#FF3F6C] px-5 text-[11px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[#E6325C]"
                >
                  Apply to sell <ArrowRight size={14} aria-hidden />
                </Link>
              </div>
              <div className="relative isolate overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-[#FFF0F4] px-6 py-7 sm:px-8 sm:py-9">
                <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#FF3F6C]">Need a hand?</p>
                <h2 className="mt-2 max-w-[300px] text-[20px] font-bold leading-tight text-[#282C3F] sm:text-[22px]">
                  Delivery, payments and returns — answered plainly.
                </h2>
                <Link
                  href="/help"
                  className="mt-5 inline-flex h-10 items-center gap-2 rounded-[4px] border border-[#D4D5D9] bg-white px-5 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:border-[#282C3F]"
                >
                  Open help centre <ArrowRight size={14} aria-hidden />
                </Link>
              </div>
            </div>
          </section>

          {moreToExplore.length ? (
            <section className="container-shell py-10 sm:py-14">
              <ProductRail
                eyebrow="Keep exploring"
                title="More to discover"
                detail="More approved products from the ANAN catalogue."
                href="/products"
              >
                {moreToExplore.map((product) => (
                  <CatalogProductCard key={product.id} product={product} />
                ))}
              </ProductRail>
            </section>
          ) : null}
        </>
      ) : (
        <section className="container-shell py-10 sm:py-14">
          <div className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-[#FAFBFC] px-6 py-12 text-center sm:py-16">
            <Sparkles className="mx-auto text-[#FF3F6C]" size={30} aria-hidden />
            <h2 className="mt-4 text-xl font-extrabold text-[#282C3F] sm:text-2xl">The catalogue is being prepared</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#535766]">
              Products appear here as soon as approved sellers publish them. Browse categories or apply to become one of
              our first stores.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                href="/products"
                className="inline-flex h-11 items-center gap-2 rounded-[4px] bg-[#FF3F6C] px-5 text-xs font-extrabold uppercase tracking-[.06em] text-white hover:bg-[#E6325C]"
              >
                Browse products <ArrowRight size={15} aria-hidden />
              </Link>
              <Link
                href="/sell"
                className="inline-flex h-11 items-center rounded-[4px] border border-[#D4D5D9] bg-white px-5 text-xs font-bold uppercase tracking-[.06em] text-[#282C3F] hover:border-[#282C3F]"
              >
                Sell on ANAN
              </Link>
            </div>
          </div>
        </section>
      )}

      {storeItems.length ? (
        <section className="border-t border-[#EAEAEC] bg-[#FAFBFC] py-10 sm:py-14">
          <div className="container-shell">
            <SectionHeading
              eyebrow="Stores to explore"
              title="Meet the sellers"
              detail="Independent Bangladeshi businesses, approved by ANAN."
              href="/stores"
              linkLabel="All stores"
            />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {storeItems.map((store) => (
                <Link
                  key={store.storeSlug}
                  href={`/stores/${encodeURIComponent(store.storeSlug)}`}
                  className="group flex flex-col items-start gap-2.5 rounded-[4px] border border-[#EAEAEC] bg-white p-3.5 transition hover:-translate-y-0.5 hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:flex-row sm:items-center sm:gap-3 sm:p-4"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[4px] bg-[#FFF0F4] text-base font-black text-[#E6325C] sm:h-11 sm:w-11">
                    {store.storeName.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-bold leading-4 text-[#282C3F] group-hover:text-[#E6325C] sm:text-[12.5px] sm:leading-5">
                      {store.storeName}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-[#94969F] sm:text-[10.5px]">
                      {store.productCount} {store.productCount === 1 ? "product" : "products"}
                    </span>
                  </span>
                  <Store size={15} className="ml-auto hidden shrink-0 text-[#BFC0C6] sm:block" aria-hidden />
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="container-shell py-10 sm:py-14">
        <div className="flex flex-col items-start justify-between gap-4 rounded-[4px] border border-[#EAEAEC] bg-[#FAFBFC] px-5 py-6 sm:flex-row sm:items-center sm:px-8">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[4px] bg-white text-[#FF3F6C] shadow-sm">
              <BookOpen size={18} aria-hidden />
            </span>
            <div>
              <p className="text-sm font-extrabold text-[#282C3F]">Shopping with confidence</p>
              <p className="mt-1 max-w-lg text-[11.5px] leading-5 text-[#535766]">
                ANAN reviews every seller application and product listing. {paymentSummary(commerce)} Returns are handled
                directly with the seller.
              </p>
            </div>
          </div>
          <Link href="/help" className="shrink-0 text-xs font-bold text-[#E6325C] hover:underline">
            Read the buyer guide →
          </Link>
        </div>
      </section>

      <CmsHomeSectionsBlock sections={cmsHome?.sections ?? []} />

      <SiteFooter />
    </main>
  );
}
