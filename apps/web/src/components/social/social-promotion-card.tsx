"use client";

import Link from "next/link";
import { ArrowRight, Tag } from "lucide-react";
import { compactNumber, formatPaisa } from "./social-ui";
import { StoryPromotionCard } from "./story-promotion-card";
import { ReelPromotionPanel } from "./reel-promotion-panel";

export type SocialPromotion = {
  id: string;
  productImageUrl?: string | null;
  nameEn?: string;
  nameBn?: string | null;
  storeName?: string;
  storeSlug?: string;
  pricePaisa: string;
  discountPaisa?: string | null;
  slug: string;
  confidenceScore: number;
  matchType: "exact" | "related";
  sponsored?: boolean;
  approved?: boolean;
  effectivePricePaisa?: string;
};

type PromotionCardProps = {
  promotion: SocialPromotion;
  spot?: "story" | "post" | "reel";
  onHidden?: () => void;
  onReported?: () => void;
};

export function SocialPromotionCard({
  promotion,
  spot = "post",
  onHidden,
  onReported,
}: PromotionCardProps) {
  const name = promotion.nameEn || promotion.nameBn || "Product";
  const priceText = compactNumber(formatPaisa(promotion.pricePaisa));
  const discountPaisa = promotion.discountPaisa != null ? parseInt(promotion.discountPaisa, 10) : NaN;
  const hasDiscount = !Number.isNaN(discountPaisa) && discountPaisa > 0;
  const discountAmount = hasDiscount ? compactNumber(formatPaisa(promotion.discountPaisa || "0")) : "0";
  const discountText = hasDiscount ? ` -৳${discountAmount}` : "";
  const effectivePriceText = promotion.effectivePricePaisa != null
    ? compactNumber(formatPaisa(promotion.effectivePricePaisa || "0"))
    : compactNumber(formatPaisa(promotion.pricePaisa));

  return (
    <article
      data-social-promotion
      data-spot={spot}
      data-product-id={promotion.id}
      aria-label={`Recommended product: ${name}`}
      className="social-promotion-card"
    >
      {promotion.approved && (
        <span className="mb-1 inline-flex items-center gap-1 rounded-[3px] bg-[#E6325C] px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[.08em] text-white">
          <Tag size={10} />
          Studio Pick
        </span>
      )}

      <div className={`relative overflow-hidden rounded-[4px] bg-[#F5F5F6] ${spot === "reel" ? "aspect-[1/1] w-[64px] shrink-0" : "aspect-[4/3] w-[72px] shrink-0"}`}>
        {promotion.productImageUrl ? (
          <img
            src={promotion.productImageUrl}
            alt={name}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <span className="text-[10px] font-bold uppercase tracking-[.1em] text-[#535766]">{name.charAt(0)}</span>
          </div>
        )}
        {promotion.sponsored && (
          <span className="absolute right-1 top-1 rounded-[2px] bg-[#282C3F] px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-[.08em] text-white">
            Sponsored
          </span>
        )}
      </div>

      <div className="ml-2 min-w-0">
        <p className="truncate text-[12px] font-bold leading-snug text-[#282C3F]">{name}</p>
        <p className="text-[12px] font-extrabold leading-snug text-[#FF3F6C]">
          {effectivePriceText}৳
        </p>
        {discountText && (
          <p className="text-[10.5px] font-bold uppercase tracking-[.08em] text-[#282C3F]">{discountText}</p>
        )}
        <p className="mt-0.5 text-[10px] font-semibold text-[#94969F]">{promotion.storeName || "ANAN Store"}</p>
        <p className="mt-1 text-[9px] font-semibold text-[#94969F]">
          Match {Math.round(promotion.confidenceScore * 100)}% · {promotion.matchType === "exact" ? "Recommended" : "Related"}
        </p>
      </div>

      <button
        type="button"
        onClick={() => window.open(`/p/${promotion.slug}`, "_blank")}
        className={`btn-primary flex min-h-[32px] items-center justify-center gap-1 rounded-[4px] px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-[.06em] text-white`}
        aria-label={`View ${name} on ANAN Store`}
      >
        <span>View Product</span>
        <ArrowRight size={12} />
      </button>

      <div className="flex flex-wrap items-center gap-1 mt-1.5">
        <button
          type="button"
          onClick={onHidden}
          className="text-[10px] font-semibold text-[#94969F] underline underline-offset-2 transition hover:text-[#535766]"
          aria-label={`Hide this product recommendation`}
        >
          Hide
        </button>
        <button
          type="button"
          onClick={onReported}
          className="text-[10px] font-semibold text-[#94969F] underline underline-offset-2 transition hover:text-[#535766]"
          aria-label={`Report this product recommendation`}
        >
          Report
        </button>
      </div>
    </article>
  );
}

export function RelatedProductsSection({
  products,
  onHidden,
  onReported,
}: {
  products: SocialPromotion[];
  onHidden?: (id: string) => void;
  onReported?: (id: string) => void;
}) {
  if (!products.length) return null;
  return (
    <section className="mt-4 rounded-[4px] border border-[#EAEAEC] bg-white p-4">
      <h2 className="mb-3 flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[.08em] text-[#282C3F]">
        <ArrowRight size={16} className="text-[#FF3F6C]" />
        Related Products
      </h2>
      <div className="grid grid-cols-2 gap-3">
        {products.map((product) => (
          <SocialPromotionCard
            key={product.id}
            promotion={product}
            spot="post"
            onHidden={() => onHidden?.(product.id)}
            onReported={() => onReported?.(product.id)}
          />
        ))}
      </div>
      <p className="mt-3 text-[10px] font-semibold text-[#94969F]">
        Products and prices come from the live ANAN Catalog.
      </p>
    </section>
  );
}
