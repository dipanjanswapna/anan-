"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Heart,
  ImageOff,
  LoaderCircle,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
} from "lucide-react";
import { CART_UPDATED_EVENT } from "@/lib/product-actions";
import { toast } from "@/components/toast";
import { discountPercent, formatTaka } from "@/lib/format";
import { paymentSummary, type CommercePolicy } from "@/lib/commerce-policy";
import { deliveryGrossPaisa, sellerDeliveryDetailParts, sellerDeliveryLabel } from "@/lib/delivery-summary";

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
      zone?: string; weightFeePaisa?: string; codFeePaisa?: string; freeRemainingPaisa?: string | null; reason?: string;
      freeShippingApplied: boolean;
    }[];
  };
};

function deliveryOfferLabel(source: string): string {
  if (source === "PRODUCT") return "Product offer";
  if (source === "COUPON") return "Coupon offer";
  return "Free over minimum order";
}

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
      toast(`${name} removed from cart`);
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
      toast(`${name} moved to wishlist`);
      window.dispatchEvent(new Event(CART_UPDATED_EVENT));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to move this product.");
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <div className="container-shell max-w-6xl py-8 sm:py-12" aria-busy="true">
        <div className="commerce-panel p-5 sm:p-6">
          <div className="commerce-skeleton h-3 w-28" />
          <div className="commerce-skeleton mt-4 h-8 w-52" />
          <div className="commerce-skeleton mt-3 h-3 w-72 max-w-full" />
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-3.5">
            {[0, 1, 2].map((index) => (
              <div key={index} className="commerce-panel flex gap-4 p-4 sm:p-5">
                <div className="commerce-skeleton h-[112px] w-[92px] shrink-0" />
                <div className="flex-1 space-y-3 py-1">
                  <div className="commerce-skeleton h-4 w-2/3" />
                  <div className="commerce-skeleton h-3 w-1/3" />
                  <div className="commerce-skeleton mt-6 h-8 w-40" />
                </div>
              </div>
            ))}
          </div>
          <div className="commerce-panel space-y-3 p-5">
            <div className="commerce-skeleton h-5 w-36" />
            <div className="commerce-skeleton h-20 w-full" />
            <div className="commerce-skeleton h-3 w-full" />
            <div className="commerce-skeleton h-3 w-4/5" />
            <div className="commerce-skeleton mt-4 h-16 w-full" />
            <div className="commerce-skeleton h-12 w-full" />
          </div>
        </div>
        <p className="sr-only" role="status">Loading your cart</p>
      </div>
    );
  }

  const items = cart?.items ?? [];
  const subtotal = cartQuote?.quote.subtotalPaisa ?? cart?.subtotalPaisa ?? "0";
  const quoteDelivery = cartQuote?.delivery ?? null;
  const deliveryGross = quoteDelivery ? deliveryGrossPaisa(quoteDelivery) : 0n;
  const deliveryDiscount = quoteDelivery?.shippingDiscountPaisa && quoteDelivery.shippingDiscountPaisa !== "0" ? quoteDelivery.shippingDiscountPaisa : null;
  const freeDeliveryApplied = Boolean(quoteDelivery && (deliveryDiscount || (deliveryGross > 0n && quoteDelivery.totalPaisa === "0")));
  const discount = cartQuote?.quote.discountPaisa ?? "0";
  const payable = cartQuote?.quote.totalPaisa ?? subtotal;
  const hasIssue = items.some((item) => !item.available);
  const selectedAddress = addresses.find((address) => address.id === addressId) ?? null;
  const liveLabel = quoteLoading
    ? "Updating estimate"
    : cartQuote
      ? "Live estimate"
      : addresses.length === 0
        ? "Address needed"
        : "Delivery estimate";

  return (
    <div className="container-shell max-w-6xl py-6 sm:py-10">
      <header className="commerce-panel relative overflow-hidden p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-14 -top-20 h-48 w-48 rounded-full bg-[#FFE1E9] opacity-70 blur-3xl" aria-hidden />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF0F4] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.16em] text-[#C21847]">
              <ShoppingBag size={12} aria-hidden /> Your shopping bag
            </p>
            <h1 className="mt-2.5 text-[28px] font-extrabold tracking-[-.03em] text-[#282C3F] sm:text-[34px]">
              Cart {cart?.itemCount ? <span className="font-bold text-[#8A8FA3]">({cart.itemCount})</span> : null}
            </h1>
            <p className="mt-1.5 max-w-xl text-[12.5px] leading-5 text-[#535766]">
              {items.length ? "Review quantities before checking out — stock is revalidated when you order." : "Your saved picks will appear here."}
            </p>
          </div>
          <Link href="/products" className="commerce-btn-quiet h-10 px-4 text-[11.5px] font-bold">
            Continue shopping <ArrowRight size={14} aria-hidden />
          </Link>
        </div>
      </header>

      {error ? (
        <p role="alert" className="commerce-rise mt-5 rounded-[10px] border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] font-semibold text-rose-700">
          {error}
        </p>
      ) : null}

      {!items.length ? (
        <div className="commerce-panel mt-6 px-6 py-14 text-center sm:py-20">
          <span className="mx-auto grid h-[72px] w-[72px] place-items-center rounded-[18px] bg-gradient-to-br from-[#FFF0F4] to-[#FFE1E9] text-[#C21847] shadow-[0_10px_24px_-18px_rgba(194,24,71,.6)]">
            <ShoppingBag size={30} aria-hidden />
          </span>
          <h2 className="mt-5 text-[20px] font-extrabold tracking-[-.02em] text-[#282C3F]">Your cart is empty</h2>
          <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-6 text-[#535766]">
            Explore the catalogue, save what you love and come back when you are ready.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <Link href="/products" className="commerce-btn-primary h-11 px-5 text-xs font-extrabold">
              Explore products <ArrowRight size={15} aria-hidden />
            </Link>
            <Link href="/wishlist" className="commerce-btn-quiet h-11 px-5 text-xs font-bold">
              <Heart size={14} aria-hidden /> View wishlist
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-7">
          <div className="min-w-0 space-y-3.5">
            {items.map((item, index) => {
              const itemBusy = busy === item.product.id;
              const discountPct = discountPercent(item.product.pricePaisa, item.product.compareAtPricePaisa);
              const saving = item.product.compareAtPricePaisa
                ? BigInt(item.product.compareAtPricePaisa) - BigInt(item.product.pricePaisa)
                : 0n;
              return (
                <article
                  key={item.id}
                  className="commerce-panel commerce-card-interactive commerce-rise p-3.5 sm:p-5"
                  style={{ animationDelay: `${Math.min(index, 4) * 45}ms` }}
                >
                  <div className="flex gap-3.5 sm:gap-5">
                    <Link
                      href={`/products/${encodeURIComponent(item.product.slug)}`}
                      className="group relative h-[104px] w-[88px] shrink-0 overflow-hidden rounded-[10px] border border-[#F0EEF2] bg-[#F5F5F6] sm:h-[124px] sm:w-[104px]"
                    >
                      {item.product.image?.url ? (
                        <img
                          src={item.product.image.url}
                          alt={item.product.image.altText || item.product.nameEn}
                          className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-[#BFC0C6]">
                          <ImageOff size={22} aria-hidden />
                        </span>
                      )}
                      {discountPct ? (
                        <span className="absolute left-1.5 top-1.5 rounded-full bg-white/95 px-1.5 py-0.5 text-[9px] font-extrabold text-[#B33E00] shadow-sm">
                          {discountPct}% off
                        </span>
                      ) : null}
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={`/products/${encodeURIComponent(item.product.slug)}`}
                            className="line-clamp-2 text-[13.5px] font-bold leading-5 text-[#282C3F] transition hover:text-[#C21847] sm:text-[15px] sm:leading-6"
                          >
                            {item.product.nameEn}
                          </Link>
                          {item.product.nameBn ? (
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-[#5F636E]">{item.product.nameBn}</p>
                          ) : null}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {item.variant ? (
                              <span className="inline-flex items-center rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-semibold text-[#535766]">
                                {item.variant.colorName} · Size {item.variant.size}
                              </span>
                            ) : null}
                            {item.product.freeDelivery ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[9.5px] font-bold text-emerald-700">
                                <Truck size={10} aria-hidden /> FREE DELIVERY
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1.5 flex items-center gap-1 text-[11px] text-[#5F636E]">
                            <Store size={11} className="shrink-0" aria-hidden /> Sold by{" "}
                            <span className="font-semibold text-[#535766]">{item.product.seller.storeName}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void removeItem(item.product.id, item.variant?.id ?? null, item.product.nameEn)}
                          disabled={itemBusy}
                          aria-label={`Remove ${item.product.nameEn} from cart`}
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#5F636E] transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                        >
                          {itemBusy ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Trash2 size={15} aria-hidden />}
                        </button>
                      </div>

                      <div className="mt-auto flex flex-wrap items-end justify-between gap-3 pt-3">
                        <div>
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="commerce-tabular text-[15px] font-extrabold text-[#282C3F]">
                              {formatTaka(item.product.pricePaisa)}
                            </span>
                            {item.product.compareAtPricePaisa ? (
                              <span className="commerce-tabular text-[11.5px] text-[#8A8FA3] line-through">
                                {formatTaka(item.product.compareAtPricePaisa)}
                              </span>
                            ) : null}
                            {saving > 0n ? (
                              <span className="commerce-tabular text-[10.5px] font-bold text-[#B33E00]">
                                Save {formatTaka(saving)}
                              </span>
                            ) : null}
                          </div>
                          <p className={`mt-1 flex items-center gap-1.5 text-[10.5px] font-semibold ${item.available ? "text-[#0b6b56]" : "text-rose-600"}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${item.available ? "bg-[#03A685]" : "bg-rose-500"}`} aria-hidden />
                            {item.available
                              ? `${item.maxQuantity} in stock`
                              : `Only ${item.maxQuantity} available — reduce quantity to checkout`}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="flex h-10 items-center gap-0.5 rounded-[9px] border border-[#E4E4E9] bg-white p-0.5 shadow-[0_1px_2px_rgba(40,44,63,.04)]">
                            <button
                              type="button"
                              onClick={() => void updateQuantity(item.product.id, item.variant?.id ?? null, item.quantity - 1)}
                              disabled={item.quantity <= 1 || itemBusy}
                              aria-label={`Decrease quantity of ${item.product.nameEn}`}
                              className="grid h-8 w-8 place-items-center rounded-[7px] text-[#535766] transition hover:bg-[#FFF0F4] hover:text-[#C21847] disabled:opacity-30"
                            >
                              <Minus size={13} aria-hidden />
                            </button>
                            <span aria-live="polite" className="commerce-tabular min-w-7 text-center text-[12.5px] font-extrabold text-[#282C3F]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => void updateQuantity(item.product.id, item.variant?.id ?? null, item.quantity + 1)}
                              disabled={item.quantity >= Math.min(item.maxQuantity, 99) || itemBusy}
                              aria-label={`Increase quantity of ${item.product.nameEn}`}
                              className="grid h-8 w-8 place-items-center rounded-[7px] text-[#535766] transition hover:bg-[#FFF0F4] hover:text-[#C21847] disabled:opacity-30"
                            >
                              <Plus size={13} aria-hidden />
                            </button>
                          </div>
                          <span className="commerce-tabular min-w-[74px] text-right text-[15px] font-extrabold text-[#282C3F]">
                            {itemBusy ? (
                              <LoaderCircle size={15} className="ml-auto animate-spin text-[#C21847]" aria-label="Updating" />
                            ) : (
                              formatTaka(BigInt(item.product.pricePaisa) * BigInt(item.quantity))
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F0EEF2] pt-3">
                    <button
                      type="button"
                      onClick={() => void moveToWishlist(item.product.id, item.variant?.id ?? null, item.product.nameEn)}
                      disabled={itemBusy}
                      className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-bold text-[#535766] transition hover:bg-[#FFF0F4] hover:text-[#C21847] disabled:opacity-40"
                    >
                      <Heart size={12} aria-hidden /> Move to wishlist
                    </button>
                    <Link
                      href={`/products/${encodeURIComponent(item.product.slug)}`}
                      className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold text-[#535766] transition hover:text-[#C21847]"
                    >
                      View product <ArrowRight size={12} aria-hidden />
                    </Link>
                  </div>
                </article>
              );
            })}

            <div className="commerce-panel grid gap-2.5 p-4 sm:grid-cols-2">
              <p className="flex items-center gap-2.5 text-[11.5px] font-semibold text-[#535766]">
                <span className="commerce-icon-tile h-8 w-8 rounded-[8px]"><Truck size={14} aria-hidden /></span>
                {paymentText}
              </p>
              <p className="flex items-center gap-2.5 text-[11.5px] font-semibold text-[#535766]">
                <span className="commerce-icon-tile h-8 w-8 rounded-[8px]"><ShieldCheck size={14} aria-hidden /></span>
                Stock revalidated at checkout
              </p>
            </div>
          </div>

          <aside className="space-y-3 lg:sticky lg:top-[150px]">
            <div className="commerce-panel overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-5 pt-5">
                <h2 className="text-[16px] font-extrabold tracking-[-.01em] text-[#282C3F]">Order summary</h2>
                <span
                  aria-live="polite"
                  className={`commerce-chip border ${
                    quoteLoading
                      ? "border-[#EAEAEC] bg-[#FAFAFB] text-[#535766]"
                      : cartQuote
                        ? "border-[#D9F0E7] bg-[#F3FBF6] text-[#0b6b56]"
                        : "border-[#EAEAEC] bg-[#FAFAFB] text-[#535766]"
                  }`}
                >
                  {quoteLoading ? (
                    <LoaderCircle size={10} className="animate-spin" aria-hidden />
                  ) : cartQuote ? (
                    <span className="commerce-live-dot" aria-hidden />
                  ) : (
                    <MapPin size={10} aria-hidden />
                  )}
                  {liveLabel}
                </span>
              </div>

              <div className="px-5 pb-5">
                <div className="commerce-panel-soft mt-3 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="cart-delivery-address" className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.09em] text-[#5F636E]">
                      <MapPin size={12} className="text-[#C21847]" aria-hidden /> Deliver to
                    </label>
                    <Link href="/account?section=addresses" className="text-[10px] font-bold text-[#C21847] hover:underline">
                      Manage
                    </Link>
                  </div>
                  {addresses.length > 0 ? (
                    <>
                      <div className="relative mt-2">
                        <select
                          id="cart-delivery-address"
                          aria-label="Delivery address"
                          value={addressId}
                          onChange={(event) => setAddressId(event.target.value)}
                          className="h-11 w-full appearance-none rounded-[8px] border border-[#D4D5D9] bg-white pl-3 pr-9 text-[12px] font-bold text-[#282C3F] outline-none transition focus:border-[#FF3F6C] focus:ring-4 focus:ring-[#FFF0F4]"
                        >
                          {addresses.map((address) => (
                            <option key={address.id} value={address.id}>
                              {address.label ? `${address.label} · ` : ""}{address.recipientName}, {address.area || address.upazila || address.district}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#535766]" aria-hidden />
                      </div>
                      {selectedAddress ? (
                        <p className="mt-2 truncate text-[10.5px] text-[#5F636E]">
                          {[selectedAddress.area || selectedAddress.upazila, selectedAddress.district, selectedAddress.postalCode].filter(Boolean).join(" · ")}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="mt-2 rounded-[8px] bg-white px-2.5 py-2 text-[11px] leading-5 text-[#535766]">
                      <Link href="/account?section=addresses" className="font-bold text-[#C21847] underline">
                        Add a delivery address
                      </Link>{" "}
                      to see the exact delivery charge here.
                    </p>
                  )}
                </div>

                <dl className="mt-4 space-y-2.5 text-[12.5px]">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#535766]">Subtotal · {cart?.itemCount} item{(cart?.itemCount ?? 0) === 1 ? "" : "s"}</dt>
                    <dd className="commerce-tabular font-bold text-[#282C3F]">{formatTaka(subtotal)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#535766]">Discounts</dt>
                    <dd className={`commerce-tabular font-semibold ${discount !== "0" ? "text-[#0b6b56]" : "text-[#535766]"}`}>
                      {cartQuote ? (discount !== "0" ? `−${formatTaka(discount)}` : "None applied") : "Applied at checkout"}
                    </dd>
                  </div>
                </dl>

                <div className="commerce-panel-soft mt-3 p-3">
                  <div className="flex items-center justify-between gap-3 text-[12.5px]">
                    <dt className="text-[#535766]">Delivery charge{quoteDelivery && deliveryGross > 0n ? " (before offers)" : ""}</dt>
                    <dd className="commerce-tabular font-semibold text-[#535766]">
                      {quoteLoading && !quoteDelivery ? (
                        <span className="commerce-skeleton inline-block h-4 w-14 align-middle" aria-label="Calculating delivery charge" />
                      ) : quoteDelivery ? (
                        deliveryGross === 0n ? "Free" : formatTaka(deliveryGross.toString())
                      ) : addresses.length === 0 ? (
                        "At checkout"
                      ) : (
                        "—"
                      )}
                    </dd>
                  </div>
                  {deliveryDiscount ? (
                    <div className="mt-2 flex items-center justify-between gap-3 pl-2 text-[11px]">
                      <dt className="text-[#5F636E]">Free delivery discount</dt>
                      <dd className="commerce-tabular font-bold text-[#0b6b56]">−{formatTaka(deliveryDiscount)}</dd>
                    </div>
                  ) : null}
                  {deliveryDiscount ? (
                    <div className="mt-2 flex items-center justify-between gap-3 text-[12px]">
                      <dt className="font-semibold text-[#282C3F]">Delivery fee</dt>
                      <dd className="commerce-tabular font-bold text-[#282C3F]">{quoteDelivery?.totalPaisa === "0" ? "Free" : formatTaka(quoteDelivery?.totalPaisa ?? "0")}</dd>
                    </div>
                  ) : null}
                  {quoteLoading && quoteDelivery ? (
                    <p className="mt-2 flex items-center gap-1.5 text-[10px] font-semibold text-[#5F636E]">
                      <LoaderCircle size={10} className="animate-spin" aria-hidden /> Recalculating for the new address…
                    </p>
                  ) : null}
                  {quoteDelivery?.sellers.map((seller) => {
                    const label = sellerDeliveryLabel(seller);
                    const sellerGross = deliveryGrossPaisa(seller);
                    return (
                      <div key={seller.sellerId} className="mt-2 flex items-start justify-between gap-3 pl-2 text-[10.5px] leading-4">
                        <dt className="min-w-0 text-[#5F636E]">
                          <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-[#D4D5D9] align-middle" aria-hidden />
                          {seller.storeName}
                          {sellerDeliveryDetailParts(seller).length ? ` · ${sellerDeliveryDetailParts(seller).join(" · ")}` : seller.subsidy ? ` · ${deliveryOfferLabel(seller.subsidy.source)}` : ""}
                          <span className="block text-[9.5px] text-[#94969F]">
                            {seller.freeRemainingPaisa ? `Add ${formatTaka(seller.freeRemainingPaisa)} more from this store for free delivery` : "Charged per seller parcel"}
                          </span>
                        </dt>
                        <dd className="commerce-tabular shrink-0 text-right text-[#535766]">
                          {label === "Free delivery"
                            ? "Free delivery"
                            : seller.shippingDiscountPaisa && seller.shippingDiscountPaisa !== "0"
                              ? `${formatTaka(sellerGross.toString())} → ${formatTaka(label)}`
                              : formatTaka(label)}
                        </dd>
                      </div>
                    );
                  })}
                  {freeDeliveryApplied ? (
                    <p className="mt-2.5 flex items-center gap-1.5 rounded-[7px] bg-[#F3FBF6] px-2.5 py-1.5 text-[10.5px] font-bold text-[#0b6b56]">
                      <CheckCircle2 size={12} className="shrink-0" aria-hidden />
                      {deliveryDiscount ? `You save ${formatTaka(deliveryDiscount)} on delivery` : "Free delivery applied"}
                    </p>
                  ) : null}
                  {quoteDelivery ? (
                    <p className="mt-2.5 flex items-center gap-1.5 border-t border-[#ECECEF] pt-2.5 text-[10.5px] text-[#535766]">
                      <Truck size={12} className="shrink-0 text-[#C21847]" aria-hidden />
                      Delivery in {quoteDelivery.minDays}–{quoteDelivery.maxDays} days
                    </p>
                  ) : null}
                </div>

                {quoteError ? (
                  <p role="alert" className="mt-3 rounded-[8px] border border-rose-200 bg-rose-50 px-3 py-2 text-[10.5px] font-semibold leading-4 text-rose-700">
                    {quoteError}
                  </p>
                ) : null}

                <div className="mt-4 rounded-[10px] border border-[#FFE1E9] bg-gradient-to-r from-[#FFF0F4] via-[#FFF7F9] to-white px-4 py-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[12.5px] font-extrabold text-[#282C3F]">Total so far</span>
                    <span key={payable} className="commerce-tabular commerce-fade text-[24px] font-black tracking-tight text-[#282C3F]">
                      {formatTaka(payable)}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] leading-4 text-[#535766]">
                    {quoteDelivery
                      ? "Includes delivery and offers. The server re-prices the cart when you place the order."
                      : addresses.length === 0
                        ? "Add a delivery address to include the delivery charge."
                        : "Delivery is being calculated for your address."}
                  </p>
                </div>

                {hasIssue ? (
                  <p className="mt-3 rounded-[8px] border border-rose-200 bg-rose-50 px-3 py-2 text-[10.5px] font-semibold leading-4 text-rose-700">
                    Some quantities exceed current stock. Update them before checkout.
                  </p>
                ) : null}
                <Link
                  href={`/checkout${addressId ? `?address=${encodeURIComponent(addressId)}` : ""}`}
                  aria-disabled={hasIssue}
                  onClick={(event) => {
                    if (hasIssue) event.preventDefault();
                  }}
                  className={`group mt-4 w-full text-[13px] font-extrabold ${
                    hasIssue
                      ? "inline-flex h-12 cursor-not-allowed items-center justify-center gap-2 rounded-[8px] bg-[#EAEAEC] text-[#8A8FA3]"
                      : "commerce-btn-primary h-12"
                  }`}
                >
                  Proceed to checkout <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
                </Link>
                <p className="mt-3 text-center text-[10px] leading-4 text-[#5F636E]">
                  {paymentText} Delivery charges are confirmed before you place the order.
                </p>
              </div>
            </div>

            <div className="commerce-panel-soft p-4">
              <p className="text-[11.5px] font-extrabold text-[#282C3F]">Need help with an order?</p>
              <p className="mt-1 text-[11px] leading-5 text-[#535766]">
                Visit the{" "}
                <Link href="/help" className="font-bold text-[#C21847] underline decoration-[#FFD3E0] underline-offset-2">
                  help centre
                </Link>{" "}
                for delivery, COD and return answers.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
