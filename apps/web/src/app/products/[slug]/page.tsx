import { serverFetch } from "@/lib/server-fetch";
import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { notFound } from "next/navigation";
import { ChevronRight, RotateCcw, ShieldCheck, Star, Store, Truck } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { ProductVariantShop } from "@/components/product-variant-shop";
import { ProductPurchaseActions } from "@/components/product-purchase-actions";
import { PreOrderReserve, type PreOrderInfo } from "@/components/preorder-reserve";
import { DeliveryPincodeCheck } from "@/components/delivery-pincode-check";
import { RecentlyViewed } from "@/components/recently-viewed";
import { CatalogProductCard, type CatalogProduct } from "@/components/catalog-product-card";
import { ProductRail } from "@/components/product-rail";
import { categoryBreadcrumb, getCategoryTree } from "@/lib/category-tree";
import { discountPercent, formatTaka } from "@/lib/format";
import { ProductReviews, type ProductReviewItem, type ReviewSummary } from "@/components/product-reviews";
import { findCapability, getPlatformOverview, statusLabel } from "@/lib/platform";
import { absolute, breadcrumbJsonLd, cleanDescription, cleanTitle, jsonLdString } from "@/lib/seo";

type Product = {
  id: string;
  productCode: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  brand: string | null;
  shortDescriptionEn: string | null;
  shortDescriptionBn: string | null;
  descriptionEn: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  descriptionBn: string | null;
  pricePaisa: string;
  compareAtPricePaisa: string | null;
  stockOnHand: number;
  /** Admin-approved active product free-delivery rule covers this product. */
  freeDelivery?: boolean;
  createdAt: string;
  productType: string;
  attributes: { label: string; value: string }[] | null;
  categoryAttributes?: { key: string; label: string; labelBn: string | null; type: string; value: string }[];
  sizeChart: { unit: "cm" | "inch"; headers: string[]; rows: { size: string; cells: string[] }[] } | null;
  returnDays: number | null;
  returnEligible: boolean;
  warrantyDays: number | null;
  manufacturer: string | null;
  countryOfOrigin: string | null;
  weightGrams: number | null;
  rating: ReviewSummary;
  reviews: ProductReviewItem[];
  category: { nameEn: string; nameBn: string | null; slug: string };
  seller: { storeName: string; storeSlug: string };
  images: { url: string | null; altText: string; isPrimary?: boolean; colorName?: string | null }[];
  variants?: {
    id: string;
    colorName: string;
    colorHex: string;
    size: string;
    sku: string;
    barcode: string;
    stockOnHand: number;
    /** Server-rendered QR deep link to this exact colour and size. */
    qrSvg?: string;
  }[];
  preOrder?: PreOrderInfo | null;
  creatorPosts?: { id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption: string | null; createdAt: string;
    creator: { handle: string; displayName: string; avatarUrl: string | null } }[];
};

type CatalogPage = { items: CatalogProduct[] };

// Catalogue prices, stock and store data must be live on every request; a
// prerendered page would show numbers that are already out of date.
export const dynamic = "force-dynamic";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getProduct(slug: string): Promise<Product | null> {
  try {
    const response = await serverFetch(`${apiUrl}/catalog/products/${encodeURIComponent(slug)}`, { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as Product;
  } catch {
    return null;
  }
}

async function getRelated(categorySlug: string, currentId: string): Promise<CatalogProduct[]> {
  try {
    const [categoryResponse, newestResponse] = await Promise.all([
      serverFetch(`${apiUrl}/catalog/products?category=${encodeURIComponent(categorySlug)}&limit=7&sort=newest`, {
        next: { revalidate: 60 },
      }),
      serverFetch(`${apiUrl}/catalog/products?limit=8&sort=newest`, { cache: "no-store" }),
    ]);
    const categoryItems = categoryResponse.ok ? ((await categoryResponse.json()) as CatalogPage).items : [];
    const newestItems = newestResponse.ok ? ((await newestResponse.json()) as CatalogPage).items : [];
    // Same-category products first, then real catalogue picks so the rail is never a lonely card.
    const merged = [...categoryItems, ...newestItems];
    const seen = new Set<string>([currentId]);
    return merged.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }).slice(0, 6);
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);
  if (!product) return { title: "Product not found", robots: { index: false, follow: false } };
  const description = cleanDescription(
    product.seoDescription ?? product.shortDescriptionEn ?? product.descriptionEn,
    product.nameEn,
  );
  const title = cleanTitle(product.seoTitle, product.nameEn);
  const canonical = "/products/" + encodeURIComponent(product.slug);
  const image = product.images?.find((item) => item.isPrimary && item.url)?.url ?? product.images?.find((item) => item.url)?.url ?? null;
  return {
    title,
    description,
    keywords: [product.brand, product.category?.nameEn, product.nameEn].filter(Boolean) as string[],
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

export default async function ProductDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ colour?: string; size?: string }>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const [product, categories, platform] = await Promise.all([getProduct(slug), getCategoryTree(), getPlatformOverview()]);
  if (!product) notFound();

  // Buying terms are read from the platform ledger so the product page cannot
  // promise a payment method or return path the API does not actually support.
  const codPolicy = findCapability(platform, "payment.cod");
  const returnsPolicy = findCapability(platform, "returns.foundation");
  const approvalPolicy = findCapability(platform, "catalogue.product_approval");
  const accountPolicy = findCapability(platform, "trust.customer_account_required");
  const verificationPolicy = findCapability(platform, "trust.seller_verification");

  const related = await getRelated(product.category.slug, product.id);
  const discount = discountPercent(product.pricePaisa, product.compareAtPricePaisa);
  const outOfStock = product.stockOnHand < 1;
  const lowStock = !outOfStock && product.stockOnHand <= 5;
  const primaryImage = product.images?.find((image) => image.isPrimary && image.url)?.url ?? product.images?.find((image) => image.url)?.url ?? null;
  const trail = categoryBreadcrumb(categories, product.category.slug);

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://anan.com").replace(/\/$/, "");
  const productUrl = siteUrl + "/products/" + encodeURIComponent(product.slug);

  // One QR per variant, generated on the server. Scanning it opens this product
  // with that colour and size already selected, so the tag on the item and the
  // page a shopper lands on always agree.
  const variants = await Promise.all(
    (product.variants ?? []).map(async (variant) => ({
      ...variant,
      qrSvg: await QRCode.toString(
        `${productUrl}?colour=${encodeURIComponent(variant.colorName)}&size=${encodeURIComponent(variant.size)}`,
        {
          type: "svg",
          margin: 0,
          width: 240,
          errorCorrectionLevel: "M",
          color: { dark: "#282C3F", light: "#FFFFFF" },
        },
      ),
    })),
  );
  const matchColour = (value?: string) =>
    product.variants?.find((variant) => variant.colorName.toLowerCase() === value?.trim().toLowerCase())?.colorName ?? null;
  const matchSize = (value?: string) =>
    product.variants?.find((variant) => variant.size.toLowerCase() === value?.trim().toLowerCase())?.size ?? null;
  const initialColour = matchColour(query.colour);
  const initialSize = matchSize(query.size);
  const schemaPrice = (() => {
    const amount = BigInt(product.pricePaisa);
    return `${amount / 100n}.${(amount % 100n).toString().padStart(2, "0")}`;
  })();
  const productStructuredData = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.nameEn,
    ...(product.nameBn ? { alternateName: product.nameBn } : {}),
    ...(product.productCode ? { sku: product.productCode } : {}),
    ...(product.brand ? { brand: { "@type": "Brand", name: product.brand } } : {}),
    description: product.descriptionEn || product.nameEn,
    category: product.category.nameEn,
    url: productUrl,
    ...(product.images?.length
      ? { image: product.images.map((image) => image.url).filter((url): url is string => Boolean(url)) }
      : {}),
    ...(product.rating?.total > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: product.rating.average.toFixed(1),
            reviewCount: product.rating.total,
          },
        }
      : {}),
    offers: {
      "@type": "Offer",
      url: productUrl,
      priceCurrency: "BDT",
      price: schemaPrice,
      availability: outOfStock ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: product.seller.storeName, url: absolute(`/stores/${encodeURIComponent(product.seller.storeSlug)}`) },
    },
  };
  const breadcrumbStructuredData = breadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Products", path: "/products" },
    { name: product.category.nameEn, path: `/categories/${product.category.slug}` },
    { name: product.nameEn, path: `/products/${product.slug}` },
  ]);
  const safeJsonLd = jsonLdString;


  // The seller (or Admin on their behalf) chooses the return window per listing;
  // the platform ledger is only the fallback when no window is configured.
  const returnWindow = product.returnEligible && product.returnDays ? `${product.returnDays} days returns` : null;
  const specs = [
    { label: "Product Code", value: product.productCode },
    { label: "Category", value: product.category.nameEn },
    { label: "Seller", value: product.seller.storeName },
    ...(product.brand ? [{ label: "Brand", value: product.brand }] : []),
    ...(product.manufacturer ? [{ label: "Manufacturer", value: product.manufacturer }] : []),
    ...(product.countryOfOrigin ? [{ label: "Country of origin", value: product.countryOfOrigin }] : []),
    { label: "Availability", value: outOfStock ? "Out of stock" : `${product.stockOnHand} in stock` },
    { label: "Payment", value: codPolicy?.status === "LIVE" ? codPolicy.label : codPolicy ? `${codPolicy.label} (${statusLabel[codPolicy.status]})` : "Cash on delivery" },
    { label: "Returns", value: returnWindow ?? (returnsPolicy ? `${returnsPolicy.label} (${statusLabel[returnsPolicy.status]})` : "Request within the return window after delivery") },
    ...(product.warrantyDays && product.warrantyDays > 0 ? [{ label: "Warranty", value: `${product.warrantyDays} days seller warranty` }] : []),
    ...(product.weightGrams ? [{ label: "Weight", value: `${product.weightGrams} g` }] : []),
    { label: "Seller verification", value: verificationPolicy ? statusLabel[verificationPolicy.status] : "Not verified yet" },
    { label: "Checkout", value: accountPolicy?.summary ?? "An ANAN account is required." },
  ];
  const trustBadges = [
    { label: approvalPolicy?.status === "LIVE" ? "100% Original Products" : `Original products: ${approvalPolicy ? statusLabel[approvalPolicy.status] : "review pending"}`, tone: approvalPolicy?.status === "LIVE" },
    { label: codPolicy?.status === "LIVE" ? "Pay on delivery available" : "Pay on delivery might be available", tone: codPolicy?.status === "LIVE" },
    { label: returnWindow ?? "Returns per ANAN policy", tone: Boolean(returnWindow) },
  ];

  return (
    <main className="min-h-screen bg-white pb-24 lg:pb-0">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(productStructuredData) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbStructuredData) }} />
      <SiteHeader />

      <div className="container-shell py-3 sm:py-5">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[11px] text-[#5F636E]">
          <Link href="/" className="transition hover:text-[#C21847]">Home</Link>
          {trail.length ? (
            trail.map((node, index) => (
              <span key={node.id} className="flex items-center gap-1">
                <ChevronRight size={11} aria-hidden />
                {index === trail.length - 1 ? (
                  <Link href={`/categories/${encodeURIComponent(node.slug)}`} className="text-[#535766] hover:text-[#C21847]">
                    {node.nameEn}
                  </Link>
                ) : (
                  <Link href={`/categories/${encodeURIComponent(node.slug)}`} className="hover:text-[#C21847]">
                    {node.nameEn}
                  </Link>
                )}
              </span>
            ))
          ) : (
            <span className="flex items-center gap-1">
              <ChevronRight size={11} aria-hidden />
              <Link href={`/categories/${encodeURIComponent(product.category.slug)}`} className="text-[#535766] hover:text-[#C21847]">
                {product.category.nameEn}
              </Link>
            </span>
          )}
          <ChevronRight size={11} aria-hidden />
          <span className="max-w-[45vw] truncate text-[#282C3F]" aria-current="page">{product.nameEn}</span>
        </nav>

        <ProductVariantShop
          images={product.images ?? []}
          variants={variants}
          initialColour={initialColour}
          initialSize={initialSize}
          productUrl={productUrl}
          name={product.nameEn}
          fallbackClass="bg-[#F5F5F6] text-[#BFC0C6]"
          productId={product.id}
          slug={product.slug}
          pricePaisa={product.pricePaisa}
          stockOnHand={product.stockOnHand}
          preOrderLocked={Boolean(product.preOrder && ["ACTIVE", "CLOSED", "STOCK_ARRIVED", "ALLOCATING", "FULFILLING"].includes(product.preOrder.status))}
          header={
            <>
            <p className="text-[15px] font-bold uppercase tracking-[.04em] text-[#282C3F]">{product.seller.storeName}</p>
            <h1 className="mt-1 text-[19px] font-normal leading-[1.35] text-[#535766] sm:text-[21px]">{product.nameEn}</h1>
            {product.nameBn ? <p className="mt-1 text-[13px] text-[#5F636E]">{product.nameBn}</p> : null}

            <a href="#reviews-heading" className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[#535766]">
              {product.rating.total ? (
                <>
                  <span className="inline-flex items-center gap-1 rounded-[3px] bg-[#03A685] px-1.5 py-0.5 text-[11px] font-bold text-white">
                    {product.rating.average.toFixed(1)} <Star size={10} className="fill-white" aria-hidden />
                  </span>
                  <span className="text-[#5F636E]">|</span>
                  <span className="font-bold">{product.rating.total.toLocaleString("en-BD")} Ratings</span>
                </>
              ) : (
                <span className="text-[#5F636E]">No ratings yet · verified buyers can review after delivery</span>
              )}
            </a>

            <div className="mt-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <span className="text-[22px] font-bold text-[#282C3F]">{formatTaka(product.pricePaisa)}</span>
              {product.compareAtPricePaisa ? (
                <span className="text-[14px] text-[#5F636E] line-through">{formatTaka(product.compareAtPricePaisa)}</span>
              ) : null}
              {discount !== null ? <span className="text-[13px] font-bold text-[#B33E00]">({discount}% OFF)</span> : null}
            </div>
            <p className="mt-0.5 text-[11px] text-[#03A685]">inclusive of all taxes</p>
            {product.freeDelivery ? (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white">
                <Truck size={13} aria-hidden /> Free delivery · ফ্রি ডেলিভারি
              </p>
            ) : null}

            {product.preOrder ? <PreOrderReserve productId={product.id} pricePaisa={product.pricePaisa} info={product.preOrder} /> : null}

            <p
              className={`mt-2 inline-flex items-center gap-1.5 text-[12px] font-bold ${
                outOfStock ? "text-[#FF5722]" : lowStock ? "text-[#B33E00]" : "text-[#03A685]"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${outOfStock ? "bg-[#FF5722]" : lowStock ? "bg-[#FF905A]" : "bg-[#03A685]"}`} aria-hidden />
              {outOfStock ? "Out of stock" : lowStock ? `Only ${product.stockOnHand} left` : "In stock"}
            </p>

            <ul className="mt-3 grid gap-1.5">
              {trustBadges.map((badge) => (
                <li key={badge.label} className="flex items-start gap-1.5 text-[11.5px] leading-5 text-[#535766]">
                  <ShieldCheck size={13} className={`mt-0.5 shrink-0 ${badge.tone ? "text-[#03A685]" : "text-[#D4D5D9]"}`} aria-hidden />
                  {badge.label}
                </li>
              ))}
            </ul>
            </>
          }
        >
            {product.shortDescriptionEn ? (
              <p className="mt-3 text-[12px] leading-6 text-[#535766]">{product.shortDescriptionEn}</p>
            ) : null}
            {product.descriptionEn ? (
              <p className="mt-3 line-clamp-3 text-[13px] leading-6 text-[#535766]">{product.descriptionEn}</p>
            ) : (
              <p className="mt-3 text-[13px] leading-6 text-[#5F636E]">The seller has not added a description yet.</p>
            )}

            <DeliveryPincodeCheck productName={product.nameEn} pricePaisa={product.pricePaisa} productId={product.id} weightGrams={product.weightGrams} />

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-[4px] border border-[#EAEAEC] p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.04em] text-[#282C3F]">
                  <Truck size={14} className="text-[#C21847]" aria-hidden /> Delivery
                </p>
                <p className="mt-1.5 text-[11px] leading-5 text-[#535766]">
                  {codPolicy ? codPolicy.summary : "Payment options and delivery fee are confirmed at checkout."}
                </p>
              </div>
              <div className="rounded-[4px] border border-[#EAEAEC] p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.04em] text-[#282C3F]">
                  <RotateCcw size={14} className="text-[#C21847]" aria-hidden /> Returns
                </p>
                <p className="mt-1.5 text-[11px] leading-5 text-[#535766]">
                  {returnsPolicy ? returnsPolicy.summary : "Request a return from your order after delivery, within the return window."}
                </p>
              </div>
            </div>

            <Link
              href={`/stores/${encodeURIComponent(product.seller.storeSlug)}`}
              className="mt-3 flex items-center justify-between gap-3 rounded-[4px] border border-[#EAEAEC] p-3 transition hover:border-[#D4D5D9]"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#FFF0F4] text-[13px] font-bold text-[#C21847]">
                  {product.seller.storeName.trim().charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block text-[9.5px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Sold and fulfilled by</span>
                  <span className="mt-0.5 block truncate text-[12.5px] font-bold text-[#282C3F]">{product.seller.storeName}</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold uppercase tracking-[.04em] text-[#C21847]">
                <Store size={13} aria-hidden /> Visit
              </span>
            </Link>
        </ProductVariantShop>

        <section id="description" className="mt-8 grid gap-3 border-t border-[#EAEAEC] pt-6 sm:mt-10 lg:grid-cols-[1.1fr_.9fr]">
          <div className="rounded-[4px] border border-[#EAEAEC] p-4 sm:p-5">
            <h2 className="text-[13px] font-bold uppercase tracking-[.06em] text-[#282C3F]">Product description</h2>
            <div className="mt-2.5 space-y-3 text-[13px] leading-6 text-[#535766]">
              <p className="whitespace-pre-line">
                {product.descriptionEn || "The seller has not added an English description for this product yet."}
              </p>
              {product.descriptionBn ? <p className="whitespace-pre-line">{product.descriptionBn}</p> : null}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#F5F5F6] px-2.5 py-1.5 text-[10.5px] font-semibold text-[#535766]">
                <ShieldCheck size={13} className={approvalPolicy?.status === "LIVE" ? "text-[#03A685]" : "text-[#B33E00]"} aria-hidden />
                {approvalPolicy?.status === "LIVE" ? "Listing approved by ANAN" : `Listing review: ${approvalPolicy ? statusLabel[approvalPolicy.status] : "not verified"}`}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#F5F5F6] px-2.5 py-1.5 text-[10.5px] font-semibold text-[#535766]">
                <ShieldCheck size={13} className={verificationPolicy?.status === "LIVE" ? "text-[#03A685]" : "text-[#5F636E]"} aria-hidden />
                {verificationPolicy?.status === "LIVE" ? "Seller verified by ANAN" : `Seller verification: ${verificationPolicy ? statusLabel[verificationPolicy.status] : "not started"}`}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#F5F5F6] px-2.5 py-1.5 text-[10.5px] font-semibold text-[#535766]">
                <ShieldCheck size={13} className="text-[#03A685]" aria-hidden /> Account required at checkout
              </span>
            </div>
          </div>

          <div className="rounded-[4px] border border-[#EAEAEC] p-4 sm:p-5">
            <h2 className="text-[13px] font-bold uppercase tracking-[.06em] text-[#282C3F]">Product details</h2>
            <dl className="mt-2 grid grid-cols-1 gap-x-5 sm:grid-cols-2">
              {specs.map((spec) => (
                <div key={spec.label} className="border-b border-[#EAEAEC] py-2.5">
                  <dt className="text-[10.5px] uppercase tracking-[.06em] text-[#5F636E]">{spec.label}</dt>
                  <dd className="mt-0.5 break-words text-[12px] font-semibold text-[#282C3F]">{spec.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2.5 text-[10.5px] leading-4 text-[#5F636E]">
              {product.variants?.length
                ? `Offered in ${new Set(product.variants.map((variant) => variant.colorName)).size} colour${new Set(product.variants.map((variant) => variant.colorName)).size === 1 ? "" : "s"} and ${new Set(product.variants.map((variant) => variant.size)).size} size${new Set(product.variants.map((variant) => variant.size)).size === 1 ? "" : "s"}; pick both above for the exact SKU.`
                : "Colour, size and other variants are not offered by this seller in the current catalogue."}
            </p>
            {product.attributes?.length || product.categoryAttributes?.length ? (
              <div className="mt-4 border-t border-[#EAEAEC] pt-3">
                <h3 className="text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">Specifications</h3>
                <dl className="mt-1 grid grid-cols-1 gap-x-5 sm:grid-cols-2">
                  {[...(product.attributes ?? []), ...(product.categoryAttributes ?? []).map((attribute) => ({ label: attribute.label, value: attribute.value }))].map((attribute) => (
                    <div key={`${attribute.label}-${attribute.value}`} className="border-b border-[#EAEAEC] py-2">
                      <dt className="text-[10.5px] uppercase tracking-[.06em] text-[#5F636E]">{attribute.label}</dt>
                      <dd className="mt-0.5 break-words text-[12px] font-semibold text-[#282C3F]">
                        {attribute.value.startsWith("#") && /^#[0-9a-fA-F]{6}$/.test(attribute.value) ? (
                          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border border-[#D4D5D9]" style={{ backgroundColor: attribute.value }} />{attribute.value}</span>
                        ) : attribute.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
          </div>
        </section>

        {product.sizeChart?.rows.length ? (
          <section id="size-chart" className="mt-4 rounded-[4px] border border-[#EAEAEC] p-4 sm:p-5">
            <details>
              <summary className="flex cursor-pointer items-center justify-between gap-3 text-[13px] font-bold uppercase tracking-[.06em] text-[#282C3F]">
                <span className="inline-flex items-center gap-2">Size chart</span>
                <span className="text-[10px] font-semibold uppercase tracking-[.06em] text-[#C21847]">Measurements in {product.sizeChart.unit}</span>
              </summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[320px] border-collapse text-left text-[11.5px]">
                  <thead>
                    <tr className="bg-[#F5F5F6] text-[10px] uppercase tracking-[.06em] text-[#535766]">
                      <th scope="col" className="px-2.5 py-2 font-bold">Size</th>
                      {product.sizeChart.headers.map((header) => (
                        <th key={header} scope="col" className="px-2.5 py-2 font-bold">{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {product.sizeChart.rows.map((row) => (
                      <tr key={row.size} className="border-b border-[#EAEAEC] text-[#282C3F]">
                        <th scope="row" className="px-2.5 py-2 font-bold">{row.size}</th>
                        {row.cells.map((cell, index) => (
                          <td key={`${row.size}-${index}`} className="px-2.5 py-2">{cell || "—"}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[10.5px] leading-4 text-[#5F636E]">
                Provided by the seller and checked during ANAN listing review. Measure yourself and compare before ordering;
                sizes can vary by style.
              </p>
            </details>
          </section>
        ) : null}

        {product.creatorPosts?.length ? (
          <section aria-labelledby="creator-content-heading" className="mt-4 rounded-[4px] border border-[#EAEAEC] p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#C21847]">Real creator discoveries</p>
                <h2 id="creator-content-heading" className="mt-1 text-[13px] font-bold uppercase tracking-[.06em] text-[#282C3F]">See this product in action</h2>
                <p className="mt-1 text-[11.5px] leading-5 text-[#5F636E]">Creator posts linked to this exact product and approved by ANAN moderation.</p>
              </div>
              <Link href="/social" className="text-[11px] font-bold uppercase tracking-[.06em] text-[#C21847] hover:underline">Explore Social Studio</Link>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {product.creatorPosts.map((post) => (
                <article key={post.id} className="overflow-hidden rounded-[4px] border border-[#EAEAEC]">
                  <div className="aspect-[3/4] bg-[#F5F5F6]">
                    {post.mediaType === "IMAGE" ? <img src={post.mediaUrl} alt={post.caption || "Creator product demonstration"} className="h-full w-full object-cover" loading="lazy" /> : <video src={post.mediaUrl} controls playsInline preload="metadata" className="h-full w-full object-cover" />}
                  </div>
                  <div className="p-3">
                    <Link href={`/social/creators/${encodeURIComponent(post.creator.handle)}`} className="text-xs font-bold text-[#C21847] hover:underline">{post.creator.displayName} · @{post.creator.handle}</Link>
                    {post.caption ? <p className="mt-1 line-clamp-3 text-xs leading-5 text-[#535766]">{post.caption}</p> : null}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        <section aria-labelledby="reviews-heading" className="mt-4 rounded-[4px] border border-[#EAEAEC] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="reviews-heading" className="text-[13px] font-bold uppercase tracking-[.06em] text-[#282C3F]">Ratings & reviews</h2>
            <span className="inline-flex items-center gap-1.5 rounded-[4px] bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.08em] text-emerald-700">
              <ShieldCheck size={11} aria-hidden /> Verified purchases only
            </span>
          </div>
          <p className="mt-2 text-[11.5px] leading-5 text-[#5F636E]">
            A review can only be written by a customer whose order of this product was delivered. ANAN never invents ratings
            or review counts.
          </p>
          <ProductReviews productId={product.id} initialSummary={product.rating} initialReviews={product.reviews} />
        </section>

        {related.length ? (
          <div className="mt-8 border-t border-[#EAEAEC] pt-6 sm:mt-10">
            <ProductRail
              eyebrow="Handpicked for you"
              title="You might also like"
              detail="More from the same part of the catalogue"
              href={`/products?category=${encodeURIComponent(product.category.slug)}`}
            >
              {related.map((item) => (
                <CatalogProductCard key={item.id} product={item} />
              ))}
            </ProductRail>
          </div>
        ) : null}

        <RecentlyViewed
          excludeSlug={product.slug}
          record={{
            slug: product.slug,
            nameEn: product.nameEn,
            pricePaisa: product.pricePaisa,
            image: primaryImage,
            category: product.category.nameEn,
          }}
        />
      </div>

      <SiteFooter />
      <div className="h-24 lg:hidden" aria-hidden />
    </main>
  );
}
