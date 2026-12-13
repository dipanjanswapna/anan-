"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Heart, MessageCircle, Minus, Plus, ShoppingBag } from "lucide-react";
import { useEffect, useState } from "react";
import { formatTaka } from "@/lib/format";
import { useProductActions } from "@/lib/product-actions";
import { paymentSummary, type CommercePolicy } from "@/lib/commerce-policy";

export function ProductPurchaseActions({
  productId,
  slug,
  stockOnHand,
  pricePaisa,
  variantId = null,
  variantLabel = null,
  preOrderLocked = false,
}: {
  productId: string;
  slug: string;
  stockOnHand: number;
  pricePaisa: string;
  /** Selected colour/size variant; sent with every add-to-cart request. */
  variantId?: string | null;
  variantLabel?: string | null;
  /** The listing is in pre-order, so Add to Bag and Buy now are not offered. */
  preOrderLocked?: boolean;
}) {
  const router = useRouter();
  const [quantity, setQuantity] = useState(1);
  const [buying, setBuying] = useState(false);
  const max = Math.max(1, Math.min(stockOnHand, 99));
  const outOfStock = stockOnHand < 1;
  const href = `/products/${encodeURIComponent(slug)}`;
  const { busy, saved, status, addToCart, toggleWishlist } = useProductActions(productId, href, variantId);
  const total = formatTaka(BigInt(pricePaisa) * BigInt(quantity));
  const [commerce, setCommerce] = useState<CommercePolicy | null>(null);
  useEffect(() => {
    void fetch("/api/platform/commerce-policy")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data) setCommerce(data as CommercePolicy); })
      .catch(() => undefined);
  }, []);
  const paymentText = commerce
    ? paymentSummary(commerce)
    : "Payment options are confirmed at checkout";

  async function buyNow() {
    if (buying || outOfStock) return;
    setBuying(true);
    const added = await addToCart(quantity);
    if (added) router.push("/checkout");
    setBuying(false);
  }

  if (preOrderLocked) {
    return (
      <div className="mt-5 rounded border border-[#282C3F] bg-[#FCFBFE] p-3">
        <p className="text-[11.5px] leading-5 text-[#535766]">
          This listing sells as a pre-order. Reserve it above; the normal bag and Buy now are closed until the pre-order ends.
        </p>
        <a href="#preorder" className="mt-2 inline-flex h-10 items-center justify-center rounded bg-[#282C3F] px-4 text-[11px] font-bold uppercase tracking-[.06em] text-white">
          Go to pre-order
        </a>
      </div>
    );
  }

  return (
    <>
      <div className="mt-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-12 items-center gap-1 rounded border border-[#D4D5D9] bg-white px-1">
            <button
              type="button"
              onClick={() => setQuantity((value) => Math.max(1, value - 1))}
              disabled={quantity <= 1}
              aria-label="Decrease quantity"
              className="grid h-9 w-9 place-items-center rounded text-[#535766] transition hover:bg-[#F5F5F6] disabled:opacity-30"
            >
              <Minus size={14} aria-hidden />
            </button>
            <span aria-live="polite" className="min-w-7 text-center text-sm font-bold text-[#282C3F]">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((value) => Math.min(max, value + 1))}
              disabled={quantity >= max}
              aria-label="Increase quantity"
              className="grid h-9 w-9 place-items-center rounded text-[#535766] transition hover:bg-[#F5F5F6] disabled:opacity-30"
            >
              <Plus size={14} aria-hidden />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void addToCart(quantity)}
            disabled={outOfStock || busy !== null}
            className="cta-primary h-12 min-w-[160px] flex-1 whitespace-nowrap sm:flex-[1.4]"
          >
            <ShoppingBag size={17} aria-hidden />
            {busy === "cart" ? "Adding…" : outOfStock ? "Out of stock" : "Add to Bag"}
          </button>

          <button
            type="button"
            onClick={() => void toggleWishlist()}
            disabled={busy !== null}
            aria-pressed={saved}
            aria-label={saved ? "Remove from wishlist" : "Save to wishlist"}
            className="cta-outline h-12 gap-1.5 whitespace-nowrap px-4"
          >
            <Heart size={15} fill={saved ? "currentColor" : "none"} className={saved ? "text-[#C21847]" : ""} aria-hidden />
            <span className="hidden sm:inline">{saved ? "Wishlisted" : "Wishlist"}</span>
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void buyNow()}
            disabled={outOfStock || busy !== null || buying}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded bg-[#282C3F] px-5 text-[11px] font-bold uppercase tracking-[.08em] text-white transition hover:bg-[#14161f] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {buying ? "Opening…" : "Buy now"}
          </button>
          <Link
            href={`/chat?product=${encodeURIComponent(productId)}`}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded border border-[#D4D5D9] px-4 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:border-[#FF3F6C] hover:text-[#C21847]"
          >
            <MessageCircle size={14} aria-hidden /> Chat with Seller
          </Link>
          <p aria-live="polite" className="min-h-[16px] text-[11px] font-semibold text-[#03A685]">
            {status ||
              (outOfStock
                ? variantLabel
                  ? `${variantLabel} is out of stock — choose another option.`
                  : "Out of stock"
                : variantLabel
                  ? `${variantLabel} · cash on delivery available`
                  : paymentText)}
          </p>
        </div>
        {buying ? (
          <p className="sr-only" aria-live="assertive">
            Adding this product and opening checkout.
          </p>
        ) : null}
      </div>

      {/* Mobile sticky action bar: wishlist on the left, Add to Bag on the right. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#EAEAEC] bg-white px-3 pb-[calc(8px+env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_16px_rgba(40,44,63,.06)] lg:hidden">
        <div className="mx-auto flex max-w-3xl items-stretch gap-2">
          <button
            type="button"
            onClick={() => void toggleWishlist()}
            disabled={busy !== null}
            aria-pressed={saved}
            className={`inline-flex h-12 w-[30%] max-w-[130px] flex-col items-center justify-center gap-0.5 rounded border text-[9px] font-bold uppercase tracking-[.06em] transition disabled:opacity-50 ${
              saved ? "border-[#FF3F6C] text-[#C21847]" : "border-[#D4D5D9] text-[#282C3F]"
            }`}
          >
            <Heart size={16} fill={saved ? "currentColor" : "none"} aria-hidden />
            {saved ? "Saved" : "Wishlist"}
          </button>
          <button
            type="button"
            onClick={() => void addToCart(quantity)}
            disabled={outOfStock || busy !== null}
            className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded bg-[#D61C4E] hover:bg-[#C21847] text-[12px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[#E6325C] disabled:opacity-45"
          >
            <ShoppingBag size={16} aria-hidden />
            {busy === "cart" ? "Adding…" : outOfStock ? "Out of stock" : `Add to Bag · ${total}`}
          </button>
        </div>
      </div>
    </>
  );
}
