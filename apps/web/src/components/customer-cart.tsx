"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Heart,
  ImageOff,
  LoaderCircle,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
} from "lucide-react";
import { CART_UPDATED_EVENT } from "@/lib/product-actions";
import { toast } from "@/components/toast";
import { formatTaka } from "@/lib/format";
import { paymentSummary, type CommercePolicy } from "@/lib/commerce-policy";
import { deliveryGrossPaisa, sellerDeliveryLabel } from "@/lib/delivery-summary";

type CartItem = {
  id: string;
  quantity: number;
  available: boolean;
  maxQuantity: number;
  /** Selected colour/size; null for a product without variants. */
  variant: { id: string; colorName: string; size: string; sku: string } | null;
  product: {
    id: string;
    nameEn: string;
    nameBn: string | null;
    slug: string;
    pricePaisa: string;
    compareAtPricePaisa: string | null;
    stockOnHand: number;
    freeDelivery?: boolean;
    image: { url: string | null; altText: string } | null;
    seller: { storeName: string };
  };
};
type CartData = { items: CartItem[]; subtotalPaisa: string; itemCount: number };
type Address = {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  division: string;
  district: string;
  upazila: string;
  area: string;
  addressLine: string;
  postalCode: string | null;
  isDefault: boolean;
};
type CartQuote = {
  quote: {
    subtotalPaisa: string;
    discountPaisa: string;
    totalPaisa: string;
    discounts: { campaignId: string; code: string | null; label: string; amountPaisa: string; phase: string }[];
  };
  delivery: {
    totalPaisa: string;
    grossFeePaisa?: string;
    shippingDiscountPaisa?: string;
    minDays: number;
    maxDays: number;
    sellers: {
      sellerId: string;
      storeName: string;
      deliveryFeePaisa: string;
      grossFeePaisa?: string;
      shippingDiscountPaisa?: string;
      subsidy?: { source: string; amountPaisa: string } | null;
      freeShippingApplied: boolean;
    }[];
  };
};

export function CustomerCart() {
  const [cart, setCart] = useState<CartData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  // Live delivery estimate: the same `/checkout/quote` endpoint the checkout
  // uses, so the cart never shows an amount the order will not charge.
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState("");
  const [cartQuote, setCartQuote] = useState<CartQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const quoteSeq = useRef(0);

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/account/me/cart", { cache: "no-store" });
      if (response.status === 401) {
        window.location.assign("/login?next=/cart");
        return;
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to load your cart.");
      setCart(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load your cart.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/account/me/addresses", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json().catch(() => ({}));
        const list = (data.addresses ?? []) as Address[];
        setAddresses(list);
        setAddressId(list.find((address) => address.isDefault)?.id ?? list[0]?.id ?? "");
      } catch {
        // The cart still works without an address; delivery stays at checkout.
      }
    })();
  }, []);

  useEffect(() => {
    const hasItems = (cart?.items.length ?? 0) > 0;
    if (!hasItems || !addressId) {
      setCartQuote(null);
      setQuoteLoading(false);
      setQuoteError("");
      return;
    }
    const requestId = ++quoteSeq.current;
    setQuoteLoading(true);
    setQuoteError("");
    void (async () => {
      try {
        const response = await fetch("/api/account/me/checkout/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ addressId }),
        });
        const payload = (await response.json().catch(() => ({}))) as CartQuote & { message?: string };
        if (requestId !== quoteSeq.current) return;
        if (!response.ok) throw new Error(payload.message || "Unable to calculate delivery charges. Please try again.");
        setCartQuote(payload);
      } catch (cause) {
        if (requestId !== quoteSeq.current) return;
        setCartQuote(null);
        setQuoteError(cause instanceof Error ? cause.message : "Unable to calculate delivery charges. Please try again.");
      } finally {
        if (requestId === quoteSeq.current) setQuoteLoading(false);
      }
    })();
  }, [cart, addressId]);

  const [commerce, setCommerce] = useState<CommercePolicy | null>(null);
  useEffect(() => {
    void fetch("/api/platform/commerce-policy")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data) setCommerce(data as CommercePolicy); })
      .catch(() => undefined);
  }, []);
  const paymentText = paymentSummary(commerce);

  async function updateQuantity(productId: string, variantId: string | null, quantity: number) {
    setBusy(productId);
    setError("");
    try {
      const response = await fetch(`/api/account/me/cart/items/${encodeURIComponent(productId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quantity, ...(variantId ? { variantId } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Unable to update this quantity.");
      await load();
      window.dispatchEvent(new Event(CART_UPDATED_EVENT));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update this quantity.");
    } finally {
      setBusy(null);
    }
  }

  async function removeItem(productId: string, variantId: string | null, name: string) {
    setBusy(productId);
    setError("");
    try {
      const query = variantId ? `?variantId=${encodeURIComponent(variantId)}` : "";
      const response = await fetch(`/api/account/me/cart/items/${encodeURIComponent(productId)}${query}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Unable to remove this item.");
      await load();
      toast("Removed from cart");
      window.dispatchEvent(new Event(CART_UPDATED_EVENT));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to remove this item.");
    } finally {
      setBusy(null);
    }
  }

  async function moveToWishlist(productId: string, variantId: string | null, name: string) {
    setBusy(productId);
    setError("");
    try {
      const saved = await fetch(`/api/account/me/wishlist/${encodeURIComponent(productId)}`, { method: "POST" });
      const savedData = await saved.json().catch(() => ({}));
      if (!saved.ok) throw new Error(savedData.message || "Unable to save this product.");
      const query = variantId ? `?variantId=${encodeURIComponent(variantId)}` : "";
      const removed = await fetch(`/api/account/me/cart/items/${encodeURIComponent(productId)}${query}`, { method: "DELETE" });
      if (!removed.ok) throw new Error("Saved to your wishlist, but we could not remove it from the cart.");
      await load();
      toast("Moved to wishlist");
      window.dispatchEvent(new Event(CART_UPDATED_EVENT));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to move this product.");
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <div className="container-shell max-w-6xl py-10">
        <div className="h-8 w-52 animate-pulse rounded-[4px] bg-[#F5F5F6]" />
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-3">
            {[0, 1, 2].map((index) => (
              <div key={index} className="h-32 animate-pulse rounded-[4px] bg-[#F5F5F6]" />
            ))}
          </div>
          <div className="h-72 animate-pulse rounded-[4px] bg-[#F5F5F6]" />
        </div>
        <p className="sr-only" role="status">Loading your cart</p>
      </div>
    );
  }

  const items = cart?.items ?? [];
  const subtotal = cartQuote?.quote.subtotalPaisa ?? cart?.subtotalPaisa ?? "0";
  const quoteDelivery = cartQuote?.delivery ?? null;
  const deliveryGross = quoteDelivery ? deliveryGrossPaisa(quoteDelivery) : 0n;
  const discount = cartQuote?.quote.discountPaisa ?? "0";
  const payable = cartQuote?.quote.totalPaisa ?? subtotal;
  const hasIssue = items.some((item) => !item.available);

  return (
    <div className="container-shell max-w-6xl py-7 sm:py-11">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#C21847]">Your shopping bag</p>
          <h1 className="mt-1.5 text-[28px] font-extrabold tracking-[-1px] text-[#282C3F] sm:text-[34px]">
            Cart {cart?.itemCount ? <span className="text-[#5F636E]">({cart.itemCount})</span> : null}
          </h1>
          <p className="mt-1 text-[12.5px] text-[#535766]">
            {items.length ? "Review quantities before checking out — stock is revalidated when you order." : "Your saved picks will appear here."}
          </p>
        </div>
        <Link href="/products" className="text-[11.5px] font-bold text-[#C21847] hover:underline">
          Continue shopping →
        </Link>
      </header>

      {error ? <p role="alert" className="mt-5 rounded-[4px] border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">{error}</p> : null}

      {!items.length ? (
        <div className="mt-7 rounded-[4px] border border-[#EAEAEC] bg-white px-6 py-14 text-center sm:py-20">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-[4px] bg-[#FFF0F4] text-[#C21847]">
            <ShoppingBag size={28} aria-hidden />
          </span>
          <h2 className="mt-5 text-xl font-extrabold text-[#282C3F]">Your cart is empty</h2>
          <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-6 text-[#535766]">
            Explore the catalogue, save what you love and come back when you are ready.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <Link href="/products" className="inline-flex h-11 items-center gap-2 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-5 text-xs font-extrabold text-white hover:bg-[#E6325C]">
              Explore products <ArrowRight size={15} aria-hidden />
            </Link>
            <Link href="/wishlist" className="inline-flex h-11 items-center gap-2 rounded-full border border-[#EAEAEC] bg-white px-5 text-xs font-bold text-[#4b3a60] hover:border-[#FF89A9]">
              <Heart size={14} aria-hidden /> View wishlist
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-7">
          <div className="min-w-0 space-y-3">
            {items.map((item) => (
              <article key={item.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-3 sm:p-4">
                <div className="flex gap-3 sm:gap-4">
                  <Link
                    href={`/products/${encodeURIComponent(item.product.slug)}`}
                    className="relative h-[92px] w-[78px] shrink-0 overflow-hidden rounded-[4px] bg-[#F5F5F6] sm:h-[112px] sm:w-[94px]"
                  >
                    {item.product.image?.url ? (
                      <img
                        src={item.product.image.url}
                        alt={item.product.image.altText || item.product.nameEn}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-[#BFC0C6]">
                        <ImageOff size={20} aria-hidden />
                      </span>
                    )}
                  </Link>

                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/products/${encodeURIComponent(item.product.slug)}`}
                          className="line-clamp-2 text-[12.5px] font-bold leading-5 text-[#282C3F] hover:text-[#C21847] sm:text-[13.5px]"
                        >
                          {item.product.nameEn}
                        </Link>
                        {item.product.nameBn ? <p className="mt-0.5 line-clamp-1 text-[10.5px] text-[#5F636E]">{item.product.nameBn}</p> : null}
                        {item.variant ? (
                          <p className="mt-1 text-[10.5px] font-semibold text-[#535766]">
                            {item.variant.colorName} · Size {item.variant.size} · SKU {item.variant.sku}
                          </p>
                        ) : null}
                        {item.product.freeDelivery ? <p className="mt-1 inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">FREE DELIVERY</p> : null}
                        <p className="mt-1 text-[10.5px] text-[#5F636E]">Sold by {item.product.seller.storeName}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeItem(item.product.id, item.variant?.id ?? null, item.product.nameEn)}
                        disabled={busy === item.product.id}
                        aria-label={`Remove ${item.product.nameEn} from cart`}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-[4px] text-[#5F636E] transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                      >
                        <Trash2 size={15} aria-hidden />
                      </button>
                    </div>

                    <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-2">
                      <div>
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-[14px] font-extrabold text-[#282C3F]">{formatTaka(item.product.pricePaisa)}</span>
                          {item.product.compareAtPricePaisa ? (
                            <span className="text-[11px] text-[#5F636E] line-through">{formatTaka(item.product.compareAtPricePaisa)}</span>
                          ) : null}
                        </div>
                        <p className={`mt-0.5 text-[10px] font-semibold ${item.available ? "text-emerald-700" : "text-rose-600"}`}>
                          {item.available
                            ? `${item.maxQuantity} in stock`
                            : `Only ${item.maxQuantity} available — reduce quantity to checkout`}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex h-9 items-center gap-0.5 rounded-[4px] border border-[#EAEAEC] px-0.5">
                          <button
                            type="button"
                            onClick={() => void updateQuantity(item.product.id, item.variant?.id ?? null, item.quantity - 1)}
                            disabled={item.quantity <= 1 || busy === item.product.id}
                            aria-label={`Decrease quantity of ${item.product.nameEn}`}
                            className="grid h-8 w-7 place-items-center rounded-[4px] text-[#535766] hover:bg-[#FFF0F4] disabled:opacity-30"
                          >
                            <Minus size={12} aria-hidden />
                          </button>
                          <span aria-live="polite" className="min-w-6 text-center text-[12px] font-extrabold text-[#282C3F]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => void updateQuantity(item.product.id, item.variant?.id ?? null, item.quantity + 1)}
                            disabled={item.quantity >= Math.min(item.maxQuantity, 99) || busy === item.product.id}
                            aria-label={`Increase quantity of ${item.product.nameEn}`}
                            className="grid h-8 w-7 place-items-center rounded-[4px] text-[#535766] hover:bg-[#FFF0F4] disabled:opacity-30"
                          >
                            <Plus size={12} aria-hidden />
                          </button>
                        </div>
                        <span className="min-w-[70px] text-right text-[13px] font-extrabold text-[#282C3F]">
                          {busy === item.product.id ? (
                            <LoaderCircle size={14} className="ml-auto animate-spin text-[#C21847]" aria-label="Updating" />
                          ) : (
                            formatTaka(BigInt(item.product.pricePaisa) * BigInt(item.quantity))
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EAEAEC] pt-2.5">
                  <button
                    type="button"
                    onClick={() => void moveToWishlist(item.product.id, item.variant?.id ?? null, item.product.nameEn)}
                    disabled={busy === item.product.id}
                    className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-[#535766] transition hover:text-[#C21847] disabled:opacity-40"
                  >
                    <Heart size={12} aria-hidden /> Move to wishlist
                  </button>
                  <Link href={`/products/${encodeURIComponent(item.product.slug)}`} className="text-[10.5px] font-bold text-[#5F636E] hover:text-[#C21847]">
                    View product
                  </Link>
                </div>
              </article>
            ))}

            <div className="grid gap-2.5 rounded-[4px] border border-[#EAEAEC] bg-[#FAFBFC] p-4 sm:grid-cols-2">
              <p className="flex items-center gap-2 text-[11px] font-semibold text-[#535766]">
                <Truck size={14} className="text-[#C21847]" aria-hidden /> {paymentText}
              </p>
              <p className="flex items-center gap-2 text-[11px] font-semibold text-[#535766]">
                <ShieldCheck size={14} className="text-[#C21847]" aria-hidden /> Stock revalidated at checkout
              </p>
            </div>
          </div>

          <aside className="lg:sticky lg:top-[150px]">
            <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Order summary</h2>
              {addresses.length > 0 ? (
                <label className="mt-3 block text-[10.5px] font-bold uppercase tracking-[.08em] text-[#5F636E]">
                  <span className="flex items-center gap-1.5"><MapPin size={12} className="text-[#C21847]" aria-hidden /> Deliver to</span>
                  <select
                    aria-label="Delivery address"
                    value={addressId}
                    onChange={(event) => setAddressId(event.target.value)}
                    className="mt-1.5 h-10 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-2.5 text-[12px] font-semibold normal-case tracking-normal text-[#282C3F] outline-none focus:border-[#FF3F6C]"
                  >
                    {addresses.map((address) => (
                      <option key={address.id} value={address.id}>
                        {address.label ? `${address.label} · ` : ""}{address.recipientName}, {address.area || address.upazila || address.district}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="mt-3 rounded-[4px] bg-[#FAFBFC] px-3 py-2 text-[10.5px] leading-5 text-[#535766]">
                  <Link href="/account?section=addresses" className="font-bold text-[#C21847] underline">
                    Add a delivery address
                  </Link>{" "}
                  to see the exact delivery charge here.
                </p>
              )}
              <dl className="mt-4 space-y-2.5 text-[12px]">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[#535766]">Subtotal · {cart?.itemCount} item{(cart?.itemCount ?? 0) === 1 ? "" : "s"}</dt>
                  <dd className="font-bold text-[#282C3F]">{formatTaka(subtotal)}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[#535766]">Discounts</dt>
                  <dd className="font-semibold text-[#535766]">
                    {cartQuote ? (discount !== "0" ? `−${formatTaka(discount)}` : "None applied") : "Applied at checkout"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[#535766]">Delivery charge{quoteDelivery && deliveryGross > 0n ? " (before offers)" : ""}</dt>
                  <dd className="font-semibold text-[#535766]">
                    {quoteLoading && !quoteDelivery
                      ? "Calculating…"
                      : quoteDelivery
                        ? deliveryGross === 0n
                          ? "Free"
                          : formatTaka(deliveryGross.toString())
                        : addresses.length === 0
                          ? "At checkout"
                          : "—"}
                  </dd>
                </div>
                {quoteDelivery?.shippingDiscountPaisa && quoteDelivery.shippingDiscountPaisa !== "0" ? (
                  <div className="flex items-center justify-between gap-3 pl-2 text-[10.5px]">
                    <dt className="text-[#5F636E]">Free delivery discount</dt>
                    <dd className="font-bold text-[#0b6b56]">−{formatTaka(quoteDelivery.shippingDiscountPaisa)}</dd>
                  </div>
                ) : null}
                {quoteDelivery?.shippingDiscountPaisa && quoteDelivery.shippingDiscountPaisa !== "0" ? (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#535766]">Delivery fee</dt>
                    <dd className="font-semibold text-[#535766]">{quoteDelivery.totalPaisa === "0" ? "Free" : formatTaka(quoteDelivery.totalPaisa)}</dd>
                  </div>
                ) : null}
                {quoteDelivery?.sellers.map((seller) => {
                  const label = sellerDeliveryLabel(seller);
                  const sellerGross = deliveryGrossPaisa(seller);
                  return (
                    <div key={seller.sellerId} className="flex items-center justify-between gap-3 pl-2 text-[10.5px]">
                      <dt className="text-[#5F636E]">
                        {seller.storeName}
                        {seller.subsidy ? ` · ${seller.subsidy.source === "PRODUCT" ? "Product offer" : seller.subsidy.source === "COUPON" ? "Coupon offer" : "Free over minimum order"}` : ""}
                      </dt>
                      <dd className="text-[#535766]">
                        {label === "Free delivery"
                          ? "Free delivery"
                          : seller.shippingDiscountPaisa && seller.shippingDiscountPaisa !== "0"
                            ? `${formatTaka(sellerGross.toString())} → ${formatTaka(label)}`
                            : formatTaka(label)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {quoteError ? <p role="alert" className="mt-3 rounded-[4px] bg-rose-50 px-3 py-2 text-[10.5px] font-semibold leading-4 text-rose-700">{quoteError}</p> : null}
              {quoteDelivery ? (
                <p className="mt-3 text-[10px] leading-4 text-[#5F636E]">
                  Delivery in {quoteDelivery.minDays}–{quoteDelivery.maxDays} days. The server re-prices the cart, offers and delivery when you place the order.
                </p>
              ) : null}
              <div className="mt-4 flex items-baseline justify-between border-t border-[#EAEAEC] pt-4">
                <span className="text-[13px] font-extrabold text-[#282C3F]">Total so far</span>
                <span className="text-xl font-black tracking-tight text-[#282C3F]">{formatTaka(payable)}</span>
              </div>
              {hasIssue ? (
                <p className="mt-3 rounded-[4px] bg-rose-50 px-3 py-2 text-[10.5px] font-semibold leading-4 text-rose-700">
                  Some quantities exceed current stock. Update them before checkout.
                </p>
              ) : null}
              <Link
                href={`/checkout${addressId ? `?address=${encodeURIComponent(addressId)}` : ""}`}
                aria-disabled={hasIssue}
                onClick={(event) => {
                  if (hasIssue) event.preventDefault();
                }}
                className={`mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-[4px] text-[13px] font-extrabold text-white transition ${
                  hasIssue ? "cursor-not-allowed bg-[#EAEAEC]" : "bg-[#D61C4E] hover:bg-[#C21847] hover:bg-[#E6325C]"
                }`}
              >
                Proceed to checkout <ArrowRight size={15} aria-hidden />
              </Link>
              <p className="mt-3 text-center text-[10px] leading-4 text-[#5F636E]">
                {paymentText} Delivery charges are confirmed before you place the order.
              </p>
            </div>
            <div className="mt-3 rounded-[4px] bg-[#FAFBFC] p-4">
              <p className="text-[11px] font-extrabold text-[#282C3F]">Need help with an order?</p>
              <p className="mt-1 text-[10.5px] leading-5 text-[#535766]">
                Visit the <Link href="/help" className="font-bold underline decoration-[#FFD3E0] underline-offset-2">help centre</Link> for delivery, COD and return answers.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
