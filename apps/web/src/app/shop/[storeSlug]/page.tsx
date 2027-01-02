import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  BadgeCheck, CalendarDays, ChevronRight, CircleCheck, Globe2, Mail, MapPin, Package,
  Phone, ShieldCheck, Sparkles, Star, Store as StoreIcon,
} from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { CatalogProductCard, type CatalogProduct } from "@/components/catalog-product-card";
import { StoreFollow } from "@/components/store-follow";
import { ShopQrShare } from "@/components/shop-qr-share";
import { formatDate, formatTaka } from "@/lib/format";
import { absolute, breadcrumbJsonLd, cleanDescription, cleanTitle, jsonLdString } from "@/lib/seo";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

type Product = Omit<CatalogProduct, "seller"> & { category: { nameEn: string; slug: string } };
type Digital = {
  id: string; nameEn: string; slug: string; shortDescription: string | null; imageUrl: string | null;
  pricePaisa: string; compareAtPricePaisa: string | null; typeName: string; fromPricePaisa: string;
};
type Storefront = {
  redirectTo?: string;
  store: {
    id: string; storeName: string; storeSlug: string; tagline: string | null; description: string | null;
    logoUrl: string | null; bannerUrl: string | null; businessCategory: string | null;
    contactEmail: string | null; contactPhone: string | null; address: string | null; city: string | null;
    socialLinks: Record<string, string> | null; themeColor: string; productLayout: string;
    sections: string[] | null; featured: boolean; verified: boolean; verifiedAt: string | null; joinedAt: string; vacation?: { active: boolean; endsAt: string | null; message: string | null }; presence?: { state: string; labelBn: string };
  };
  rating: { average: number; count: number; distribution: { rating: number; count: number }[] };
  followerCount: number;
  products: Product[];
  digitalProducts: Digital[];
  collections: { id: string; title: string; description: string | null; productCount: number; items: { id: string; nameEn: string; slug: string; pricePaisa: string; imageUrl: string | null }[] }[];
  policies: { type: string; content: string; updatedAt: string }[];
  announcements: { id: string; title: string; body: string; publishedAt: string | null }[];
  reviews: { id: string; rating: number; title: string | null; body: string | null; createdAt: string; customerName: string; product: { nameEn: string; slug: string }; reply: { body: string; createdAt: string } | null }[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
};

const POLICY_LABELS: Record<string, string> = {
  SHIPPING: "Shipping", RETURN_REFUND: "Return & refund", CANCELLATION: "Cancellation",
  WARRANTY: "Warranty", DIGITAL_DELIVERY: "Digital delivery", SUBSCRIPTION_RENEWAL: "Subscription renewal",
  SUPPORT: "Customer support", PRIVACY: "Privacy",
};

async function getStorefront(slug: string): Promise<Storefront | null> {
  try {
    const response = await fetch(`${apiUrl}/catalog/stores/${encodeURIComponent(slug)}?page=1&limit=24`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    return await response.json() as Storefront;
  } catch { return null; }
}

export async function generateMetadata({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  const data = await getStorefront(storeSlug);
  if (!data?.store) return { title: "Store not found", robots: { index: false, follow: false } };
  const title = cleanTitle(null, `${data.store.storeName} — ANAN Store`);
  const description = cleanDescription(
    data.store.description ?? data.store.tagline,
    `Shop ${data.store.storeName} on ANAN.`,
  );
  const image = data.store.bannerUrl ?? data.store.logoUrl ?? undefined;
  return {
    title,
    description,
    keywords: [data.store.storeName, data.store.businessCategory].filter(Boolean) as string[],
    alternates: { canonical: `/shop/${data.store.storeSlug}` },
    openGraph: {
      title,
      description,
      url: `/shop/${data.store.storeSlug}`,
      type: "website",
      ...(image ? { images: [{ url: image, alt: data.store.storeName }] } : {}),
    },
    twitter: { card: "summary_large_image", title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function StorefrontPage({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  const data = await getStorefront(storeSlug);
  if (!data) notFound();
  if (data.redirectTo) redirect(`/shop/${encodeURIComponent(data.redirectTo)}`);

  const { store, rating, reviews, policies, collections, announcements, digitalProducts } = data;
  const accent = /^#[0-9a-f]{6}$/i.test(store.themeColor) ? store.themeColor : "#7C3AED";
  const sections = store.sections?.length ? store.sections : ["products", "digital", "collections", "announcements", "about", "reviews", "policies"];
  const show = (key: string) => sections.includes(key);
  const socials = Object.entries(store.socialLinks ?? {}).filter(([, value]) => Boolean(value));
  const nav = [
    show("products") && data.products.length ? ["products", "Products"] : null,
    show("digital") && digitalProducts.length ? ["digital", "Digital"] : null,
    show("collections") && collections.length ? ["collections", "Collections"] : null,
    show("about") ? ["about", "About"] : null,
    show("reviews") && reviews.length ? ["reviews", "Reviews"] : null,
    show("policies") && policies.length ? ["policies", "Policies"] : null,
  ].filter(Boolean) as [string, string][];

  const storeLd = {
    "@context": "https://schema.org",
    "@type": "Store",
    name: store.storeName,
    description: store.description ?? store.tagline ?? undefined,
    url: absolute(`/shop/${store.storeSlug}`),
    ...(store.bannerUrl ? { image: [absolute(store.bannerUrl)] } : store.logoUrl ? { image: [absolute(store.logoUrl)] } : {}),
    ...(store.city ? { address: { "@type": "PostalAddress", addressLocality: store.city, addressCountry: "BD" } } : {}),
    ...(data.rating.count > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: data.rating.average.toFixed(1), reviewCount: data.rating.count } } : {}),
    makesOffer: data.products.slice(0, 10).map((p) => ({
      "@type": "Offer",
      url: absolute(`/products/${p.slug}`),
      priceCurrency: "BDT",
      price: (BigInt(p.pricePaisa) / 100n).toString(),
      availability: p.stockOnHand > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    })),
  };
  const crumbs = breadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Stores", path: "/stores" },
    { name: store.storeName, path: `/shop/${store.storeSlug}` },
  ]);

  return (
    <main className="min-h-screen bg-[#fbfafc]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(storeLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(crumbs) }} />
      <SiteHeader />

      <section className="relative overflow-hidden bg-[#241536] text-white">
        {store.bannerUrl ? <div className="absolute inset-0 bg-cover bg-center opacity-40" style={{ backgroundImage: `url(${store.bannerUrl})` }} /> : null}
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_15%_10%,rgba(255,255,255,.14),transparent_45%),linear-gradient(110deg,#241536_10%,#3b1f62_60%,#241536_100%)] opacity-90" />
        <div className="container-shell relative py-8 sm:py-12">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-end gap-4">
              <span className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-[4px] border border-white/20 bg-white/10 text-2xl font-black text-white shadow-lg sm:h-24 sm:w-24" style={{ boxShadow: `0 12px 40px ${accent}45` }}>
                {store.logoUrl ? <img src={store.logoUrl} alt={`${store.storeName} logo`} className="h-full w-full object-cover" /> : <StoreIcon size={34} />}
              </span>
              <div className="min-w-0 pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{store.storeName}</h1>
                  {store.verified ? <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold text-[#d9ffe9] ring-1 ring-white/20"><BadgeCheck size={12} /> Verified Store</span> : null}
                  {store.featured ? <span className="rounded-full bg-[#ffe9a8]/20 px-2 py-1 text-[10px] font-bold text-[#ffe9a8] ring-1 ring-[#ffe9a8]/30">Featured</span> : null}
                </div>
                {store.tagline ? <p className="mt-1 max-w-2xl text-sm text-white/75">{store.tagline}</p> : null}
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/60">
                  {store.businessCategory ? <span className="rounded-full bg-white/10 px-2 py-0.5 font-semibold text-white/80">{store.businessCategory}</span> : null}
                  {store.city ? <span className="inline-flex items-center gap-1"><MapPin size={11} /> {store.city}</span> : null}
                  <span className="inline-flex items-center gap-1"><CalendarDays size={11} /> Joined {formatDate(store.joinedAt, { month: "long", year: "numeric" })}</span>
                </div>
              </div>
            </div>
            <StoreFollow sellerId={store.id} storeName={store.storeName} initialCount={data.followerCount} />
          </div>

          <div className="mt-6 grid max-w-xl grid-cols-3 divide-x divide-white/10 rounded-[4px] border border-white/10 bg-white/[.06] p-3 backdrop-blur">
            <div className="px-2 text-center">
              <p className="flex items-center justify-center gap-1 text-lg font-extrabold">{rating.average || "—"} <Star size={13} className="fill-[#ffcb45] text-[#ffcb45]" /></p>
              <p className="text-[10px] text-white/55">{rating.count ? `${rating.count} store reviews` : "এখনো review নেই"}</p>
            </div>
            <div className="px-2 text-center">
              <p className="text-lg font-extrabold">{data.pagination.total + digitalProducts.length}</p>
              <p className="text-[10px] text-white/55">Products & services</p>
            </div>
            <div className="px-2 text-center">
              <p className="text-lg font-extrabold">{data.followerCount}</p>
              <p className="text-[10px] text-white/55">Followers</p>
            </div>
          </div>
        </div>
      </section>
      {store.presence ? (
          <p className="mt-2 flex items-center gap-2 text-xs font-bold text-[#655873]">
            <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${store.presence.state === "active" ? "bg-[#1F7A46]" : "bg-[#B8B2C4]"}`} />
            {store.presence.labelBn}
          </p>
        ) : null}
        {store.vacation?.active ? (
        <div role="alert" className="bg-amber-100 px-4 py-3 text-center text-sm font-bold text-amber-900">
          🏖️ দোকান এখন ছুটিতে আছে{store.vacation.message ? ` — ${store.vacation.message}` : ""}। নতুন অর্ডার বন্ধ{store.vacation.endsAt ? `, ${new Date(store.vacation.endsAt).toLocaleDateString("bn-BD")} থেকে আবার খুলবে` : ""}। আগের অর্ডার চলবে।
        </div>
      ) : null}
      <div className="container-shell pt-4"><ShopQrShare slug={store.storeSlug} storeName={store.storeName} /></div>

      {nav.length ? (
        <nav className="sticky top-0 z-20 border-b border-[#eee9f3] bg-white/95 backdrop-blur">
          <div className="container-shell flex gap-1 overflow-x-auto py-2">
            {nav.map(([id, label]) => <a key={id} href={`#${id}`} className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold text-[#6c5d7d] hover:bg-[#f7f3fc]" style={{ color: undefined }}>{label}</a>)}
          </div>
        </nav>
      ) : null}

      <div className="container-shell space-y-10 py-8">
        {announcements.length ? (
          <section className="rounded-[4px] border border-[#eee7f7] bg-white p-4">
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide" style={{ color: accent }}><Sparkles size={13} /> Store announcements</div>
            <div className="mt-2 grid gap-2 md:grid-cols-3">
              {announcements.map((announcement) => (
                <div key={announcement.id} className="rounded-xl bg-[#faf8fd] p-3">
                  <p className="text-xs font-extrabold text-[#352546]">{announcement.title}</p>
                  <p className="mt-1 whitespace-pre-line text-[11px] leading-5 text-[#7b7089]">{announcement.body}</p>
                  {announcement.publishedAt ? <p className="mt-1 text-[9px] text-[#a89bb5]">{formatDate(announcement.publishedAt)}</p> : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {show("products") && data.products.length ? (
          <section id="products" className="scroll-mt-16">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-xl font-extrabold text-[#282C3F]">Products</h2>
                <p className="mt-1 text-xs text-[#92889f]">{data.pagination.total} approved physical products from this store</p>
              </div>
              <span className="rounded-full bg-white px-3 py-1 text-[10px] font-bold text-[#7b7089] ring-1 ring-[#eee9f3]">{store.productLayout === "LIST" ? "List layout" : "Grid layout"}</span>
            </div>
            <div className={store.productLayout === "LIST" ? "mt-4 space-y-2" : "mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5"}>
              {data.products.map((product, index) => (
                <CatalogProductCard key={product.id} product={{ ...product, seller: { storeName: store.storeName, storeSlug: store.storeSlug } }} priority={index < 4} />
              ))}
            </div>
          </section>
        ) : show("products") ? (
          <div className="rounded-[4px] border border-dashed border-[#ddd3e9] bg-white px-6 py-12 text-center">
            <Package className="mx-auto text-[#b9a6d4]" size={32} />
            <h2 className="mt-3 text-sm font-bold text-[#352546]">No products published yet</h2>
            <p className="mt-1 text-xs text-[#92889f]">Products appear here after ANAN approval.</p>
          </div>
        ) : null}

        {show("digital") && digitalProducts.length ? (
          <section id="digital" className="scroll-mt-16">
            <div className="flex items-end justify-between gap-2">
              <div>
                <h2 className="text-xl font-extrabold text-[#282C3F]">Digital products & services</h2>
                <p className="mt-1 text-xs text-[#92889f]">Subscriptions, top-ups, licences and instant delivery</p>
              </div>
              <Link href="/digital" className="text-[11px] font-bold" style={{ color: accent }}>Browse all digital <ChevronRight size={12} className="inline" /></Link>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {digitalProducts.map((product) => (
                <Link key={product.id} href={`/digital/${encodeURIComponent(product.slug)}`} className="group overflow-hidden rounded-[4px] border border-[#eee9f3] bg-white transition hover:-translate-y-0.5 hover:shadow-md">
                  <span className="block aspect-[4/3] overflow-hidden bg-[#f5f1fa]">
                    {product.imageUrl ? <img src={product.imageUrl} alt={product.nameEn} className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center text-[#b9a6d4]"><StoreIcon size={26} /></span>}
                  </span>
                  <span className="block p-3">
                    <span className="block text-[9px] font-bold uppercase tracking-wide" style={{ color: accent }}>{product.typeName}</span>
                    <span className="mt-0.5 block truncate text-xs font-extrabold text-[#352546]">{product.nameEn}</span>
                    <span className="mt-1 flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[#282C3F]">From {formatTaka(product.fromPricePaisa)}</span>
                      <ChevronRight size={13} className="text-[#b9a6d4] transition group-hover:translate-x-0.5" />
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        {show("collections") && collections.length ? (
          <section id="collections" className="scroll-mt-16 space-y-4">
            <div>
              <h2 className="text-xl font-extrabold text-[#282C3F]">Collections</h2>
              <p className="mt-1 text-xs text-[#92889f]">Curated shelves picked by the seller</p>
            </div>
            {collections.map((collection) => (
              <div key={collection.id} className="rounded-[4px] border border-[#eee9f3] bg-white p-4">
                <div className="flex flex-wrap items-end justify-between gap-1">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#352546]">{collection.title}</h3>
                    {collection.description ? <p className="mt-0.5 text-[11px] text-[#8d809d]">{collection.description}</p> : null}
                  </div>
                  <span className="text-[10px] font-semibold text-[#a294b0]">{collection.productCount} products</span>
                </div>
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                  {collection.items.map((item) => (
                    <Link key={item.id} href={`/products/${encodeURIComponent(item.slug)}`} className="w-24 shrink-0">
                      <span className="block aspect-square overflow-hidden rounded-xl bg-[#f6f2fa]">{item.imageUrl ? <img src={item.imageUrl} alt={item.nameEn} className="h-full w-full object-cover" /> : <Package size={18} className="m-auto mt-8 text-[#c3b3d8]" />}</span>
                      <span className="mt-1 block truncate text-[10px] font-semibold text-[#5d4f6e]">{item.nameEn}</span>
                      <span className="block text-[10px] font-bold text-[#352546]">{formatTaka(item.pricePaisa)}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </section>
        ) : null}

        {show("about") ? (
          <section id="about" className="grid scroll-mt-16 gap-4 lg:grid-cols-[1.3fr_.7fr]">
            <div className="rounded-[4px] border border-[#eee9f3] bg-white p-5 sm:p-6">
              <h2 className="text-xl font-extrabold text-[#282C3F]">About {store.storeName}</h2>
              <p className="mt-3 whitespace-pre-line text-sm leading-6 text-[#6f617f]">{store.description || "This seller has not written a store description yet."}</p>
              {socials.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {socials.map(([key, value]) => <a key={key} href={value} target="_blank" rel="noreferrer nofollow" className="inline-flex items-center gap-1 rounded-lg bg-[#f7f3fc] px-2.5 py-1.5 text-[10px] font-bold capitalize text-[#5d4f6e]"><Globe2 size={11} /> {key}</a>)}
                </div>
              ) : null}
            </div>
            <div className="rounded-[4px] border border-[#eee9f3] bg-white p-5">
              <h3 className="text-sm font-extrabold text-[#282C3F]">Store information</h3>
              <ul className="mt-3 space-y-2.5 text-xs text-[#6f617f]">
                {store.address ? <li className="flex gap-2"><MapPin size={14} className="mt-0.5 shrink-0 text-[#a294b0]" /> {store.address}{store.city ? `, ${store.city}` : ""}</li> : store.city ? <li className="flex gap-2"><MapPin size={14} className="text-[#a294b0]" /> {store.city}</li> : null}
                {store.contactEmail ? <li className="flex gap-2"><Mail size={14} className="shrink-0 text-[#a294b0]" /> <a href={`mailto:${store.contactEmail}`} className="hover:underline">{store.contactEmail}</a></li> : null}
                {store.contactPhone ? <li className="flex gap-2"><Phone size={14} className="shrink-0 text-[#a294b0]" /> <a href={`tel:${store.contactPhone}`} className="hover:underline">{store.contactPhone}</a></li> : null}
                <li className="flex gap-2"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-[#a294b0]" /> {store.verified ? `Verified by ANAN on ${formatDate(store.verifiedAt!)}` : "Verification not yet granted"}</li>
                <li className="flex gap-2"><CalendarDays size={14} className="mt-0.5 shrink-0 text-[#a294b0]" /> Selling on ANAN since {formatDate(store.joinedAt, { month: "long", year: "numeric" })}</li>
              </ul>
            </div>
          </section>
        ) : null}

        {show("reviews") && reviews.length ? (
          <section id="reviews" className="scroll-mt-16">
            <h2 className="text-xl font-extrabold text-[#282C3F]">Customer reviews</h2>
            <div className="mt-4 grid gap-4 lg:grid-cols-[280px_1fr]">
              <div className="rounded-[4px] border border-[#eee9f3] bg-white p-5">
                <p className="text-4xl font-black text-[#282C3F]">{rating.average || "—"}<span className="text-sm font-semibold text-[#a294b0]"> / 5</span></p>
                <p className="mt-1 flex items-center gap-1 text-sm" style={{ color: accent }}>{"★".repeat(Math.round(rating.average))}<span className="text-[#ece4f4]">{"★".repeat(5 - Math.round(rating.average))}</span></p>
                <p className="text-[11px] text-[#92889f]">Based on {rating.count} verified purchases</p>
                <div className="mt-3 space-y-1.5">
                  {rating.distribution.map((row) => (
                    <div key={row.rating} className="flex items-center gap-2 text-[10px] text-[#8d809d]">
                      <span className="w-6">{row.rating}★</span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#f2edf7]"><span className="block h-full rounded-full" style={{ width: `${rating.count ? (row.count / rating.count) * 100 : 0}%`, background: accent }} /></span>
                      <span className="w-5 text-right">{row.count}</span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 flex items-center gap-1 rounded-lg bg-[#f1fbf7] px-2 py-1.5 text-[10px] font-semibold text-[#08765a]"><CircleCheck size={11} /> Only verified buyers can review</p>
              </div>
              <div className="space-y-2">
                {reviews.map((review) => (
                  <article key={review.id} className="rounded-[4px] border border-[#eee9f3] bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <p className="text-xs font-extrabold text-[#352546]">{review.customerName} <span className="ml-1 text-[10px] font-bold text-[#078461]">✓ Verified purchase</span></p>
                      <p className="text-[10px] text-[#a294b0]">{formatDate(review.createdAt)}</p>
                    </div>
                    <p className="mt-1 text-xs" style={{ color: accent }}>{"★".repeat(review.rating)}<span className="text-[#ece4f4]">{"★".repeat(5 - review.rating)}</span></p>
                    {review.title ? <p className="mt-1.5 text-xs font-bold text-[#282C3F]">{review.title}</p> : null}
                    {review.body ? <p className="mt-1 text-xs leading-5 text-[#7b7089]">{review.body}</p> : null}
                    <Link href={`/products/${encodeURIComponent(review.product.slug)}`} className="mt-1.5 inline-block text-[10px] font-semibold text-[#8d809d] hover:underline">on {review.product.nameEn}</Link>
                    {review.reply ? <div className="mt-2 rounded-xl bg-[#faf8fd] p-2.5"><p className="text-[9px] font-bold" style={{ color: accent }}>Seller reply</p><p className="mt-0.5 text-[11px] text-[#6f617f]">{review.reply.body}</p></div> : null}
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {show("policies") && policies.length ? (
          <section id="policies" className="scroll-mt-16">
            <h2 className="text-xl font-extrabold text-[#282C3F]">Store policies</h2>
            <p className="mt-1 text-xs text-[#92889f]">ANAN marketplace policy always applies above any seller policy.</p>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {policies.map((policy) => (
                <details key={policy.type} className="rounded-[4px] border border-[#eee9f3] bg-white px-4 py-3">
                  <summary className="cursor-pointer text-xs font-extrabold text-[#352546]">{POLICY_LABELS[policy.type] ?? policy.type}</summary>
                  <p className="mt-2 whitespace-pre-line text-[11px] leading-5 text-[#7b7089]">{policy.content}</p>
                  <p className="mt-1 text-[9px] text-[#a89bb5]">Updated {formatDate(policy.updatedAt)}</p>
                </details>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <SiteFooter />
    </main>
  );
}
