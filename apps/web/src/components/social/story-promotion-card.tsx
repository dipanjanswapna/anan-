"use client";

import { ArrowRight, Tag } from "lucide-react";
import { compactNumber, formatPaisa } from "./social-ui";

type StoryPromotion = {
  id: string;
  imageUrl?: string | null;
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

export function StoryPromotionCard({
  promotion,
  onHidden,
  onReported,
}: {
  promotion: StoryPromotion;
  onHidden?: () => void;
  onReported?: () => void;
}) {
  const name = promotion.nameEn || promotion.nameBn || "Product";
  const discountPaisa = promotion.discountPaisa != null ? parseInt(promotion.discountPaisa, 10) : NaN;
  const hasDiscount = !Number.isNaN(discountPaisa) && discountPaisa > 0;
  const discountAmount = hasDiscount ? compactNumber(formatPaisa(promotion.discountPaisa || "0")) : "0";
  const discountText = hasDiscount ? `-৳${discountAmount}` : null;
  const displayPrice = promotion.effectivePricePaisa != null
    ? compactNumber(formatPaisa(promotion.effectivePricePaisa || "0"))
    : compactNumber(formatPaisa(promotion.pricePaisa));

  return (
    <div
      data-story-promotion
      data-product-id={promotion.id}
      className="story-promotion-card mt-2 rounded-[4px] border border-[#EAEAEC] bg-white/95 p-3 backdrop-blur-sm"
    >
      {promotion.approved && (
        <span className="mb-1 inline-flex items-center gap-1 rounded-[3px] bg-[#E6325C] px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[.08em] text-white">
          <Tag size={10} />
          Studio Pick
        </span>
      )}

      <div className="flex gap-2">
        <div className="relative overflow-hidden rounded-[3px] bg-[#F5F5F6] w-[56px] shrink-0">
          {promotion.imageUrl ? (
            <img src={promotion.imageUrl} alt={name} className="block h-full w-full object-cover" loading="lazy" />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <span className="text-[9px] font-bold uppercase tracking-[.1em] text-[#535766]">{name.charAt(0)}</span>
            </div>
          )}
          {promotion.sponsored && (
            <span className="absolute right-0.5 top-0.5 rounded-[2px] bg-[#282C3F] px-1 py-0.5 text-[7.5px] font-bold uppercase tracking-[.08em] text-white">
              Sponsored
            </span>
          )}
        </div>

        <div className="min-w-0">
          <p className="truncate text-[11.5px] font-bold leading-snug text-[#282C3F]">{name}</p>
          <p className="text-[11.5px] font-extrabold leading-snug text-[#FF3F6C]">{displayPrice}৳</p>
          {discountText && (
            <p className="text-[9.5px] font-bold uppercase tracking-[.08em] text-[#282C3F]">{discountText}</p>
          )}
          <p className="mt-0.5 text-[9.5px] font-semibold text-[#94969F]">{promotion.storeName || "ANAN Store"}</p>
          <button
            type="button"
            onClick={() => window.open(`/p/${promotion.slug}`, "_blank")}
            className="mt-1 flex items-center gap-1 rounded-[3px] bg-[#282C3F] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[.06em] text-white transition hover:bg-[#33364a]"
            aria-label={`View ${name}`}
          >
            View Product
            <ArrowRight size={10} />
          </button>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          onClick={onHidden}
          className="text-[9.5px] font-semibold text-[#94969F] underline underline-offset-2 transition hover:text-[#535766]"
          aria-label="Hide recommendation"
        >
          Hide
        </button>
        <button
          type="button"
          onClick={onReported}
          className="text-[9.5px] font-semibold text-[#94969F] underline underline-offset-2 transition hover:text-[#535766]"
          aria-label="Report recommendation"
        >
          Report
        </button>
        <span className="ml-auto text-[8.5px] font-semibold text-[#94969F]">
          Match {Math.round(promotion.confidenceScore * 100)}%
        </span>
      </div>

      <p className="mt-1.5 text-[8.5px] font-semibold text-[#94969F]">
        Products and prices are live from the ANAN Catalog.
      </p>
    </div>
  );
}
