"use client";

import { useState } from "react";
import { ArrowDown, ArrowRight, Tag } from "lucide-react";
import { compactNumber, formatPaisa } from "./social-ui";
import { SocialPromotionCard, SocialPromotion } from "./social-promotion-card";

type ReelPromotionPanelProps = {
  promotions: SocialPromotion[];
  onHidden: (id: string) => void;
  onReported: (id: string) => void;
  onShopNow: (id: string) => void;
};

export function ReelPromotionPanel({
  promotions,
  onHidden,
  onReported,
  onShopNow,
}: ReelPromotionPanelProps) {
  const [expanded, setExpanded] = useState(false);

  if (!promotions.length) return null;

  return (
    <div>
      <div className="flex items-center justify-between rounded-[4px] border border-[#EAEAEC] bg-white/95 px-2 py-1.5">
        <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[.06em] text-[#282C3F]">
          <Tag size={10} className="text-[#FF3F6C]" />
          Shopping
        </span>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1 text-[10px] font-semibold text-[#94969F] transition hover:text-[#535766]"
          aria-expanded={expanded}
          aria-label="Expand shopping panel"
        >
          {expanded ? <ArrowDown size={10} /> : <ArrowRight size={10} />}
          {expanded ? "Collapse" : "Expand"}
        </button>
      </div>

      {expanded && (
        <div className="sm:col-span-2 mt-1">
          <div className="flex flex-col gap-2">
            {promotions.map((promotion) => (
              <SocialPromotionCard
                key={promotion.id}
                promotion={promotion}
                spot="reel"
                onHidden={() => onHidden(promotion.id)}
                onReported={() => onReported(promotion.id)}
              />
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => promotions[0] && onShopNow(promotions[0].id)}
              className="btn-primary flex items-center justify-center rounded-[4px] px-4 py-2 text-[11px] font-extrabold uppercase tracking-[.06em] text-white"
              aria-label="Shop now"
            >
              Shop Now <ArrowRight size={12} />
            </button>
          </div>
        </div>
      )}

      {/* Desktop shopping panel keeps the reel 9:16 ratio. */}
      <div className="hidden md:block md:col-span-1 md:rounded-[4px] md:border md:border-[#EAEAEC] md:bg-white md:p-3">
        <h3 className="mb-2 flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[.08em] text-[#282C3F]">
          <Tag size={14} className="text-[#FF3F6C]" />
          Related Products
        </h3>
        <div className="flex flex-col gap-2">
          {promotions.map((promotion) => (
            <SocialPromotionCard
              key={promotion.id}
              promotion={promotion}
              spot="reel"
              onHidden={() => onHidden(promotion.id)}
              onReported={() => onReported(promotion.id)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
