import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { DigitalBuyForm } from "@/components/digital-buy-form";
import { formatTaka } from "@/lib/format";
import { capabilityCopy, digitalSlaText, DIGITAL_PAYMENT_NOTICE } from "@/lib/capability-copy";
import { getPlatformOverview } from "@/lib/platform";
import { absolute, breadcrumbJsonLd, cleanDescription, cleanTitle, jsonLdString } from "@/lib/seo";

type DigitalProduct = {
  id: string;
  slug: string;
  nameEn: string;
  nameBn: string | null;
  shortDescription: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  updatedAt?: string | null;
  description: string | null;
  instructions: string | null;
  terms: string | null;
  imageUrl: string | null;
  region: string | null;
  deliveryMode: "CODE_POOL" | "MANUAL" | "PROVIDER_API" | "INSTANT_DOWNLOAD";
  pricePaisa: number;
  compareAtPricePaisa: number | null;
  slaMinutes: number;
  refundable: boolean;
  type: { code: string; nameEn: string; inputSchema: { key: string; label: string; type: "text" | "textarea" | "number" | "email" | "select"; required: boolean; options?: string[]; placeholder?: string; help?: string }[] };
  plans: { id: string; name: string; pricePaisa: number; durationDays: number | null; stockLabel: string | null; isActive: boolean }[];
};

const API = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

async function getProduct(slug: string): Promise<DigitalProduct | null> {
  const response = await fetch(`${API}/digital/products/${encodeURIComponent(slug)}`, { cache: "no-store", signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!response || !response.ok) return null;
  const payload = await response.json().catch(() => null);
  return (payload?.product ?? null) as DigitalProduct | null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);
  if (!product) return { title: "Digital product not found", robots: { index: false, follow: false } };
  const title = cleanTitle(product.seoTitle, `${product.nameEn} — ANAN Digital`);
  const description = cleanDescription(product.seoDescription ?? product.shortDescription ?? product.description, "Digital product on ANAN. Payment is verified manually by staff before delivery.");
  const canonical = `/digital/${product.slug}`;
  const image = product.imageUrl ?? undefined;
  return {
    title,
    description,
    keywords: [product.nameEn, product.type?.nameEn, product.region].filter(Boolean) as string[],
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      type: "website",
      ...(image ? { images: [{ url: image, alt: product.nameEn }] } : {}),
    },
    twitter: { card: "summary_large_image", title, description, ...(image ? { images: [image] } : {}) },
  };
}

const deliveryCopy: Record<DigitalProduct["deliveryMode"], string> = {
  CODE_POOL: "A gift-card or licence code is issued from ANAN stock after staff verify payment.",
  MANUAL: "An ANAN operator completes the delivery after staff verify payment and records the reference in your order.",
  PROVIDER_API: "An ANAN operator confirms this delivery and records the reference in your order; automatic supplier delivery is not promised.",
  INSTANT_DOWNLOAD: "A download link is released in your order page after staff verify payment.",
};

export default async function DigitalProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [product, platform] = await Promise.all([getProduct(slug), getPlatformOverview()]);
  if (!product) notFound();
  const fulfilmentText = capabilityCopy(
    platform,
    "digital.fulfilment",
    "Delivery is recorded on your order page after staff verify payment.",
  );
  const from = Math.min(...product.plans.filter((plan) => plan.isActive).map((plan) => plan.pricePaisa));
  const discount = product.compareAtPricePaisa && product.compareAtPricePaisa > from
    ? Math.round(((product.compareAtPricePaisa - from) / product.compareAtPricePaisa) * 100)
    : 0;
  const priceText = (() => { const v = BigInt(from); return `${v / 100n}.${(v % 100n).toString().padStart(2, "0")}`; })();
  const productLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.nameEn,
    description: product.description ?? product.shortDescription ?? product.nameEn,
    category: product.type.nameEn,
    url: absolute(`/digital/${product.slug}`),
    ...(product.imageUrl ? { image: [absolute(product.imageUrl)] } : {}),
    offers: {
      "@type": "Offer",
      url: absolute(`/digital/${product.slug}`),
      priceCurrency: "BDT",
      price: priceText,
      seller: { "@type": "Organization", name: "ANAN Digital" },
    },
  };
  const crumbs = breadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "ANAN Digital", path: "/digital" },
    { name: product.type.nameEn, path: `/digital?type=${product.type.code}` },
    { name: product.nameEn, path: `/digital/${product.slug}` },
  ]);

  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(productLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(crumbs) }} />
      <SiteHeader />
      <div className="mx-auto max-w-[1180px] px-4 py-6 sm:px-6">
        <nav className="text-[11.5px] font-semibold text-[#5F636E]">
          <Link href="/digital" className="hover:text-[#C21847]">ANAN Digital</Link>
          <span className="mx-2">/</span>
          <Link href={`/digital?type=${product.type.code}`} className="hover:text-[#C21847]">{product.type.nameEn}</Link>
          <span className="mx-2">/</span>
          <span className="text-[#535766]">{product.nameEn}</span>
        </nav>

        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_400px] lg:items-start">
          <div>
            <div className="flex min-h-[220px] items-center justify-center overflow-hidden rounded-[6px] border border-[#EAEAEC] bg-gradient-to-br from-[#FFF0F4] to-[#F7F1FF] text-7xl">
              {product.imageUrl ? <img src={product.imageUrl} alt={product.nameEn} className="h-full w-full object-cover" /> : "✦"}
            </div>

            <div className="mt-5 rounded-[6px] border border-[#EAEAEC] bg-white p-5">
              <p className="text-[10.5px] font-extrabold uppercase tracking-[.12em] text-[#C21847]">{product.type.nameEn}</p>
              <h1 className="mt-1 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F]">{product.nameEn}</h1>
              {product.nameBn && <p className="mt-1 text-sm font-semibold text-[#535766]">{product.nameBn}</p>}
              <p className="mt-2 text-sm leading-6 text-[#535766]">{product.shortDescription}</p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className="text-lg font-extrabold text-[#282C3F]">{formatTaka(from)}</span>
                {product.compareAtPricePaisa && <span className="text-sm text-[#5F636E] line-through">{formatTaka(product.compareAtPricePaisa)}</span>}
                {discount > 0 && <span className="rounded bg-[#FFF0F4] px-2 py-0.5 text-[11px] font-extrabold text-[#C21847]">{discount}% off</span>}
                <span className="rounded-[3px] bg-[#F5F5F6] px-2 py-1 text-[10.5px] font-extrabold text-[#535766]">{digitalSlaText(product.slaMinutes)}</span>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                {[
                  ["Delivery after verification", `${deliveryCopy[product.deliveryMode]} ${fulfilmentText}`],
                  ["Refund review", product.refundable ? "If delivery cannot be completed, ANAN reviews the order; any refund is arranged and recorded manually." : "This plan is non-refundable once delivered."],
                  ["Manual payment", DIGITAL_PAYMENT_NOTICE],
                ].map(([title, body]) => (
                  <div key={title} className="rounded-[4px] border border-[#EAEAEC] px-3 py-3">
                    <p className="text-[11px] font-extrabold text-[#282C3F]">{title}</p>
                    <p className="mt-1 text-[11px] leading-5 text-[#535766]">{body}</p>
                  </div>
                ))}
              </div>
            </div>

            {product.description && (
              <section className="mt-4 rounded-[6px] border border-[#EAEAEC] bg-white p-5">
                <h2 className="text-sm font-extrabold text-[#282C3F]">About this product</h2>
                <p className="mt-2 whitespace-pre-line text-sm leading-6 text-[#535766]">{product.description}</p>
              </section>
            )}

            <section className="mt-4 rounded-[6px] border border-[#EAEAEC] bg-white p-5">
              <h2 className="text-sm font-extrabold text-[#282C3F]">Delivery & terms</h2>
              <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                <div><dt className="text-[10.5px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">Delivery route</dt><dd className="mt-1 text-xs leading-5 text-[#535766]">{deliveryCopy[product.deliveryMode]}</dd></div>
                <div><dt className="text-[10.5px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">Service level</dt><dd className="mt-1 text-xs leading-5 text-[#535766]">{digitalSlaText(product.slaMinutes)}{product.region ? ` Region: ${product.region}.` : ""}</dd></div>
                {product.instructions && <div className="sm:col-span-2"><dt className="text-[10.5px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">How to use</dt><dd className="mt-1 whitespace-pre-line text-xs leading-5 text-[#535766]">{product.instructions}</dd></div>}
                {product.terms && <div className="sm:col-span-2"><dt className="text-[10.5px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">Terms</dt><dd className="mt-1 whitespace-pre-line text-xs leading-5 text-[#535766]">{product.terms}</dd></div>}
              </dl>
            </section>
          </div>

          <div className="lg:sticky lg:top-4">
            <DigitalBuyForm productName={product.nameEn} deliveryMode={product.deliveryMode} plans={product.plans} inputSchema={product.type.inputSchema} />
            <p className="mt-3 rounded-[4px] border border-[#EAEAEC] bg-white px-4 py-3 text-[11px] leading-5 text-[#535766]">
              After ordering, keep your order number. Delivery appears on the order page once staff verify payment; nothing is delivered from a browser success message.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
