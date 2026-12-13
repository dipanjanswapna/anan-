"use client";

import Link from "next/link";
import { Eye, Heart, ImageOff, Plus } from "lucide-react";
import { useState } from "react";
import { discountPercent, formatTaka } from "@/lib/format";
import { useProductActions } from "@/lib/product-actions";
import { QuickViewDialog } from "@/components/quick-view-dialog";

export type CatalogProduct = {
  id: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  descriptionEn?: string | null;
  pricePaisa: string;
  compareAtPricePaisa: string | null;
  stockOnHand: number;
  category: { nameEn: string; nameBn?: string | null; slug: string };
  seller: { storeName: string; storeSlug: string };
  images?: { url: string | null; altText: string }[];
  /** Present while the listing runs a pre-order campaign. */
  preOrder?: {
    status: string;
    advanceType: string;
    advancePercent: number | null;
    advancePaisa: string | null;
    expectedStockArrival: string | null;
    expectedDeliveryFrom: string | null;
  } | null;
};

/**
 * Storefront product card.
 *
 * Square (1:1) media keeps the card chunky and stops it stretching tall in a
 * 2-up mobile grid. Meta is one brand line, one title line and one price line,
 * so the whole card stays under ~270px on a phone.
 */
export function CatalogProductCard({ product, priority = false }: { product: CatalogProduct; priority?: boolean }) {
  const [quickView, setQuickView] = useState(false);
  const image = product.images?.find((item) => item.url);
  const discount = discountPercent(product.pricePaisa, product.compareAtPricePaisa);
  const outOfStock = product.stockOnHand < 1;
  const lowStock = !outOfStock && product.stockOnHand <= 5;
  const preOrderRunning = Boolean(
    product.preOrder && ["ACTIVE", "CLOSED", "STOCK_ARRIVED", "ALLOCATING", "FULFILLING"].includes(product.preOrder.status),
  );
  const preOrderOpen = product.preOrder?.status === "ACTIVE";
  const productHref = `/products/${encodeURIComponent(product.slug)}`;
  const { busy, saved, status, added, addToCart, toggleWishlist } = useProductActions(product.id, productHref);

  return (
    <article className="product-card group relative flex h-full min-w-0 flex-col overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white transition duration-300 hover:-translate-y-0.5 hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)]">
      <div className="relative aspect-square overflow-hidden bg-[#F5F5F6]">
        <Link href={productHref} className="block h-full w-full focus-visible:outline-none" aria-label={`View ${product.nameEn}`}>
          {image?.url ? (
            <img
              src={image.url}
              alt={image.altText || product.nameEn}
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : "auto"}
              className="product-image h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#BFC0C6]">
              <ImageOff size={30} strokeWidth={1.3} aria-hidden />
              <span className="text-[10px] font-semibold">Image coming soon</span>
            </div>
          )}
        </Link>

        {/* Badges */}
        <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-2">
          <div className="flex flex-col items-start gap-1">
            {discount !== null ? (
              <span className="rounded-[4px] bg-white/95 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[.03em] text-[#C21847] shadow-sm">
                {discount}% off
              </span>
            ) : null}
            {preOrderRunning ? (
              <span className="rounded-[4px] bg-[#282C3F]/95 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[.05em] text-white shadow-sm">
                {preOrderOpen ? "Pre-order" : "Pre-order closed"}
              </span>
            ) : null}
            {lowStock ? (
              <span className="rounded-[4px] bg-white/95 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[.05em] text-[#B33E00] shadow-sm">
                Only {product.stockOnHand} left
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => void toggleWishlist()}
            disabled={busy === "wishlist"}
            aria-label={saved ? `Remove ${product.nameEn} from wishlist` : `Save ${product.nameEn} to wishlist`}
            aria-pressed={saved}
            className={`pointer-events-auto grid h-8 w-8 place-items-center rounded-full bg-white/95 shadow-[0_1px_4px_rgba(40,44,63,.16)] transition hover:scale-105 disabled:opacity-60 ${
              saved ? "text-[#C21847]" : "text-[#535766] hover:text-[#C21847]"
            }`}
          >
            <Heart size={15} fill={saved ? "currentColor" : "none"} strokeWidth={1.7} aria-hidden />
          </button>
        </div>

        {outOfStock && !preOrderRunning ? (
          <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-white/90 py-1.5 text-center text-[10px] font-bold uppercase tracking-[.14em] text-[#535766]">
            Out of stock
          </span>
        ) : null}

        {status ? (
          <span
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-16px)] truncate rounded-[4px] bg-[#282C3F]/90 px-2 py-1 text-[10px] font-semibold text-white"
          >
            {status}
          </span>
        ) : null}

        {/* Desktop hover panel: wishlist + quick view slide up over the image */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden translate-y-full items-center gap-1.5 bg-white/95 p-2 backdrop-blur transition-transform duration-300 group-hover:pointer-events-auto group-hover:translate-y-0 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 sm:flex">
          <button
            type="button"
            onClick={() => void toggleWishlist()}
            disabled={busy === "wishlist"}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-[4px] border border-[#D4D5D9] bg-white text-[10px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:border-[#282C3F] disabled:opacity-60"
          >
            <Heart size={12} fill={saved ? "currentColor" : "none"} aria-hidden />
            {saved ? "Saved" : "Wishlist"}
          </button>
          <button
            type="button"
            onClick={() => setQuickView(true)}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] text-[10px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[#E6325C]"
          >
            <Eye size={12} aria-hidden /> Quick view
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col px-2.5 pb-2.5 pt-2">
        <p className="truncate text-[11px] font-bold uppercase tracking-[.04em] text-[#282C3F]">{product.seller.storeName}</p>
        <Link href={productHref} className="mt-0.5 block">
          <h3 className="line-clamp-1 text-[12.5px] leading-[1.45] text-[#535766] transition group-hover:text-[#282C3F]">
            {product.nameEn}
          </h3>
        </Link>

        <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0">
          <span className="text-[13.5px] font-bold tracking-tight text-[#282C3F]">{formatTaka(product.pricePaisa)}</span>
          {product.compareAtPricePaisa ? (
            <span className="text-[11px] text-[#5F636E] line-through">{formatTaka(product.compareAtPricePaisa)}</span>
          ) : null}
          {discount !== null ? <span className="text-[11px] font-bold text-[#B33E00]">({discount}% OFF)</span> : null}
        </div>

        <div className="mt-auto flex items-center justify-between gap-1.5 pt-1.5">
          <span className="min-w-0 truncate text-[10px] text-[#5F636E]">
            {preOrderRunning ? (preOrderOpen ? "Pre-order open" : "Pre-order closed") : outOfStock ? "Sold out" : lowStock ? `${product.stockOnHand} left` : "In stock"}
          </span>
          {preOrderRunning ? (
            <Link
              href={productHref}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[4px] bg-[#282C3F] px-2.5 text-[10px] font-bold uppercase tracking-[.04em] text-white transition hover:bg-[#14161f] sm:min-h-[28px]"
            >
              View
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void addToCart(1)}
              disabled={outOfStock || busy !== null}
              aria-label={outOfStock ? `${product.nameEn} is out of stock` : `Add ${product.nameEn} to bag`}
              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-[4px] px-2.5 text-[10px] font-bold uppercase tracking-[.04em] text-white transition disabled:cursor-not-allowed disabled:opacity-40 ${
                added ? "bg-[#03A685]" : "bg-[#D61C4E] hover:bg-[#C21847] hover:bg-[#E6325C]"
              }`}
            >
              <Plus size={12} aria-hidden />
              {added ? "Added" : busy === "cart" ? "Adding" : "Add"}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setQuickView(true)}
          className="mt-1 inline-flex min-h-[28px] items-center gap-1 self-start text-[10px] font-semibold text-[#535766] hover:text-[#C21847] sm:hidden"
        >
          <Eye size={11} aria-hidden /> Quick view
        </button>
      </div>

      <QuickViewDialog product={product} open={quickView} onClose={() => setQuickView(false)} />
    </article>
  );
}
