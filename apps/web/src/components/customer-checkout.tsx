"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  ImageOff,
  LoaderCircle,
  Lock,
  MapPin,
  Plus,
  ShieldCheck,
  Smartphone,
  Truck,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { PhoneVerificationPanel } from "@/components/phone-verification";
import { BangladeshAddressPicker, type GeoPatch } from "@/components/bangladesh-address-picker";
import { CART_UPDATED_EVENT } from "@/lib/product-actions";
import { clearSocialAttributionToken, socialAttributionToken } from "@/lib/social-attribution";
import { formatTaka } from "@/lib/format";
import { deliveryGrossPaisa, sellerDeliveryDetailParts, sellerDeliveryLabel } from "@/lib/delivery-summary";
import { paymentSummary } from "@/lib/commerce-policy";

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
type CartItem = {
  id: string;
  quantity: number;
  available: boolean;
  variant: { id: string; colorName: string; size: string; sku: string } | null;
  product: {
    id: string;
    nameEn: string;
    slug: string;
    pricePaisa: string;
    image: { url: string | null; altText: string } | null;
    seller: { storeName: string };
  };
};
type Cart = { items: CartItem[]; subtotalPaisa: string; itemCount: number };
type PromoQuote = {
  subtotalPaisa: string;
  discountPaisa: string;
  /** Goods after discounts plus delivery. */
  totalPaisa: string;
  promoCode: string | null;
  loyaltyPointsApplied?: number;
  loyaltyDiscountPaisa?: string;
  loyaltyBalancePaisa?: string;
  discounts: { campaignId: string; code: string | null; label: string; amountPaisa: string; phase: string }[];
};
type DeliveryQuote = {
  totalPaisa: string;
  grossFeePaisa?: string;
  shippingDiscountPaisa?: string;
  minDays: number;
  maxDays: number;
  sellers: {
    sellerId: string;
    storeName: string;
    subtotalPaisa: string;
    deliveryFeePaisa: string;
    grossFeePaisa?: string;
    baseFeePaisa?: string;
    shippingDiscountPaisa?: string;
    subsidy?: { source: string; amountPaisa: string; funding: string; sellerSharePaisa?: string; platformSharePaisa?: string } | null;
    zone?: string; weightFeePaisa?: string; codFeePaisa?: string; billableWeightGrams?: number; freeRemainingPaisa?: string | null; reason?: string;
    freeShippingApplied: boolean;
    minDays: number;
    maxDays: number;
  }[];
};
type CheckoutQuote = { quote: PromoQuote; delivery: DeliveryQuote; itemCount: number };
type PlatformPayment = {
  key: string; label: string; summary: string;
  status: "LIVE" | "PARTIAL" | "PLANNED" | "TARGET";
};
type MfsMethod = {
  platform: "BKASH" | "NAGAD" | "ROCKET" | "UPAY";
  label: string;
  accountNumber: string;
  accountName: string;
  instructions: string;
};

const steps = ["Delivery", "Payment", "Review"] as const;
const fieldClass =
  "mt-1 h-11 w-full rounded-[8px] border border-[#E4E4E9] bg-white px-3 text-[13px] text-[#282C3F] outline-none transition placeholder:text-[#94969F] focus:border-[#FF89A9] focus:ring-4 focus:ring-[#FFF0F4]";
const labelClass = "block text-[11px] font-bold text-[#535766]";
const optionCard = (selected: boolean) =>
  `commerce-card-interactive flex cursor-pointer gap-3 rounded-[10px] border p-3.5 sm:p-4 ${
    selected ? "commerce-card-selected" : "border-[#ECECF0] bg-white"
  }`;

function StepHeader({ id, icon, title, aside }: { id: string; icon: ReactNode; title: string; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2.5">
        <span className="commerce-icon-tile">{icon}</span>
        <h2 id={id} className="text-[15px] font-extrabold tracking-[-.01em] text-[#282C3F]">{title}</h2>
      </div>
      {aside}
    </div>
  );
}
const emptyAddress = {
  label: "Home",
  recipientName: "",
  phone: "",
  division: "",
  district: "",
  upazila: "",
  area: "",
  addressLine: "",
  postalCode: "",
  isDefault: false,
  divisionId: undefined as number | undefined,
  districtId: undefined as number | undefined,
  upazilaId: undefined as number | undefined,
  unionId: undefined as number | undefined,
  cityCorporationId: undefined as number | undefined,
  postcodeId: undefined as number | undefined,
  latitude: undefined as number | undefined,
  longitude: undefined as number | undefined,
};

export function CustomerCheckout() {
  const router = useRouter();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [addressId, setAddressId] = useState("");
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const quoteSeq = useRef(0);
  const [savingAddress, setSavingAddress] = useState(false);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [addressForm, setAddressForm] = useState({ ...emptyAddress });
  const [error, setError] = useState("");
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [paymentOptions, setPaymentOptions] = useState<PlatformPayment[]>([]);
  const [commercePolicy, setCommercePolicy] = useState<import("@/lib/commerce-policy").CommercePolicy | null>(null);
  // Set when the server refuses the order because the number is not verified.
  // A customer can finish the code step here and the order is retried safely
  // with the same idempotency key.
  const [verifyPhone, setVerifyPhone] = useState<string | null | undefined>(undefined);
  const [promoInput, setPromoInput] = useState("");
  const [loyaltyInput, setLoyaltyInput] = useState("");
  const [checkoutQuote, setCheckoutQuote] = useState<CheckoutQuote | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [method, setMethod] = useState<"COD" | "SSLCOMMERZ" | "BKASH" | "BKASH_MERCHANT" | "NAGAD" | "ROCKET" | "UPAY">("COD");
  const [onlineAvailable, setOnlineAvailable] = useState(false);
  const [bkashMerchantAvailable, setBkashMerchantAvailable] = useState(false);
  // Personal-number mobile money methods the Admin has switched on.
  const [mfsMethods, setMfsMethods] = useState<MfsMethod[]>([]);
  const [mfsSmsReady, setMfsSmsReady] = useState(false);
  // Stable for the lifetime of this checkout, so a double click or retry cannot create a second order.
  const [idempotencyKey] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `anan-${Date.now()}-${Math.random().toString(36).slice(2)}`));

  useEffect(() => {
    void (async () => {
      try {
        const [addressResponse, cartResponse] = await Promise.all([
          fetch("/api/account/me/addresses", { cache: "no-store" }),
          fetch("/api/account/me/cart", { cache: "no-store" }),
        ]);
        if (addressResponse.status === 401 || cartResponse.status === 401) {
          window.location.assign("/login?next=/checkout");
          return;
        }
        const [addressData, cartData] = await Promise.all([addressResponse.json(), cartResponse.json()]);
        if (!addressResponse.ok || !cartResponse.ok) {
          throw new Error(addressData.message || cartData.message || "Unable to load checkout.");
        }
        const list = (addressData.addresses ?? []) as Address[];
        setAddresses(list);
        // The cart page can hand over the address the shopper already chose
        // for the delivery estimate; otherwise use the default/first address.
        const requestedAddressId = new URLSearchParams(window.location.search).get("address");
        const picked = requestedAddressId && list.some((address) => address.id === requestedAddressId) ? requestedAddressId : null;
        const initialAddressId = picked ?? list.find((address) => address.isDefault)?.id ?? list[0]?.id ?? "";
        setAddressId(initialAddressId);
        setCart(cartData);
        if (!list.length) setShowAddressForm(true);
        // The delivery fee is address-dependent, so quote as soon as we know
        // which saved address is selected.
        if (initialAddressId) void refreshQuote("", true, initialAddressId);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Unable to load checkout.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const loyaltyPointsFromInput = Math.floor(Number(loyaltyInput) || 0);
  // COD fee depends on the payment method: re-quote when it changes.
  const methodSeen = useRef(method);
  useEffect(() => {
    if (methodSeen.current === method) return;
    methodSeen.current = method;
    if (addressId) void refreshQuote(quote?.promoCode ?? "", true, addressId);
  }, [method]);

  /**
   * Price the cart, delivery and promo on the server. The checkout never adds
   * up money itself: whatever this quote returns is what the order will charge.
   */
  async function refreshQuote(code: string, quiet = false, targetAddressId = addressId) {
    if (!targetAddressId) {
      setCheckoutQuote(null);
      setRefreshing(false);
      if (!quiet) setPromoError("Choose a delivery address to see delivery charges.");
      return;
    }
    const requestId = ++quoteSeq.current;
    setRefreshing(true);
    if (!quiet) {
      setPromoBusy(true);
      setPromoError("");
    }
    try {
      const response = await fetch("/api/account/me/checkout/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ addressId: targetAddressId, paymentMethod: method === "COD" ? "CASH_ON_DELIVERY" : method, ...(code.trim() ? { promoCode: code.trim().toUpperCase() } : {}), ...(loyaltyPointsFromInput > 0 ? { loyaltyPoints: loyaltyPointsFromInput } : {}) }),
      });
      if (response.status === 401) {
        window.location.assign("/login?next=/checkout");
        return;
      }
      const payload = await response.json().catch(() => ({}));
      if (requestId !== quoteSeq.current) return;
      if (!response.ok) throw new Error(payload.message || "This order could not be priced.");
      const next = payload as CheckoutQuote;
      setCheckoutQuote(next);
      if (!quiet) setPromoInput(next.quote.promoCode ?? code.trim().toUpperCase());
    } catch (cause) {
      if (requestId !== quoteSeq.current) return;
      setCheckoutQuote(null);
      if (!quiet) setPromoError(cause instanceof Error ? cause.message : "This order could not be priced.");
    } finally {
      if (requestId === quoteSeq.current) {
        if (!quiet) setPromoBusy(false);
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    // Payment methods come from the platform ledger, so the checkout can never
    // offer a wallet or card that the API cannot actually process.
    void (async () => {
      try {
        const response = await fetch("/api/platform", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        setPaymentOptions((payload.payments ?? []) as PlatformPayment[]);
        void fetch("/api/platform/commerce-policy")
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => { if (data) setCommercePolicy(data); })
          .catch(() => undefined);
      } catch {
        // Keep the COD fallback below when the policy service is unreachable.
      }
    })();
  }, []);

  useEffect(() => {
    // Only offer the card/wallet option when the API actually holds gateway
    // credentials, otherwise checkout would advertise a dead payment method.
    void (async () => {
      try {
        const response = await fetch("/api/payments/sslcommerz/availability", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        setOnlineAvailable(Boolean(payload.available));
      } catch {
        // Cash on delivery stays available when the payment service is down.
      }
    })();
  }, []);

  useEffect(() => {
    // Merchant bKash (tokenized checkout) is offered only when the API holds
    // merchant credentials. This is a separate path from the personal
    // number methods below and sends the buyer to the bKash hosted page.
    void (async () => {
      try {
        const response = await fetch("/api/payments/bkash/availability", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        setBkashMerchantAvailable(Boolean(payload.available));
      } catch {
        // Keep the personal-number and COD options available.
      }
    })();
  }, []);

  useEffect(() => {
    // Only the platforms an Admin has switched on are offered. The number and
    // instructions come from the same settings row the Admin edits.
    void (async () => {
      try {
        const response = await fetch("/api/payments/mfs/methods", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        setMfsMethods(Array.isArray(payload.methods) ? (payload.methods as MfsMethod[]) : []);
        setMfsSmsReady(Boolean(payload.webhookConfigured));
      } catch {
        // COD stays available when the payment service is down.
      }
    })();
  }, []);

  async function saveAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingAddress(true);
    setError("");
    try {
      const response = await fetch("/api/account/me/addresses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...addressForm, postalCode: addressForm.postalCode || undefined }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Unable to save this address.");
      setAddresses((current) => {
        const rest = data.address.isDefault ? current.map((item) => ({ ...item, isDefault: false })) : current;
        return [data.address, ...rest];
      });
      setAddressId(data.address.id);
      setAddressForm({ ...emptyAddress });
      setShowAddressForm(false);
      void refreshQuote(quote?.promoCode ?? "", true, data.address.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this address.");
    } finally {
      setSavingAddress(false);
    }
  }

  async function placeOrder() {
    if (placing) return;
    if (!addressId) {
      setError("Choose a delivery address before placing your order.");
      setStep(0);
      return;
    }
    if (!cart?.items.length) {
      setError("Your cart is empty.");
      return;
    }
    setPlacing(true);
    setError("");
    try {
      const response = await fetch("/api/account/me/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ addressId, idempotencyKey, paymentMethod: method, ...(quote?.promoCode ? { promoCode: quote.promoCode } : {}), ...(quote?.loyaltyPointsApplied ? { loyaltyPoints: quote.loyaltyPointsApplied } : {}), ...(socialAttributionToken() ? { attributionToken: socialAttributionToken() } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.assign("/login?next=/checkout");
        return;
      }
      if (response.status === 403 && data.code === "PHONE_UNVERIFIED") {
        // No order exists yet. Ask for the code, then the shopper retries.
        setVerifyPhone(typeof data.phone === "string" ? data.phone : null);
        setPlacing(false);
        return;
      }
      if (!response.ok) throw new Error(data.message || "Unable to place your order.");
      // The attribution token is single-use; the order now owns it.
      clearSocialAttributionToken();
      window.dispatchEvent(new Event(CART_UPDATED_EVENT));
      if (data.payment?.requiresOnlinePayment) {
        // The order exists now; the gateway session starts from its server-side
        // total, and only the returned HTTPS gateway URL is followed.
        const initiatePath = data.payment.provider === "BKASH" ? "/api/payments/bkash/initiate" : "/api/payments/sslcommerz/initiate";
        const gatewayResponse = await fetch(initiatePath, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ orderId: data.order.id }),
        });
        const gatewayData = await gatewayResponse.json().catch(() => ({}));
        if (gatewayResponse.status === 401) {
          window.location.assign("/login?next=/checkout");
          return;
        }
        if (!gatewayResponse.ok || typeof gatewayData.gatewayUrl !== "string") {
          // The order exists and stock is reserved: never strand it behind a
          // checkout error. The order page shows its unpaid state and retry.
          window.location.assign(`/orders/${data.order.id}?placed=1`);
          return;
        }
        window.location.assign(gatewayData.gatewayUrl);
        return;
      }
      router.push(`/orders/${data.order.id}?placed=1`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to place your order.");
      setPlacing(false);
      // Limits, stock or the delivery rate may have changed since the quote.
      void refreshQuote(quote?.promoCode ?? "", true);
    }
  }

  if (loading) {
    return (
      <div className="container-shell max-w-6xl py-8 sm:py-12" aria-busy="true">
        <div className="commerce-panel p-5 sm:p-6">
          <div className="commerce-skeleton h-8 w-24 rounded-full" />
          <div className="commerce-skeleton mt-4 h-8 w-44" />
          <div className="commerce-skeleton mt-3 h-3 w-80 max-w-full" />
        </div>
        <div className="commerce-skeleton mt-4 h-14 w-full" />
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="commerce-panel space-y-3 p-5 sm:p-6">
            <div className="commerce-skeleton h-9 w-48" />
            <div className="commerce-skeleton h-24 w-full" />
            <div className="commerce-skeleton h-24 w-full" />
          </div>
          <div className="commerce-panel space-y-3 p-5">
            <div className="commerce-skeleton h-5 w-36" />
            <div className="commerce-skeleton h-16 w-full" />
            <div className="commerce-skeleton h-3 w-full" />
            <div className="commerce-skeleton h-16 w-full" />
          </div>
        </div>
        <p role="status" className="sr-only">Preparing checkout</p>
      </div>
    );
  }

  const selectedAddress = addresses.find((address) => address.id === addressId) ?? null;
  const quote = checkoutQuote?.quote ?? null;
  const delivery = checkoutQuote?.delivery ?? null;
  const deliveryGross = delivery ? deliveryGrossPaisa(delivery) : 0n;
  const deliveryDiscount = delivery?.shippingDiscountPaisa && delivery.shippingDiscountPaisa !== "0" ? delivery.shippingDiscountPaisa : null;
  const freeDeliveryApplied = Boolean(delivery && (deliveryDiscount || (deliveryGross > 0n && delivery.totalPaisa === "0")));
  const subtotal = quote?.subtotalPaisa ?? cart?.subtotalPaisa ?? "0";
  const discount = quote?.discountPaisa ?? "0";
  // `quote.totalPaisa` already includes delivery; before a quote exists this is
  // only the goods subtotal and the summary says delivery is not yet calculated.
  const payable = quote?.totalPaisa ?? subtotal;
  const unavailable = cart?.items.some((item) => !item.available) ?? false;
  // A platform that checkout can actually offer is never listed as "planned".
  const plannedPayments = paymentOptions.filter((option) => {
    if (option.status === "LIVE") return false;
    const key = option.key.toLowerCase();
    if (onlineAvailable && key === "payment.sslcommerz") return false;
    if (bkashMerchantAvailable && (key === "payment.bkash" || key === "payment.bkash_merchant")) return false;
    return !mfsMethods.some((method) => key === `payment.${method.platform.toLowerCase()}`);
  });
  const codMethod = commercePolicy?.payments.find((item) => item.code === "COD") ?? null;
  const paymentName = codMethod ? `${codMethod.label} (COD)` : "Cash on Delivery (COD)";
  const paymentDetail = codMethod?.summary ?? "Pay the courier in cash when your order arrives.";
  const mfsChoice = mfsMethods.find((option) => option.platform === method) ?? null;
  const isBkashMerchant = method === "BKASH_MERCHANT";

  return (
    <div className="container-shell max-w-6xl py-6 sm:py-10">
      <header className="commerce-panel relative overflow-hidden p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-14 -top-20 h-48 w-48 rounded-full bg-[#FFE1E9] opacity-70 blur-3xl" aria-hidden />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/cart" className="commerce-btn-quiet h-8 px-3 text-[11px] font-bold">
              <ArrowLeft size={13} aria-hidden /> Back to cart
            </Link>
            <h1 className="mt-3 text-[28px] font-extrabold tracking-[-.03em] text-[#282C3F] sm:text-[34px]">Checkout</h1>
            <p className="mt-1.5 text-[12.5px] leading-5 text-[#535766]">
              Complete your order in three short steps. Delivery is priced live for your address.
            </p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <p className="inline-flex items-center gap-1.5 rounded-full border border-[#D9F0E7] bg-[#F3FBF6] px-3 py-1.5 text-[10px] font-bold text-[#0b6b56]">
              <Lock size={12} aria-hidden /> Secure checkout
            </p>
            <p className="text-[10px] font-semibold text-[#5F636E]">Cash on delivery available · Server-priced total</p>
          </div>
        </div>
      </header>

      <ol className="commerce-panel mt-4 flex items-center gap-1.5 px-4 py-3.5 sm:gap-3 sm:px-5" aria-label="Checkout progress">
        {steps.map((label, index) => {
          const active = index === step;
          const done = index < step;
          return (
            <li key={label} className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5">
              <span
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-extrabold transition-all duration-300 ${
                  active
                    ? "bg-gradient-to-br from-[#D61C4E] to-[#C21847] text-white shadow-[0_6px_14px_-8px_rgba(194,24,71,.9)]"
                    : done
                      ? "bg-[#FFE1E9] text-[#C21847]"
                      : "bg-[#F5F5F6] text-[#8A8FA3]"
                }`}
                aria-current={active ? "step" : undefined}
              >
                {done ? <Check size={14} aria-hidden /> : index + 1}
              </span>
              <span className={`truncate text-[10.5px] font-bold sm:text-[11.5px] ${active ? "text-[#282C3F]" : done ? "text-[#535766]" : "text-[#8A8FA3]"}`}>{label}</span>
              {index < steps.length - 1 ? (
                <span className="relative h-[3px] flex-1 overflow-hidden rounded-full bg-[#F0EEF2]" aria-hidden>
                  <span className={`absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#FF3F6C] to-[#FF905A] transition-all duration-500 ${done ? "w-full" : active ? "w-1/2" : "w-0"}`} />
                </span>
              ) : null}
            </li>
          );
        })}
        {refreshing ? (
          <li className="hidden shrink-0 items-center gap-1.5 rounded-full bg-[#FAFAFB] px-2.5 py-1 text-[10px] font-bold text-[#535766] sm:flex" aria-live="polite">
            <LoaderCircle size={11} className="animate-spin text-[#C21847]" aria-hidden /> Updating total
          </li>
        ) : null}
      </ol>

      {verifyPhone !== undefined ? (
        <div className="commerce-rise mt-5">
          <PhoneVerificationPanel
            phone={verifyPhone}
            onVerified={() => {
              setVerifyPhone(undefined);
              void placeOrder();
            }}
          />
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="commerce-rise mt-4 rounded-[10px] border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] font-semibold text-rose-700">
          {error}
        </p>
      ) : null}

      {!cart?.items.length ? (
        <div className="commerce-panel mt-5 px-6 py-14 text-center">
          <p className="text-lg font-extrabold text-[#282C3F]">Your cart is empty</p>
          <p className="mt-2 text-[12.5px] text-[#535766]">Add something you love before checking out.</p>
          <Link href="/products" className="commerce-btn-primary mt-5 h-11 px-5 text-xs font-extrabold">
            Browse products
          </Link>
        </div>
      ) : (
        <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-7">
          <div className="min-w-0 space-y-4">
            {/* Step 1 — delivery */}
            {step === 0 ? (
              <section className="commerce-panel commerce-rise p-4 sm:p-6" aria-labelledby="delivery-heading">
                <StepHeader
                  id="delivery-heading"
                  icon={<MapPin size={16} aria-hidden />}
                  title="Delivery address"
                  aside={
                    <button
                      type="button"
                      onClick={() => setShowAddressForm((value) => !value)}
                      className="commerce-btn-quiet h-9 px-3 text-[11px] font-bold"
                    >
                      <Plus size={13} aria-hidden /> {showAddressForm ? "Hide form" : "New address"}
                    </button>
                  }
                />
                <p className="mt-1.5 text-[11.5px] leading-5 text-[#535766] sm:ml-[46px]">
                  Pick where we should deliver. The delivery charge updates for the selected area.
                </p>

                {!addresses.length && !showAddressForm ? (
                  <p className="commerce-panel-soft mt-4 border-dashed px-4 py-6 text-center text-[12px] text-[#535766]">
                    You have no saved address yet. Add one to continue.
                  </p>
                ) : null}

                <div className="mt-4 space-y-2.5">
                  {addresses.map((address) => {
                    const selected = addressId === address.id;
                    return (
                      <label key={address.id} className={optionCard(selected)}>
                        <input
                          type="radio"
                          name="delivery-address"
                          checked={selected}
                          onChange={() => {
                            setAddressId(address.id);
                            void refreshQuote(quote?.promoCode ?? "", true, address.id);
                          }}
                          className="mt-1 h-4 w-4 accent-[#FF3F6C]"
                        />
                        <span className="min-w-0 text-[12.5px]">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-extrabold text-[#282C3F]">{address.label} · {address.recipientName}</span>
                            {address.isDefault ? <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-extrabold tracking-[.04em] text-[#C21847] ring-1 ring-[#FFD3E0]">DEFAULT</span> : null}
                          </span>
                          <span className="mt-1 block leading-5 text-[#535766]">
                            {address.addressLine}, {address.area}, {address.upazila}, {address.district}, {address.division}
                            {address.postalCode ? ` - ${address.postalCode}` : ""}
                          </span>
                          <span className="mt-0.5 block text-[11px] font-semibold text-[#5F636E]">{address.phone}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                {showAddressForm ? (
                  <form onSubmit={saveAddress} className="commerce-panel-soft commerce-rise mt-4 p-4">
                    <div className="grid grid-cols-2 gap-2.5">
                      {([
                        ["label", "Label", "Home"],
                        ["recipientName", "Recipient", "Full name"],
                        ["phone", "Mobile", "01712345678"],
                        ["area", "Area / landmark", "Gulshan 2"],
                      ] as const).map(([key, title, placeholder]) => (
                        <label key={key} className={labelClass}>
                          {title}
                          <input
                            className={fieldClass}
                            required={key !== "label"}
                            value={addressForm[key]}
                            placeholder={placeholder}
                            autoComplete={key === "phone" ? "tel" : key === "recipientName" ? "name" : "address-line2"}
                            onChange={(event) => setAddressForm((value) => ({ ...value, [key]: event.target.value }))}
                            maxLength={120}
                          />
                        </label>
                      ))}
                      <BangladeshAddressPicker
                        value={addressForm}
                        onChange={(patch: GeoPatch) => setAddressForm((current) => ({ ...current, ...patch }))}
                      />
                      <label className={`${labelClass} col-span-2`}>
                        House, road and full address
                        <textarea
                          className="mt-1 w-full rounded-[8px] border border-[#E4E4E9] bg-white px-3 py-2 text-[13px] outline-none transition placeholder:text-[#94969F] focus:border-[#FF89A9] focus:ring-4 focus:ring-[#FFF0F4]"
                          rows={2}
                          required
                          minLength={5}
                          maxLength={500}
                          value={addressForm.addressLine}
                          placeholder="House 12, Road 5, Block C"
                          onChange={(event) => setAddressForm((value) => ({ ...value, addressLine: event.target.value }))}
                        />
                      </label>
                    </div>
                    <label className="mt-2.5 flex items-center gap-2 text-[11px] font-medium text-[#535766]">
                      <input
                        type="checkbox"
                        checked={addressForm.isDefault}
                        onChange={(event) => setAddressForm((value) => ({ ...value, isDefault: event.target.checked }))}
                        className="h-4 w-4 accent-[#FF3F6C]"
                      />
                      Make this my default address
                    </label>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="submit"
                        disabled={savingAddress}
                        className="commerce-btn-primary h-10 px-4 text-[11.5px] font-extrabold"
                      >
                        {savingAddress ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Check size={13} aria-hidden />}
                        {savingAddress ? "Saving…" : "Save address"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddressForm(false);
                          setAddressForm({ ...emptyAddress });
                        }}
                        className="commerce-btn-quiet h-10 px-4 text-[11.5px] font-bold"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : null}

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#F0EEF2] pt-4">
                  <Link href="/account" className="text-[11px] font-bold text-[#535766] transition hover:text-[#C21847]">
                    Manage addresses in your account
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      if (!addressId) {
                        setError("Choose or add a delivery address to continue.");
                        return;
                      }
                      setError("");
                      setStep(1);
                    }}
                    className="commerce-btn-primary group h-11 px-5 text-[12px] font-extrabold"
                  >
                    Continue to payment <ArrowRight size={15} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
                  </button>
                </div>
              </section>
            ) : null}

            {/* Step 2 — payment */}
            {step === 1 ? (
              <section className="commerce-panel commerce-rise p-4 sm:p-6" aria-labelledby="payment-heading">
                <StepHeader id="payment-heading" icon={<Wallet size={16} aria-hidden />} title="Payment method" />
                <p className="mt-1.5 text-[11.5px] leading-5 text-[#535766] sm:ml-[46px]">
                  Choose how you want to pay. Only methods that are live on ANAN are shown here.
                </p>
                <div role="radiogroup" aria-label="Payment method" className="mt-4 space-y-2.5">
                  <label className={optionCard(method === "COD")}>
                    <input
                      type="radio"
                      name="payment-method"
                      className="mt-1 h-4 w-4 accent-[#FF3F6C]"
                      checked={method === "COD"}
                      onChange={() => setMethod("COD")}
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 text-[13px] font-extrabold text-[#282C3F]">
                        <Truck size={15} className="text-[#C21847]" aria-hidden /> {paymentName}
                      </span>
                      <span className="mt-1 block text-[11.5px] leading-5 text-[#535766]">{paymentDetail}</span>
                    </span>
                  </label>
                  {mfsMethods.map((option) => (
                    <label key={option.platform} className={optionCard(method === option.platform)}>
                      <input
                        type="radio"
                        name="payment-method"
                        className="mt-1 h-4 w-4 accent-[#FF3F6C]"
                        checked={method === option.platform}
                        onChange={() => setMethod(option.platform)}
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 text-[13px] font-extrabold text-[#282C3F]">
                          <Smartphone size={15} className="text-[#C21847]" aria-hidden /> Pay with {option.label}
                        </span>
                        <span className="mt-1 block text-[11.5px] leading-5 text-[#535766]">
                          Send {formatTaka(payable)} to <span className="font-mono font-bold text-[#282C3F]">{option.accountNumber}</span>
                          {option.accountName ? ` (${option.accountName})` : ""}, then enter your sender number and the transaction ID on the order page.
                        </span>
                      </span>
                    </label>
                  ))}
                  {bkashMerchantAvailable ? (
                    <label className={optionCard(method === "BKASH_MERCHANT")}>
                      <input
                        type="radio"
                        name="payment-method"
                        className="mt-1 h-4 w-4 accent-[#FF3F6C]"
                        checked={method === "BKASH_MERCHANT"}
                        onChange={() => setMethod("BKASH_MERCHANT")}
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 text-[13px] font-extrabold text-[#282C3F]">
                          <Smartphone size={15} className="text-[#C21847]" aria-hidden /> Pay with bKash
                        </span>
                        <span className="mt-1 block text-[11.5px] leading-5 text-[#535766]">
                          You pay on the official bKash page with your own wallet. The order is marked paid only after bKash confirms it to our server.
                        </span>
                      </span>
                    </label>
                  ) : null}
                  {onlineAvailable ? (
                    <label className={optionCard(method === "SSLCOMMERZ")}>
                      <input
                        type="radio"
                        name="payment-method"
                        className="mt-1 h-4 w-4 accent-[#FF3F6C]"
                        checked={method === "SSLCOMMERZ"}
                        onChange={() => setMethod("SSLCOMMERZ")}
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 text-[13px] font-extrabold text-[#282C3F]">
                          <CreditCard size={15} className="text-[#C21847]" aria-hidden /> Pay online — card, bKash or bank
                        </span>
                        <span className="mt-1 block text-[11.5px] leading-5 text-[#535766]">
                          You are redirected to the SSLCommerz secure page. The order is marked paid only after the gateway confirms the payment.
                        </span>
                      </span>
                    </label>
                  ) : (
                    <p className="commerce-panel-soft border-dashed px-3.5 py-3 text-[11px] leading-5 text-[#5F636E]">
                      Card payment is not configured on this environment, so it is not offered here.
                    </p>
                  )}
                </div>
                {plannedPayments.length ? (
                  <div className="commerce-panel-soft mt-3 border-dashed p-3.5">
                    <p className="text-[9.5px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Not available yet</p>
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {plannedPayments.map((option) => (
                        <li key={option.key} className="rounded-full bg-[#F5F5F6] px-2.5 py-1 text-[10px] font-semibold text-[#535766]">
                          {option.label}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1.5 text-[10px] leading-4 text-[#5F636E]">Planned integrations are listed for transparency and cannot be selected at checkout.</p>
                  </div>
                ) : mfsMethods.length ? null : (
                  <p className="mt-3 text-[10.5px] leading-5 text-[#5F636E]">No mobile money number is switched on right now.</p>
                )}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#F0EEF2] pt-4">
                  <button type="button" onClick={() => setStep(0)} className="commerce-btn-quiet h-10 px-4 text-[11.5px] font-bold">
                    <ArrowLeft size={14} aria-hidden /> Back to delivery
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="commerce-btn-primary group h-11 px-5 text-[12px] font-extrabold"
                  >
                    Review order <ArrowRight size={15} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
                  </button>
                </div>
              </section>
            ) : null}

            {/* Step 3 — review */}
            {step === 2 ? (
              <section className="space-y-4" aria-labelledby="review-heading">
                <div className="commerce-panel commerce-rise p-4 sm:p-6">
                  <div className="flex items-center gap-2.5">
                    <span className="commerce-icon-tile"><ShieldCheck size={16} aria-hidden /></span>
                    <h2 id="review-heading" className="text-[15px] font-extrabold tracking-[-.01em] text-[#282C3F]">Review your order</h2>
                  </div>
                  <div className="commerce-panel-soft mt-4 space-y-3 p-3.5">
                    {cart.items.map((item) => (
                      <div key={item.id} className="flex items-center gap-3.5">
                        <span className="h-14 w-14 shrink-0 overflow-hidden rounded-[9px] border border-[#F0EEF2] bg-[#F5F5F6]">
                          {item.product.image?.url ? (
                            <img src={item.product.image.url} alt={item.product.image.altText || item.product.nameEn} className="h-full w-full object-cover" />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-[#BFC0C6]"><ImageOff size={14} aria-hidden /></span>
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[12.5px] font-bold text-[#282C3F]">{item.product.nameEn}</p>
                          {item.variant ? (
                            <p className="truncate text-[10.5px] font-semibold text-[#535766]">
                              {item.variant.colorName} · Size {item.variant.size}
                            </p>
                          ) : null}
                          <p className="text-[10.5px] text-[#5F636E]">Qty {item.quantity} · {item.product.seller.storeName}</p>
                        </div>
                        <p className="commerce-tabular shrink-0 text-[12.5px] font-extrabold text-[#282C3F]">{formatTaka(BigInt(item.product.pricePaisa) * BigInt(item.quantity))}</p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                    <div className="commerce-panel-soft p-3.5">
                      <p className="text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Delivering to</p>
                      <p className="mt-1 text-[11.5px] font-bold text-[#282C3F]">{selectedAddress?.recipientName}</p>
                      <p className="mt-0.5 text-[10.5px] leading-4 text-[#535766]">
                        {selectedAddress?.addressLine}, {selectedAddress?.area}, {selectedAddress?.district}
                      </p>
                      <button type="button" onClick={() => setStep(0)} className="mt-2 text-[10.5px] font-bold text-[#C21847] underline decoration-[#FFD3E0] underline-offset-2">Edit</button>
                    </div>
                    <div className="commerce-panel-soft p-3.5">
                      <p className="text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Payment</p>
                      <p className="mt-1 text-[11.5px] font-bold text-[#282C3F]">
                        {method === "SSLCOMMERZ" ? "SSLCommerz hosted checkout" : isBkashMerchant ? "bKash merchant checkout" : mfsChoice ? `${mfsChoice.label} · ${mfsChoice.accountNumber}` : paymentName}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-[#535766]">
                        {method === "SSLCOMMERZ"
                          ? "You will pay on the secure gateway page."
                          : isBkashMerchant
                            ? "You will pay on the official bKash page. No number is shown and no transaction ID is needed."
                            : mfsChoice
                            ? mfsSmsReady
                              ? "Send the amount to our number, then submit the transaction ID. The payment SMS verifies it automatically."
                              : "Send the amount to our number, then submit the transaction ID. An Admin verifies it."
                            : "Pay when the courier arrives."}
                      </p>
                      <button type="button" onClick={() => setStep(1)} className="mt-2 text-[10.5px] font-bold text-[#C21847] underline decoration-[#FFD3E0] underline-offset-2">Edit</button>
                    </div>
                  </div>
                  {unavailable ? (
                    <p className="mt-3 rounded-[8px] border border-rose-200 bg-rose-50 px-3 py-2 text-[10.5px] font-semibold text-rose-700">
                      One or more items exceed current stock. Return to your cart and adjust quantities.
                    </p>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void placeOrder()}
                    disabled={placing || unavailable}
                    className="commerce-btn-primary mt-4 h-12 w-full text-[13px] font-extrabold"
                  >
                    {placing ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />}
                    {placing
                      ? method === "SSLCOMMERZ" || isBkashMerchant
                        ? "Opening secure payment…"
                        : "Placing your order…"
                      : method === "SSLCOMMERZ"
                        ? `Pay ${formatTaka(payable)} securely`
                        : isBkashMerchant
                          ? `Pay with bKash · ${formatTaka(payable)}`
                          : mfsChoice
                          ? `Continue with ${mfsChoice.label} · ${formatTaka(payable)}`
                          : `Place COD order · ${formatTaka(payable)}`}
                  </button>
                  <p className="mt-2 text-center text-[10px] leading-4 text-[#5F636E]">
                    One order only — the button is disabled while we confirm it. Stock is reserved atomically.
                  </p>
                </div>
              </section>
            ) : null}
          </div>

          {/* Summary */}
          <aside className="space-y-3 lg:sticky lg:top-[150px]">
            <div className="commerce-panel overflow-hidden">
              <button
                type="button"
                onClick={() => setSummaryOpen((value) => !value)}
                aria-expanded={summaryOpen}
                className="flex w-full items-center justify-between gap-2 p-5 pb-4 text-left lg:pointer-events-none"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[16px] font-extrabold tracking-[-.01em] text-[#282C3F]">Order summary</span>
                  <span className="commerce-chip border border-[#EAEAEC] bg-[#FAFAFB] text-[#535766]">
                    {cart?.itemCount ?? 0} item{(cart?.itemCount ?? 0) === 1 ? "" : "s"}
                  </span>
                </span>
                <span key={payable} className="commerce-tabular commerce-fade flex items-center gap-2 text-[11px] font-bold text-[#535766]">
                  {formatTaka(payable)}
                  <ChevronDown size={15} className={`transition lg:hidden ${summaryOpen ? "rotate-180" : ""}`} aria-hidden />
                </span>
              </button>
              {refreshing ? (
                <p className="flex items-center gap-1.5 px-5 pb-2 text-[10px] font-bold text-[#535766]" aria-live="polite">
                  <LoaderCircle size={11} className="animate-spin text-[#C21847]" aria-hidden /> Updating live total…
                </p>
              ) : null}
              <div className={`${summaryOpen ? "block" : "hidden"} border-t border-[#F0EEF2] px-5 pb-5 pt-4 lg:block lg:border-t-0 lg:pt-0`}>
                <div className="space-y-3">
                  {cart.items.map((item) => (
                    <div key={item.id} className="flex items-center gap-3">
                      <span className="h-12 w-12 shrink-0 overflow-hidden rounded-[9px] border border-[#F0EEF2] bg-[#F5F5F6]">
                        {item.product.image?.url ? (
                          <img src={item.product.image.url} alt={item.product.image.altText || item.product.nameEn} className="h-full w-full object-cover" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-[#BFC0C6]"><ImageOff size={13} aria-hidden /></span>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-semibold text-[#282C3F]">{item.product.nameEn}</p>
                        {item.variant ? (
                          <p className="truncate text-[10px] font-semibold text-[#535766]">
                            {item.variant.colorName} · {item.variant.size}
                          </p>
                        ) : null}
                        <p className="text-[10px] text-[#5F636E]">Qty {item.quantity}</p>
                      </div>
                      <p className="commerce-tabular shrink-0 text-[11.5px] font-bold text-[#282C3F]">{formatTaka(BigInt(item.product.pricePaisa) * BigInt(item.quantity))}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 border-t border-[#EAEAEC] pt-3">
                  <label htmlFor="checkout-promo" className="text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Coupon code</label>
                  <div className="mt-1.5 flex gap-1.5">
                    <input
                      id="checkout-promo"
                      value={promoInput}
                      onChange={(event) => setPromoInput(event.target.value.toUpperCase())}
                      placeholder="e.g. AIWELCOME"
                      maxLength={40}
                      className="h-10 min-w-0 flex-1 rounded-[8px] border border-[#E4E4E9] bg-white px-3 font-mono text-[12px] text-[#282C3F] outline-none transition placeholder:text-[#94969F] focus:border-[#FF89A9] focus:ring-4 focus:ring-[#FFF0F4]"
                    />
                    <button
                      type="button"
                      onClick={() => void refreshQuote(promoInput)}
                      disabled={promoBusy || !promoInput.trim()}
                      className="commerce-btn-primary h-10 shrink-0 px-4 text-[11px] font-extrabold"
                    >
                      {promoBusy ? "Checking…" : "Apply"}
                    </button>
                  </div>
                  {promoError ? <p className="mt-1.5 text-[10.5px] font-semibold text-rose-600">{promoError}</p> : null}
                  {quote?.promoCode ? (
                    <p className="mt-1.5 flex items-center justify-between gap-2 text-[10.5px] font-bold text-[#0b6b56]">
                      <span className="inline-flex items-center gap-1"><Check size={11} aria-hidden /> {quote.promoCode} applied</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPromoInput("");
                          setPromoError("");
                          void refreshQuote("");
                        }}
                        className="font-bold text-[#535766] underline"
                      >
                        Remove
                      </button>
                    </p>
                  ) : null}
                </div>
                <div className="mt-4 border-t border-[#EAEAEC] pt-3">
                  <p className="text-[11px] font-extrabold text-[#282C3F]">Loyalty points <span className="font-semibold text-[#5F636E]">(100 points = ৳1)</span></p>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      inputMode="numeric"
                      min={0}
                      value={loyaltyInput}
                      onChange={(e) => setLoyaltyInput(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder={quote?.loyaltyBalancePaisa ? `Balance: ${Math.floor(Number(quote.loyaltyBalancePaisa) / 100)} pts` : "Points to spend"}
                      className="h-10 min-w-0 flex-1 rounded-[8px] border border-[#E4E4E9] bg-white px-3 text-[12px] font-semibold text-[#282C3F] outline-none transition placeholder:text-[#94969F] focus:border-[#FF3F6C] focus:ring-4 focus:ring-[#FFF0F4]"
                    />
                    <button
                      type="button"
                      onClick={() => void refreshQuote(quote?.promoCode ?? "")}
                      className="h-10 shrink-0 rounded-[8px] bg-[#282C3F] px-3.5 text-[11px] font-extrabold text-white transition hover:bg-[#141824] disabled:opacity-50"
                    >
                      Apply points
                    </button>
                  </div>
                  {quote?.loyaltyPointsApplied ? (
                    <p className="mt-1.5 flex items-center justify-between gap-2 text-[10.5px] font-bold text-[#0b6b56]">
                      <span className="inline-flex items-center gap-1"><Check size={11} aria-hidden /> {quote.loyaltyPointsApplied.toLocaleString()} pts = −{formatTaka(quote.loyaltyDiscountPaisa ?? "0")}</span>
                      <button
                        type="button"
                        onClick={() => { setLoyaltyInput(""); setTimeout(() => setLoyaltyInput(""), 0); void refreshQuote(quote?.promoCode ?? ""); }}
                        className="font-bold text-[#535766] underline"
                      >
                        Remove
                      </button>
                    </p>
                  ) : null}
                  <p className="mt-1 text-[9.5px] leading-4 text-[#5F636E]">Points are spent when the order is placed and returned if you cancel before the seller accepts. The server caps them at your balance and goods total.</p>
                </div>
                <dl className="mt-4 space-y-2 border-t border-[#F0EEF2] pt-4 text-[12px]">
                  <div className="flex justify-between gap-2"><dt className="text-[#535766]">Subtotal</dt><dd className="commerce-tabular font-bold text-[#282C3F]">{formatTaka(subtotal)}</dd></div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#535766]">Delivery charge{delivery && deliveryGross > 0n ? " (before offers)" : ""}</dt>
                    <dd className="font-semibold text-[#535766]">
                      {delivery ? (deliveryGross === 0n ? "Free" : formatTaka(deliveryGross.toString())) : "Choose an address"}
                    </dd>
                  </div>
                  {delivery && delivery.shippingDiscountPaisa && delivery.shippingDiscountPaisa !== "0" ? (
                    <div className="flex justify-between gap-2 pl-2 text-[10px]">
                      <dt className="text-[#5F636E]">Free delivery discount</dt>
                      <dd className="font-bold text-[#0b6b56]">−{formatTaka(delivery.shippingDiscountPaisa)}</dd>
                    </div>
                  ) : null}
                  {delivery && delivery.shippingDiscountPaisa && delivery.shippingDiscountPaisa !== "0" ? (
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#535766]">Delivery fee</dt>
                      <dd className="font-semibold text-[#535766]">{delivery.totalPaisa === "0" ? "Free" : formatTaka(delivery.totalPaisa)}</dd>
                    </div>
                  ) : null}
                  {delivery
                    ? delivery.sellers.map((seller) => {
                        const sellerGross = deliveryGrossPaisa(seller);
                        const label = sellerDeliveryLabel(seller);
                        return (
                          <div key={seller.sellerId} className="flex justify-between gap-2 pl-2 text-[10.5px]">
                            <dt className="min-w-0 text-[#5F636E]">
                              {seller.storeName}
                              {sellerDeliveryDetailParts(seller).length ? ` · ${sellerDeliveryDetailParts(seller).join(" · ")}` : seller.subsidy ? ` · ${seller.subsidy.source === "PRODUCT" ? "Product free delivery" : seller.subsidy.source === "COUPON" ? "Coupon free delivery" : "Free over minimum order"}` : ""}
                              <span className="block text-[9.5px] text-[#94969F]">
                                Base {formatTaka(seller.baseFeePaisa ?? "0")}
                                {seller.weightFeePaisa && seller.weightFeePaisa !== "0" ? ` + weight ${formatTaka(seller.weightFeePaisa)}` : ""}
                                {seller.codFeePaisa && seller.codFeePaisa !== "0" ? ` + COD fee ${formatTaka(seller.codFeePaisa)}` : ""}
                                {seller.freeRemainingPaisa ? ` · Add ${formatTaka(seller.freeRemainingPaisa)} more from this store for free delivery` : ""}
                              </span>
                              {seller.subsidy && seller.subsidy.amountPaisa !== "0" ? (
                                <span className="block text-[9.5px] font-bold text-[#0b6b56]">
                                  Waived {formatTaka(seller.subsidy.amountPaisa)} — funded by{" "}
                                  {seller.subsidy.funding === "SELLER"
                                    ? "the seller"
                                    : seller.subsidy.funding === "SHARED"
                                      ? `seller ${formatTaka(seller.subsidy.sellerSharePaisa ?? "0")} + ANAN ${formatTaka(seller.subsidy.platformSharePaisa ?? "0")}`
                                      : "ANAN"}
                                </span>
                              ) : null}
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
                      })
                    : null}
                  {freeDeliveryApplied ? (
                    <p className="flex items-center gap-1.5 rounded-[7px] bg-[#F3FBF6] px-2.5 py-1.5 text-[10.5px] font-bold text-[#0b6b56]">
                      <CheckCircle2 size={12} className="shrink-0" aria-hidden />
                      {deliveryDiscount ? `You save ${formatTaka(deliveryDiscount)} on delivery` : "Free delivery applied"}
                    </p>
                  ) : null}
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#535766]">Discount</dt>
                    {discount !== "0" ? <dd className="font-bold text-[#0b6b56]">−{formatTaka(discount)}</dd> : <dd className="font-semibold text-[#535766]">None applied</dd>}
                  </div>
                  {quote?.loyaltyDiscountPaisa && quote.loyaltyDiscountPaisa !== "0" ? (
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#535766]">Loyalty points ({quote.loyaltyPointsApplied ?? 0} pts)</dt>
                      <dd className="font-bold text-[#0b6b56]">−{formatTaka(quote.loyaltyDiscountPaisa)}</dd>
                    </div>
                  ) : null}
                  {(quote?.discounts ?? []).map((row) => (
                    <div key={`${row.campaignId}-${row.label}`} className="flex justify-between gap-2 pl-2 text-[10px]">
                      <dt className="text-[#5F636E]">{row.code ? `${row.code} · ${row.label}` : row.label}</dt>
                      <dd className="text-[#535766]">−{formatTaka(row.amountPaisa)}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-4 flex items-baseline justify-between gap-2 rounded-[10px] border border-[#FFE1E9] bg-gradient-to-r from-[#FFF0F4] via-[#FFF7F9] to-white px-4 py-3.5">
                  <span className="text-[12.5px] font-extrabold text-[#282C3F]">Total</span>
                  <span key={payable} className="commerce-tabular commerce-fade text-[22px] font-black tracking-tight text-[#282C3F]">{formatTaka(payable)}</span>
                </div>
                <p className="mt-2.5 text-[10px] leading-4 text-[#5F636E]">
                  {delivery
                    ? `Delivery ${delivery.minDays}–${delivery.maxDays} days, charged per seller parcel by zone and weight. The charge shown here is snapshotted on your order — no extra delivery charge later.`
                    : "Select a delivery address to calculate the delivery fee and total. ANAN re-prices everything on the server when the order is placed."}
                </p>
                <div className="mt-3 space-y-1.5 border-t border-[#F0EEF2] pt-3 text-[10.5px] text-[#535766]">
                  <p className="flex items-center gap-1.5"><ShieldCheck size={12} className="text-[#C21847]" aria-hidden /> Approved sellers · stock revalidated</p>
                  <p className="flex items-center gap-1.5"><Truck size={12} className="text-[#C21847]" aria-hidden /> {commercePolicy ? paymentSummary(commercePolicy) : "Delivery charges are confirmed at checkout"}</p>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
