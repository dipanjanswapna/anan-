"use client";

import Link from "next/link";
import { useState } from "react";
import { BadgeCheck } from "lucide-react";
import { formatPaisa, type FeedPost } from "./social-format";

export type { FeedPost, PostComment } from "./social-format";
export { compactNumber, contentTypeLabel, formatPaisa, postMedia, timeAgo } from "./social-format";

export function Avatar({ src, name, size = 36, ring = false }: { src?: string | null; name: string; size?: number; ring?: boolean }) {
  const [failed, setFailed] = useState(false);
  const initial = name.trim().charAt(0).toUpperCase() || "A";
  return (
    <span
      className={`relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-brand-600 to-brand-800 font-black text-white ${ring ? "ring-2 ring-white" : ""}`}
      style={{ width: size, height: size, fontSize: Math.max(11, size / 2.8) }}
    >
      {src && !failed ? (
        <img src={src} alt="" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      ) : (
        <span aria-hidden>{initial}</span>
      )}
    </span>
  );
}

export function CreatorLine({ handle, displayName, avatarUrl, subtitle, verified = false }: { handle: string; displayName: string; avatarUrl?: string | null; subtitle?: string; verified?: boolean }) {
  return (
    <Link href={`/social/creators/${encodeURIComponent(handle)}`} className="flex min-w-0 items-center gap-2.5">
      <Avatar src={avatarUrl} name={displayName} size={34} />
      <span className="min-w-0 leading-tight">
        <span className="flex items-center gap-1 text-[13px] font-extrabold text-[#282C3F]">
          <span className="truncate">{displayName}</span>
          {verified ? <BadgeCheck size={13} className="shrink-0 text-brand-600" aria-label="Verified ANAN creator" /> : null}
        </span>
        <span className="block truncate text-[11px] text-[#94969F]">{subtitle ?? `@${handle}`}</span>
      </span>
    </Link>
  );
}

export function ProductChips({ products, postId }: { products: FeedPost["products"]; postId?: string }) {
  if (!products.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {products.map(({ product }) => (
        <Link
          key={product.id}
          href={`/products/${encodeURIComponent(product.slug)}${postId ? `?social=${encodeURIComponent(postId)}&product=${encodeURIComponent(product.id)}` : ""}`}
          onClick={() => {
            if (postId) fetch(`/api/social/posts/${encodeURIComponent(postId)}/products/${encodeURIComponent(product.id)}/click`, { method: "POST" }).catch(() => undefined);
          }}
          className="inline-flex items-center gap-1 rounded-[4px] bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700 ring-1 ring-brand-100 transition hover:bg-brand-100"
        >
          <span className="max-w-[140px] truncate">{product.nameEn}</span>
          <span className="text-[#E6325C]">· {formatPaisa(product.pricePaisa)}</span>
          {typeof product.stockOnHand === "number" && product.stockOnHand <= 0 ? <span className="text-[9px] uppercase text-[#94969F]">Out</span> : null}
        </Link>
      ))}
    </div>
  );
}
