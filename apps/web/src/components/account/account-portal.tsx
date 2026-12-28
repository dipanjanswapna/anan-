"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BadgePercent,
  Check,
  ChevronRight,
  CircleSlash2,
  CreditCard,
  Download,
  LoaderCircle,
  LogOut,
  MapPin,
  Package,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  Wallet as WalletIcon,
  X,
} from "lucide-react";
import { ChangePhoneForm } from "@/components/phone-verification";
import { useEffect, useState, type FormEvent } from "react";
import { formatDate, formatDateTime, formatTaka, prettyStatus } from "@/lib/format";
import { BangladeshAddressPicker, type GeoPatch } from "@/components/bangladesh-address-picker";
import { toast } from "@/components/toast";
import { paymentSummary, type CommercePolicy } from "@/lib/commerce-policy";
import { walletNotice, type CapabilityOverviewLike } from "@/lib/capability-copy";
import {
  hasActiveOrderHistoryFilters,
  orderHistoryQuery,
  orderHistoryRange,
  type OrderHistoryCounts,
  type OrderHistoryPagination,
  type OrderHistoryPeriod,
  type OrderHistoryStatus,
} from "@/lib/order-history";

type Profile = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  createdAt: string;
  phoneVerifiedAt?: string | null;
  emailVerifiedAt?: string | null;
  role?: string | null;
  hasPassword?: boolean;
};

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
  divisionId?: number | null;
  districtId?: number | null;
  upazilaId?: number | null;
  unionId?: number | null;
  cityCorporationId?: number | null;
  postcodeId?: number | null;
  latitude?: number | null;
  longitude?: number | null;
};

type OrderItem = {
  id: string;
  productNameEn: string;
  quantity: number;
  unitPricePaisa: string;
  lineTotalPaisa: string;
  productSlug?: string | null;
  image?: { url: string | null; altText: string } | null;
};

type SellerOrder = {
  id: string;
  status: string;
  storeName?: string;
  storeSlug?: string;
  subtotalPaisa: string;
  items: OrderItem[];
  returnStatus?: string | null;
  shipment?: { status: string; courierName?: string; provider?: string | null; trackingNumber?: string; trackingUrl?: string | null; providerStatus?: string | null; events: Array<{ id: string; status: string; note?: string | null; description?: string | null; occurredAt: string }> } | null;
  returnRequest?: { id: string; status: string; reason: string } | null;
  paymentProof?: {
    posted: boolean;
    checked: boolean;
    paidPaisa: string;
    refundedPaisa: string;
    deliveryFeePaisa: string;
    discountPaisa?: string;
    platformFundedDiscountPaisa?: string;
    promoCode?: string | null;
  } | null;
};

type OrderHistoryEntry = { id: string; type: string; title: string; detail: string | null; at: string; actor: string };

type Order = {
  id: string;
  status: string;
  paymentStatus: string;
  totalPaisa: string;
  discountPaisa?: string;
  promoCode?: string | null;
  createdAt: string;
  sellerOrders: SellerOrder[];
  history?: OrderHistoryEntry[];
};

type Coupon = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  discountType: "PERCENT" | "FLAT";
  discountValue: number;
  minSpendPaisa: string;
  maxDiscountPaisa: string | null;
  expiresAt: string | null;
  collected?: boolean;
  terms?: string | null;
};

type CouponWallet = {
  available: Coupon[];
  used: { id: string; code: string | null; label: string; discountPaisa: string; channel: string; usedAt: string }[];
  expired: (Coupon & { reason: string })[];
};

type WalletEntry = { id: string; type: "CREDIT" | "DEBIT"; amountPaisa: string; description: string; createdAt: string };

type WalletData = {
  balancePaisa: string;
  creditedPaisa: string;
  debitedPaisa: string;
  transactions: WalletEntry[];
  notice: string;
};

type LoyaltyData = {
  membership: {
    tier: string;
    pointsBalance: number;
    lifetimeSpendPaisa: string;
    nextTier: string | null;
    spendToNextTierPaisa: string;
    earnRule: string;
  };
  ledger: Array<{ id: string; type: string; points: number; amountPaisa: string; description: string; createdAt: string }>;
  tierBenefits: Array<{ tier: string; minimumSpendPaisa: string; benefits: string[] }>;
};

type Section =
  | "overview"
  | "orders"
  | "coupons"
  | "wallet"
  | "loyalty"
  | "profile"
  | "payments"
  | "addresses"
  | "delete";

const groups: Array<{ label: string; items: Array<{ id: Section; label: string }> }> = [
  { label: "Overview", items: [{ id: "overview", label: "Overview" }] },
  { label: "Orders & Returns", items: [{ id: "orders", label: "Orders & Returns" }] },
  {
    label: "Credits & Rewards",
    items: [
      { id: "coupons", label: "Coupons" },
      { id: "wallet", label: "App Wallet" },
      { id: "loyalty", label: "Loyalty Points" },
    ],
  },
  {
    label: "Account",
    items: [
      { id: "profile", label: "Profile" },
      { id: "payments", label: "Saved Cards / Payment Methods" },
      { id: "addresses", label: "Addresses" },
      { id: "delete", label: "Delete Account" },
    ],
  },
];

const sectionTitles: Record<Section, string> = {
  overview: "Overview",
  orders: "Orders & Returns",
  coupons: "Coupons",
  wallet: "App Wallet",
  loyalty: "Loyalty Points",
  profile: "Profile",
  payments: "Saved Cards / Payment Methods",
  addresses: "Addresses",
  delete: "Delete Account",
};

const field =
  "w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 py-2.5 text-[13px] text-[#282C3F] outline-none transition placeholder:text-[#BFC0C6] focus:border-[#FF3F6C]";
const outlineButton =
  "inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-4 py-2.5 text-[12px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:border-[#FF3F6C] hover:text-[#C21847]";
const pinkButton =
  "inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-4 py-2.5 text-[12px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[#E6325C] disabled:opacity-60";

function orderBadge(status: string) {
  if (status === "DELIVERED") return { label: "Delivered", className: "border-[#03A685] text-[#03A685]" };
  if (status === "CANCELLED") return { label: "Cancelled", className: "border-[#FF5722] text-[#FF5722]" };
  if (status === "SHIPPED") return { label: "In transit", className: "border-[#FF905A] text-[#B33E00]" };
  if (status === "PROCESSING") return { label: "Processing", className: "border-[#FF905A] text-[#B33E00]" };
  if (status === "PENDING_ADMIN_CONFIRMATION") return { label: "Awaiting confirmation", className: "border-[#5F636E] text-[#535766]" };
  return { label: "On the way", className: "border-[#FF905A] text-[#B33E00]" };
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

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

export function AccountPortal() {
  const router = useRouter();
  const [section, setSection] = useState<Section>("overview");
  const [loggingOut, setLoggingOut] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderTotal, setOrderTotal] = useState(0);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [loyalty, setLoyalty] = useState<LoyaltyData | null>(null);
  const [wishlistCount, setWishlistCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Deep links such as /account?section=addresses open that section directly.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("section");
    if (wanted && wanted in sectionTitles) setSection(wanted as Section);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [meResponse, addressResponse, orderResponse, couponResponse, walletResponse, loyaltyResponse, wishlistResponse] =
          await Promise.all([
            fetch("/api/account/me", { cache: "no-store" }),
            fetch("/api/account/me/addresses", { cache: "no-store" }),
            fetch("/api/account/me/orders?limit=1", { cache: "no-store" }),
            fetch("/api/account/me/coupons", { cache: "no-store" }),
            fetch("/api/account/me/wallet", { cache: "no-store" }),
            fetch("/api/account/me/loyalty", { cache: "no-store" }),
            fetch("/api/account/me/wishlist", { cache: "no-store" }),
          ]);
        if (meResponse.status === 401) {
          router.replace("/login?next=/account");
          return;
        }
        const [me, addressData, orderData, couponData, walletData, loyaltyData, wishlistData] = await Promise.all(
          [meResponse, addressResponse, orderResponse, couponResponse, walletResponse, loyaltyResponse, wishlistResponse].map(
            (response) => response.json().catch(() => ({})),
          ),
        );
        if (!meResponse.ok) throw new Error(me?.message || "Unable to load your account.");
        setProfile(me.user);
        setAddresses(addressData.addresses ?? []);
        setOrders(orderData.orders ?? []);
        setOrderTotal(orderData.pagination?.total ?? (orderData.orders ?? []).length);
        setCoupons(couponData.coupons ?? []);
        setWallet(walletData?.balancePaisa ? walletData : null);
        setLoyalty(loyaltyData?.membership ? loyaltyData : null);
        setWishlistCount((wishlistData.items ?? []).length);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Unable to load your account.");
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  async function logout() {
    if (loggingOut) return false;
    setLoggingOut(true);
    try {
      const response = await fetch("/api/auth/otp/logout", { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as { revoked?: boolean; message?: string };
      if (response.ok && data.revoked) {
        router.replace("/login");
        router.refresh();
        return true;
      }
      setError(data.message || "Could not sign out. Please try again.");
      return false;
    } catch {
      setError("Could not sign out. Please try again.");
      return false;
    } finally {
      setLoggingOut(false);
    }
  }

  function go(next: Section) {
    setSection(next);
    setNotice("");
    setError("");
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1080px] px-4 py-8 sm:px-6">
        <div className="h-16 animate-pulse rounded-[4px] bg-[#F5F5F6]" />
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-24 animate-pulse rounded-[4px] bg-[#F7F7F8]" />
          ))}
        </div>
        <p role="status" className="sr-only">
          Loading your account
        </p>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16 text-center">
        <p role="alert" className="text-[13px] text-[#535766]">
          {error || "Sign in to view your account."}
        </p>
        <Link href="/login?next=/account" className={`${pinkButton} mt-4`}>
          Sign in
        </Link>
      </div>
    );
  }

  const initials = (profile.name?.trim() || "A")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  const shared = {
    profile,
    setProfile,
    addresses,
    setAddresses,
    orders,
    orderTotal,
    coupons,
    wallet,
    loyalty,
    wishlistCount,
    notice,
    setNotice,
    error,
    setError,
    go,
    logout,
  };

  const content =
    section === "overview" ? (
      <OverviewSection {...shared} />
    ) : section === "orders" ? (
      <OrdersSection profile={profile} setError={setError} setNotice={setNotice} />
    ) : section === "coupons" ? (
      <CouponsSection coupons={coupons} />
    ) : section === "wallet" ? (
      <WalletSection wallet={wallet} />
    ) : section === "loyalty" ? (
      <LoyaltySection loyalty={loyalty} />
    ) : section === "profile" ? (
      <ProfileSection profile={profile} setProfile={setProfile} setNotice={setNotice} setError={setError} />
    ) : section === "payments" ? (
      <PaymentsSection />
    ) : section === "addresses" ? (
      <AddressesSection
        addresses={addresses}
        setAddresses={setAddresses}
        setNotice={setNotice}
        setError={setError}
      />
    ) : (
      <DeleteSection
        logout={logout}
        onClosed={() => {
          window.location.href = "/";
        }}
      />
    );

  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 sm:px-6">
      <header className="flex items-center justify-between gap-3 border-b border-[#EAEAEC] py-4">
        <div className="min-w-0">
          <h1 className="text-[18px] font-bold text-[#282C3F]">Account</h1>
          <p className="mt-0.5 truncate text-[13px] text-[#535766]">{profile.name || profile.phone || "ANAN shopper"}</p>
        </div>
        <Link
          href="/products"
          className="shrink-0 text-[11px] font-bold uppercase tracking-[.06em] text-[#C21847] transition hover:underline"
        >
          Continue shopping
        </Link>
      </header>

      <div className="lg:flex">
        <aside className="hidden w-[240px] shrink-0 border-r border-[#EAEAEC] py-6 pr-4 lg:block" aria-label="Account sections">
          <nav>
            {groups.map((group, groupIndex) => (
              <div key={group.label} className={groupIndex === 0 ? "" : "mt-4 border-t border-[#EAEAEC] pt-4"}>
                <p className="px-2.5 text-[11px] font-bold uppercase tracking-[.08em] text-[#5F636E]">{group.label}</p>
                <ul className="mt-2 space-y-0.5">
                  {group.items.map((item) => {
                    const active = section === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => go(item.id)}
                          aria-current={active ? "page" : undefined}
                          className={`flex w-full items-center gap-2 rounded-[4px] px-2.5 py-2 text-left text-[13px] transition ${
                            active
                              ? "bg-[#FFF0F4] font-bold text-[#C21847]"
                              : "font-medium text-[#535766] hover:bg-[#F5F5F6] hover:text-[#282C3F]"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? "bg-[#D61C4E] hover:bg-[#C21847]" : "bg-transparent"}`}
                            aria-hidden
                          />
                          {item.label}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        <div className="min-w-0 flex-1 py-5 lg:py-6 lg:pl-8">
          {(notice || error) && (
            <div className="mb-4 space-y-2">
              {notice ? (
                <p role="status" className="rounded-[4px] border border-[#03A685]/30 bg-[#F0FAF7] px-3.5 py-2.5 text-[12px] text-[#037A61]">
                  {notice}
                </p>
              ) : null}
              {error ? (
                <p role="alert" className="rounded-[4px] border border-[#FF3F6C]/30 bg-[#FFF5F7] px-3.5 py-2.5 text-[12px] text-[#C4244A]">
                  {error}
                </p>
              ) : null}
            </div>
          )}

          {/* Mobile: overview shows the profile card plus stacked tiles; any other
              section opens on its own with a back arrow. */}
          <div className="lg:hidden">
            {section === "overview" ? (
              <MobileOverview profile={profile} initials={initials} go={go} logout={logout} loggingOut={loggingOut} />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => go("overview")}
                  className="mb-4 inline-flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[.06em] text-[#535766]"
                >
                  <ArrowLeft size={15} aria-hidden /> Back
                </button>
                <h2 className="mb-4 text-[15px] font-bold text-[#282C3F]">{sectionTitles[section]}</h2>
                {content}
              </>
            )}
          </div>

          <div className="hidden lg:block">
            {section !== "overview" ? (
              <h2 className="mb-4 text-[15px] font-bold text-[#282C3F]">{sectionTitles[section]}</h2>
            ) : null}
            {content}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ overview */

type Shared = {
  profile: Profile;
  setProfile: (profile: Profile) => void;
  addresses: Address[];
  setAddresses: (addresses: Address[]) => void;
  orders: Order[];
  orderTotal: number;
  coupons: Coupon[];
  wallet: WalletData | null;
  loyalty: LoyaltyData | null;
  wishlistCount: number;
  notice: string;
  setNotice: (value: string) => void;
  error: string;
  setError: (value: string) => void;
  go: (section: Section) => void;
  logout: () => Promise<boolean>;
};

function MobileOverview({
  profile,
  initials,
  go,
  logout,
  loggingOut,
}: {
  profile: Profile;
  initials: string;
  go: (section: Section) => void;
  logout: () => Promise<boolean>;
  loggingOut: boolean;
}) {
  return (
    <div>
      <div className="rounded-[4px] bg-[#F5F5F6] p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-full bg-white text-[20px] font-bold text-[#C21847]">
            {initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-bold text-[#282C3F]">{profile.name || "ANAN shopper"}</p>
            <p className="mt-0.5 truncate text-[12px] text-[#535766]">{profile.email || "No email added yet"}</p>
            <p className="mt-0.5 text-[12px] text-[#535766]">{profile.phone}</p>
          </div>
        </div>
        <button type="button" onClick={() => go("profile")} className={`${outlineButton} mt-3 w-full bg-white`}>
          <Pencil size={13} aria-hidden /> Edit profile
        </button>
      </div>

      <div className="mt-5 space-y-5">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="text-[11px] font-bold uppercase tracking-[.08em] text-[#5F636E]">{group.label}</p>
            <ul className="mt-2 overflow-hidden rounded-[4px] border border-[#EAEAEC]">
              {group.items.map((item, index) => (
                <li key={item.id} className={index === 0 ? "" : "border-t border-[#EAEAEC]"}>
                  <button
                    type="button"
                    onClick={() => go(item.id)}
                    className="flex w-full items-center justify-between gap-3 bg-white px-3.5 py-3 text-left transition hover:bg-[#F5F5F6]"
                  >
                    <span className="text-[13px] font-medium text-[#282C3F]">{item.label}</span>
                    <ChevronRight size={15} className="shrink-0 text-[#5F636E]" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() => void logout()}
        disabled={loggingOut}
        aria-busy={loggingOut}
        aria-label="Sign out of your ANAN account"
        className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-[4px] border border-[#FF3F6C] px-4 py-2.5 text-[12px] font-bold uppercase tracking-[.06em] text-[#C21847] transition hover:bg-[#FFF5F7] disabled:opacity-60"
      >
        <LogOut size={14} aria-hidden />
        {loggingOut ? "Signing out…" : "Logout"}
      </button>
    </div>
  );
}

function OverviewSection({ profile, orders, orderTotal, coupons, wallet, addresses, wishlistCount, go, logout }: Shared) {
  const latest = orders[0];
  const cards: Array<{ label: string; detail: string; onClick: () => void }> = [
    {
      label: "Orders",
      detail: orderTotal ? `${orderTotal} order${orderTotal === 1 ? "" : "s"} placed` : "No orders yet",
      onClick: () => go("orders"),
    },
    {
      label: "Collections & Wishlist",
      detail: `${wishlistCount} saved item${wishlistCount === 1 ? "" : "s"}`,
      onClick: () => go("orders"),
    },
    {
      label: "Wallet",
      detail: wallet ? `${formatTaka(wallet.balancePaisa)} refund credit (not spendable yet)` : "No balance yet",
      onClick: () => go("wallet"),
    },
    {
      label: "Addresses",
      detail: addresses.length ? `${addresses.length} saved address${addresses.length === 1 ? "" : "es"}` : "Add a delivery address",
      onClick: () => go("addresses"),
    },
    {
      label: "Coupons",
      detail: coupons.length ? `${coupons.length} code${coupons.length === 1 ? "" : "s"} available` : "No codes right now",
      onClick: () => go("coupons"),
    },
    {
      label: "Profile",
      detail: profile.email || "Add your email address",
      onClick: () => go("profile"),
    },
  ];
  const displayInitials = (profile.name?.trim() || "A")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  return (
    <div>
      <section className="rounded-[4px] bg-[#F5F5F6] p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-full bg-white text-[22px] font-bold text-[#C21847]">
            {displayInitials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold text-[#282C3F]">{profile.name || "ANAN shopper"}</p>
            <p className="mt-0.5 truncate text-[13px] text-[#535766]">{profile.email || "No email added yet"}</p>
            <p className="mt-0.5 text-[12px] text-[#535766]">{profile.phone}</p>
          </div>
          <button type="button" onClick={() => go("profile")} className={`${outlineButton} shrink-0 bg-white`}>
            <Pencil size={13} aria-hidden /> Edit Profile
          </button>
        </div>
      </section>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.onClick}
            className="group rounded-[4px] border border-[#EAEAEC] bg-white p-4 text-left transition hover:shadow-[0_2px_12px_rgba(0,0,0,0.06)]"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F] group-hover:text-[#C21847]">
                {card.label}
              </p>
              <ChevronRight size={14} className="shrink-0 text-[#5F636E] transition group-hover:text-[#C21847]" aria-hidden />
            </div>
            <p className="mt-2 line-clamp-2 text-[12px] leading-5 text-[#535766]">{card.detail}</p>
          </button>
        ))}
      </div>

      {latest ? (
        <section className="mt-4 rounded-[4px] border border-[#EAEAEC] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F]">Latest order</h3>
            <Link href={`/orders/${latest.id}`} className="text-[11px] font-bold uppercase tracking-[.06em] text-[#C21847] hover:underline">
              Track order
            </Link>
          </div>
          <p className="mt-2 font-mono text-[11px] text-[#535766]">{latest.id}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#535766]">
            <span>{formatDate(latest.createdAt)}</span>
            <span aria-hidden>·</span>
            <span className="font-bold text-[#282C3F]">{formatTaka(latest.totalPaisa)}</span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[.04em] ${orderBadge(latest.status).className}`}
            >
              {orderBadge(latest.status).label}
            </span>
          </div>
        </section>
      ) : null}

      <button
        type="button"
        onClick={() => void logout()}
        className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-[4px] border border-[#FF3F6C] px-4 py-2.5 text-[12px] font-bold uppercase tracking-[.06em] text-[#C21847] transition hover:bg-[#FFF5F7]"
      >
        <LogOut size={14} aria-hidden /> Logout
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------- orders */

function OrdersSection({
  profile,
  setError,
  setNotice,
}: {
  profile: Profile;
  setError: (value: string) => void;
  setNotice: (value: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [status, setStatus] = useState<OrderHistoryStatus>("ALL");
  const [period, setPeriod] = useState<OrderHistoryPeriod>("ALL");
  const [page, setPage] = useState(1);
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [data, setData] = useState<{
    orders: Order[];
    pagination: OrderHistoryPagination | null;
    counts: OrderHistoryCounts | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Server-side search with a short debounce; every filter resets to page 1.
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === search) return;
    const timer = setTimeout(() => {
      setSearch(trimmed);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, search]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const qs = orderHistoryQuery({ status, search, period, sort: "newest", page });
    setLoading(true);
    setLoadError("");
    void (async () => {
      try {
        const response = await fetch(`/api/account/me/orders${qs ? `?${qs}` : ""}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || "Unable to load your orders.");
        if (!active) return;
        setData({
          orders: payload.orders ?? [],
          pagination: payload.pagination ?? null,
          counts: payload.counts ?? null,
        });
      } catch (cause) {
        if (!active || (cause instanceof Error && cause.name === "AbortError")) return;
        setLoadError(cause instanceof Error ? cause.message : "Unable to load your orders.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [status, search, period, page]);

  const orders = data?.orders ?? [];
  const totalOrders = data?.counts?.all ?? orders.length;
  const range = orderHistoryRange(data?.pagination);
  const filtersActive = hasActiveOrderHistoryFilters({ status, search, period });

  function clearFilters() {
    setStatus("ALL");
    setPeriod("ALL");
    setQuery("");
    setSearch("");
    setPage(1);
  }

  if (openOrder) {
    return (
      <OrderDetail
        orderId={openOrder}
        profile={profile}
        setError={setError}
        setNotice={setNotice}
        onBack={() => setOpenOrder(null)}
      />
    );
  }

  return (
    <div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#5F636E]" aria-hidden />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by order ID, brand or item"
            aria-label="Search orders"
            className={`${field} pl-9`}
          />
        </div>
        <button
          type="button"
          onClick={() => setShowFilters((value) => !value)}
          aria-expanded={showFilters}
          className={`${outlineButton} shrink-0 ${showFilters || status !== "ALL" || period !== "ALL" ? "border-[#FF3F6C] text-[#C21847]" : ""}`}
        >
          Filter
        </button>
      </div>

      {showFilters ? (
        <div className="mt-3 rounded-[4px] border border-[#EAEAEC] p-3.5">
          <p className="text-[10.5px] font-bold uppercase tracking-[.08em] text-[#5F636E]">Status</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(
              [
                ["ALL", "All"],
                ["ON_THE_WAY", "On the way"],
                ["DELIVERED", "Delivered"],
                ["CANCELLED", "Cancelled"],
                ["RETURNED", "Returned"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setStatus(value);
                  setPage(1);
                }}
                aria-pressed={status === value}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                  status === value ? "border-[#FF3F6C] bg-[#FFF0F4] text-[#C21847]" : "border-[#D4D5D9] text-[#535766]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-[10.5px] font-bold uppercase tracking-[.08em] text-[#5F636E]">Time</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(
              [
                ["ALL", "All time"],
                ["30", "Last 30 days"],
                ["180", "Last 6 months"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setPeriod(value);
                  setPage(1);
                }}
                aria-pressed={period === value}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                  period === value ? "border-[#FF3F6C] bg-[#FFF0F4] text-[#C21847]" : "border-[#D4D5D9] text-[#535766]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {loadError ? (
        <p role="alert" className="mt-4 rounded-[4px] border border-[#FF3F6C]/30 bg-[#FFF5F7] px-3.5 py-2.5 text-[12px] text-[#C4244A]">
          {loadError}
        </p>
      ) : null}

      {range || filtersActive ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5F636E]">
          <p role="status" aria-live="polite">
            {range ? `Showing ${range.from}–${range.to} of ${range.total} order${range.total === 1 ? "" : "s"}` : loading ? "Loading orders…" : "No orders match"}
            {loading && data ? " · Updating…" : ""}
          </p>
          {filtersActive ? (
            <button type="button" onClick={clearFilters} className="font-bold text-[#C21847] hover:underline">
              Clear filters
            </button>
          ) : null}
        </div>
      ) : null}

      {loading && !data ? (
        <div className="mt-4 space-y-2" aria-hidden>
          {[0, 1].map((index) => (
            <div key={index} className="h-24 animate-pulse rounded-[4px] bg-[#F5F5F6]" />
          ))}
        </div>
      ) : !orders.length ? (
        <div className="mt-4 rounded-[4px] border border-dashed border-[#D4D5D9] px-5 py-12 text-center">
          <Package className="mx-auto text-[#BFC0C6]" size={24} aria-hidden />
          <p className="mt-2.5 text-[13px] font-bold text-[#282C3F]">
            {totalOrders ? "No orders match this search or filter" : "You have not placed an order yet"}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[11.5px] leading-5 text-[#5F636E]">
            {totalOrders
              ? "Try clearing the search box or switching the status and time filters."
              : "When you place your first order it will appear here with live tracking."}
          </p>
          {totalOrders ? (
            <button type="button" onClick={clearFilters} className={`${pinkButton} mt-4`}>
              Clear filters
            </button>
          ) : (
            <Link href="/products" className={`${pinkButton} mt-4`}>
              Start shopping
            </Link>
          )}
        </div>
      ) : (
        <>
        <ul className={`mt-4 space-y-3 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          {orders.map((order) => {
            const badge = orderBadge(order.status);
            return (
              <li key={order.id} className="overflow-hidden rounded-[4px] border border-[#EAEAEC]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAEAEC] px-3.5 py-2.5">
                  <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[.05em] ${badge.className}`}>
                    {badge.label}
                  </span>
                  <span className="text-[11px] text-[#5F636E]">{formatDate(order.createdAt)}</span>
                </div>
                <div className="divide-y divide-[#F2F2F4]">
                  {order.sellerOrders.map((seller) => (
                    <div key={seller.id}>
                      {seller.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setOpenOrder(order.id)}
                          className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-[#FAFAFB]"
                        >
                          <span className="grid h-[80px] w-[60px] shrink-0 place-items-center overflow-hidden rounded-[2px] bg-[#F5F5F6]">
                            {item.image?.url ? (
                              <img src={item.image.url} alt={item.image.altText} className="h-full w-full object-cover" loading="lazy" />
                            ) : (
                              <Package size={18} className="text-[#BFC0C6]" aria-hidden />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[10.5px] font-bold uppercase tracking-[.06em] text-[#5F636E]">
                              {seller.storeName ?? "ANAN seller"}
                            </span>
                            <span className="mt-0.5 block truncate text-[13px] font-medium text-[#282C3F]">
                              {item.productNameEn}
                            </span>
                            <span className="mt-0.5 block text-[11.5px] text-[#535766]">
                              Qty {item.quantity} · {formatTaka(item.lineTotalPaisa)}
                            </span>
                          </span>
                          <ChevronRight size={17} className="shrink-0 text-[#5F636E]" aria-hidden />
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-[#EAEAEC] px-3.5 py-2.5">
                  <span className="font-mono text-[10.5px] text-[#5F636E]">{order.id}</span>
                  <span className="text-[12.5px] font-bold text-[#282C3F]">{formatTaka(order.totalPaisa)}</span>
                </div>
                <div className="grid grid-cols-2 divide-x divide-[#EAEAEC] border-t border-[#EAEAEC]">
                  <Link
                    href={`/orders/${order.id}`}
                    className="py-2.5 text-center text-[11px] font-bold uppercase tracking-[.06em] text-[#535766] transition hover:text-[#C21847]"
                  >
                    Order details
                  </Link>
                  <Link
                    href={`/orders/${order.id}`}
                    className="py-2.5 text-center text-[11px] font-bold uppercase tracking-[.06em] text-[#535766] transition hover:text-[#C21847]"
                  >
                    Return
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
        {data?.pagination && data.pagination.total > 0 ? (
          <nav className="mt-4 flex items-center justify-between gap-3" aria-label="Account order history pages">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page <= 1 || loading}
              className={`${outlineButton} disabled:opacity-40`}
            >
              Previous
            </button>
            <span className="text-[11px] text-[#5F636E]">
              Page {data.pagination.page} of {Math.max(1, data.pagination.totalPages)}
            </span>
            <button
              type="button"
              onClick={() => setPage((current) => current + 1)}
              disabled={!data.pagination.hasMore || loading}
              className={`${outlineButton} disabled:opacity-40`}
            >
              Next
            </button>
          </nav>
        ) : null}
        </>
      )}
    </div>
  );
}

const stepOrder = ["PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE", "PROCESSING", "SHIPPED", "DELIVERED"];
const stepLabels: Record<string, string> = {
  PENDING_ADMIN_CONFIRMATION: "Order placed",
  PENDING_SELLER_ACCEPTANCE: "Seller notified",
  PROCESSING: "Processing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
};

function OrderDetail({
  orderId,
  profile,
  setError,
  setNotice,
  onBack,
}: {
  orderId: string;
  profile: Profile;
  setError: (value: string) => void;
  setNotice: (value: string) => void;
  onBack: () => void;
}) {
  const [order, setOrder] = useState<(Order & { addressSnapshot?: Record<string, string | null> }) | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch(`/api/account/me/orders/${orderId}`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to load this order.");
        setOrder(data.order);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Unable to load this order.");
      } finally {
        setLoading(false);
      }
    })();
  }, [orderId, setError]);

  function downloadInvoice() {
    if (!order) return;
    const rows = order.sellerOrders
      .flatMap((seller) =>
        seller.items.map(
          (item) =>
            `<tr><td>${escapeHtml(item.productNameEn)}</td><td>${item.quantity}</td><td>${formatTaka(item.unitPricePaisa)}</td><td>${formatTaka(item.lineTotalPaisa)}</td></tr>`,
        ),
      )
      .join("");
    const address = order.addressSnapshot ?? {};
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>ANAN invoice ${escapeHtml(order.id)}</title>
<style>
body{font-family:ui-sans-serif,system-ui,sans-serif;color:#282C3F;padding:32px;font-size:13px}
h1{font-size:18px;margin:0 0 2px}p{margin:0 0 4px;color:#535766}
table{width:100%;border-collapse:collapse;margin-top:18px}
th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #EAEAEC;font-size:12px}
th{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#5F636E}
.total{margin-top:16px;text-align:right;font-weight:700}
</style></head><body>
<h1>ANAN</h1>
<p>Invoice for order ${escapeHtml(order.id)}</p>
<p>Placed ${escapeHtml(formatDate(order.createdAt))} · ${escapeHtml(prettyStatus(order.status))} · Cash on delivery</p>
<p>Billed to ${escapeHtml(profile.name || "Customer")}${profile.phone ? ` · ${escapeHtml(profile.phone)}` : ""}</p>
<p>Ship to ${escapeHtml([address.recipientName, address.addressLine, address.area, address.upazila, address.district, address.division].filter(Boolean).join(", "))}</p>
<table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Line total</th></tr></thead><tbody>${rows}</tbody></table>
<p class="total">Total paid on delivery: ${escapeHtml(formatTaka(order.totalPaisa))}</p>
</body></html>`;
    const invoiceWindow = window.open("", "_blank", "width=820,height=900");
    if (!invoiceWindow) {
      setNotice("");
      setError("Your browser blocked the invoice window. Allow pop-ups for this site and try again.");
      return;
    }
    invoiceWindow.document.write(html);
    invoiceWindow.document.close();
    invoiceWindow.focus();
    invoiceWindow.print();
    toast("Invoice opened — ready to print or save as PDF");
  }

  if (loading) {
    return <div className="h-40 animate-pulse rounded-[4px] bg-[#F5F5F6]" />;
  }
  if (!order) {
    return (
      <button type="button" onClick={onBack} className={outlineButton}>
        <ArrowLeft size={14} aria-hidden /> Back to orders
      </button>
    );
  }

  const cancelled = order.status === "CANCELLED";
  const currentStep = stepOrder.indexOf(order.status);

  return (
    <div>
      <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[.06em] text-[#535766]">
        <ArrowLeft size={15} aria-hidden /> All orders
      </button>

      <div className="rounded-[4px] border border-[#EAEAEC] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[11px] text-[#535766]">{order.id}</p>
            <p className="mt-1 text-[13px] font-bold text-[#282C3F]">{formatTaka(order.totalPaisa)}</p>
            {order.discountPaisa && order.discountPaisa !== "0" ? (
              <p className="mt-0.5 text-[11.5px] font-semibold text-[#03A685]">
                Discount saved: −{formatTaka(order.discountPaisa)}{order.promoCode ? ` (${order.promoCode})` : ""}
              </p>
            ) : null}
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[.05em] ${orderBadge(order.status).className}`}
          >
            {orderBadge(order.status).label}
          </span>
        </div>

        <ol className="mt-4 space-y-0">
          {stepOrder.map((step, index) => {
            const done = !cancelled && index <= currentStep;
            const isLast = index === stepOrder.length - 1;
            return (
              <li key={step} className="relative flex gap-3 pb-4 last:pb-0">
                {!isLast ? (
                  <span
                    className={`absolute left-[5px] top-3 h-full w-0.5 ${done && index < currentStep ? "bg-[#03A685]" : "bg-[#D4D5D9]"}`}
                    aria-hidden
                  />
                ) : null}
                <span
                  className={`relative z-10 mt-1 h-3 w-3 shrink-0 rounded-full ${done ? "bg-[#03A685]" : "bg-[#D4D5D9]"}`}
                  aria-hidden
                />
                <span className={`text-[12.5px] ${done ? "font-bold text-[#282C3F]" : "text-[#5F636E]"}`}>
                  {stepLabels[step]}
                </span>
              </li>
            );
          })}
        </ol>
        {cancelled ? <p className="mt-1 text-[12px] font-semibold text-[#FF5722]">This order was cancelled.</p> : null}

        {order.history?.length ? (
          <div className="mt-4 border-t border-[#EAEAEC] pt-3">
            <p className="text-[10.5px] font-bold uppercase tracking-[.08em] text-[#5F636E]">Order history</p>
            <ol className="mt-2 space-y-2">
              {order.history.map((entry) => (
                <li key={entry.id} className="text-[11.5px] text-[#535766]">
                  <span className="font-semibold text-[#282C3F]">{entry.title}</span> · {formatDateTime(entry.at)} · {entry.actor}
                  {entry.detail ? <span className="block text-[11px] text-[#5F636E]">{entry.detail}</span> : null}
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        <button type="button" onClick={downloadInvoice} className={`${outlineButton} mt-4 w-full`}>
          <Download size={14} aria-hidden /> Download invoice
        </button>
      </div>

      <div className="mt-4 space-y-3">
        {order.sellerOrders.map((seller) => (
          <div key={seller.id} className="rounded-[4px] border border-[#EAEAEC] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">
                {seller.storeName ?? "ANAN seller"}
              </p>
              <span className="text-[11px] text-[#535766]">{prettyStatus(seller.status)}</span>
            </div>
            <ul className="mt-2 divide-y divide-[#F2F2F4]">
              {seller.items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-2.5">
                  <span className="grid h-[80px] w-[60px] shrink-0 place-items-center overflow-hidden rounded-[2px] bg-[#F5F5F6]">
                    {item.image?.url ? (
                      <img src={item.image.url} alt={item.image.altText} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <Package size={18} className="text-[#BFC0C6]" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium text-[#282C3F]">{item.productNameEn}</span>
                    <span className="mt-0.5 block text-[11.5px] text-[#535766]">
                      Qty {item.quantity} · {formatTaka(item.unitPricePaisa)} each
                    </span>
                  </span>
                  <span className="shrink-0 text-[12.5px] font-bold text-[#282C3F]">{formatTaka(item.lineTotalPaisa)}</span>
                </li>
              ))}
            </ul>
            {seller.shipment ? (
              <div className="mt-2 rounded-[4px] bg-[#F5F5F6] p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#5F636E]">
                  {seller.shipment.courierName ?? "Delivery"}{seller.shipment.trackingNumber ? ` · ${seller.shipment.trackingNumber}` : ""}
                  {seller.shipment.providerStatus ? ` · ${seller.shipment.providerStatus}` : ""}
                </p>
                {seller.shipment.trackingUrl ? (
                  <p className="mt-1 text-[11px]">
                    <a href={seller.shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#C21847] underline">Track with the courier</a>
                  </p>
                ) : null}
                {seller.shipment.events?.length ? (
                  <ul className="mt-1.5 space-y-1">
                    {seller.shipment.events.map((event) => (
                      <li key={event.id} className="text-[11px] text-[#535766]">
                        <span className="font-semibold text-[#282C3F]">{prettyStatus(event.status)}</span> · {formatDateTime(event.occurredAt)}
                        {event.note || event.description ? ` · ${event.note ?? event.description}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {seller.paymentProof?.posted ? (
              <div className="mt-2 rounded-[4px] border border-[#EAEAEC] p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#5F636E]">Payment receipt</p>
                <dl className="mt-1 space-y-0.5 text-[11.5px] text-[#535766]">
                  <div className="flex justify-between"><dt>Paid for this store</dt><dd className="font-semibold text-[#282C3F]">{formatTaka(seller.paymentProof.paidPaisa)}</dd></div>
                  <div className="flex justify-between"><dt>Delivery fee inside it</dt><dd>{formatTaka(seller.paymentProof.deliveryFeePaisa)}</dd></div>
                  {seller.paymentProof.discountPaisa && seller.paymentProof.discountPaisa !== "0" ? (
                    <div className="flex justify-between"><dt>Discount saved{seller.paymentProof.promoCode ? ` (${seller.paymentProof.promoCode})` : ""}</dt><dd className="font-semibold text-[#03A685]">−{formatTaka(seller.paymentProof.discountPaisa)}</dd></div>
                  ) : null}
                  {seller.paymentProof.platformFundedDiscountPaisa && seller.paymentProof.platformFundedDiscountPaisa !== "0" ? (
                    <div className="flex justify-between"><dt>ANAN paid from points / platform offer</dt><dd className="font-semibold text-[#03A685]">−{formatTaka(seller.paymentProof.platformFundedDiscountPaisa)}</dd></div>
                  ) : null}
                  {seller.paymentProof.refundedPaisa !== "0" ? (
                    <div className="flex justify-between"><dt>Refunded</dt><dd className="font-semibold text-[#03A685]">{formatTaka(seller.paymentProof.refundedPaisa)}</dd></div>
                  ) : null}
                </dl>
                <p className="mt-1 text-[10.5px] text-[#5F636E]">
                  {seller.paymentProof.checked ? "Checked: the amounts add up." : "This receipt is under review. Our team will contact you if a figure changes."}
                </p>
              </div>
            ) : null}
            {seller.returnRequest ? (
              <p className="mt-2 text-[11px] text-[#535766]">Return request: {prettyStatus(seller.returnRequest.status)}</p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- coupons */

function CouponsSection({ coupons }: { coupons: Coupon[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [collected, setCollected] = useState<Record<string, boolean>>({});
  const [wallet, setWallet] = useState<CouponWallet | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/promotions/wallet", { cache: "no-store" });
        if (!response.ok) return;
        setWallet((await response.json()) as CouponWallet);
      } catch {
        // The offers list still works when the wallet read is unavailable.
      }
    })();
  }, []);

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast("Coupon code copied");
      setCopied(code);
      window.setTimeout(() => setCopied((value) => (value === code ? null : value)), 1600);
    } catch {
      setCopied(null);
    }
  }

  async function collect(coupon: Coupon) {
    setBusyCode(coupon.code);
    setNotice("");
    try {
      const response = await fetch("/api/promotions/wallet/collect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: coupon.code }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Could not collect this coupon.");
      setCollected((current) => ({ ...current, [coupon.code]: true }));
      toast(payload.message || "Coupon added to your wallet");
      const refreshed = await fetch("/api/promotions/wallet", { cache: "no-store" });
      if (refreshed.ok) setWallet((await refreshed.json()) as CouponWallet);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not collect this coupon.", "error");
    } finally {
      setBusyCode(null);
    }
  }

  return (
    <div>
      <p className="rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#535766]">
        Apply a code at checkout — the server recalculates the discount and checks its limits, so the price you see is final.
      </p>
      {notice ? <p className="mt-3 rounded-[4px] bg-[#E9F8F3] px-3 py-2 text-[11.5px] font-semibold text-[#0b6b56]">{notice}</p> : null}

      {!coupons.length ? (
        <div className="mt-4 rounded-[4px] border border-dashed border-[#D4D5D9] px-5 py-12 text-center">
          <BadgePercent className="mx-auto text-[#BFC0C6]" size={24} aria-hidden />
          <p className="mt-2.5 text-[13px] font-bold text-[#282C3F]">No coupons are active right now</p>
          <p className="mx-auto mt-1 max-w-sm text-[11.5px] leading-5 text-[#5F636E]">
            New promotion codes appear here as soon as they go live.
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {coupons.map((coupon) => (
            <li key={coupon.id} className="overflow-hidden rounded-[4px] border border-[#EAEAEC]">
              <div className="flex">
                <div className="flex w-[132px] shrink-0 flex-col justify-center border-r border-dashed border-[#D4D5D9] bg-[#F8FDFB] px-3 py-4">
                  <p className="text-[20px] font-bold leading-none text-[#03A685]">
                    {coupon.discountType === "PERCENT" ? `${coupon.discountValue}%` : formatTaka(coupon.discountValue)}
                  </p>
                  <p className="mt-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#03A685]">Off</p>
                </div>
                <div className="min-w-0 flex-1 px-3.5 py-3">
                  <p className="text-[13px] font-bold text-[#282C3F]">{coupon.title}</p>
                  {coupon.description ? (
                    <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">{coupon.description}</p>
                  ) : null}
                  <dl className="mt-2 space-y-0.5 text-[11px] text-[#535766]">
                    <div className="flex justify-between gap-2">
                      <dt>Minimum spend</dt>
                      <dd className="font-semibold text-[#282C3F]">{formatTaka(coupon.minSpendPaisa)}</dd>
                    </div>
                    {coupon.maxDiscountPaisa ? (
                      <div className="flex justify-between gap-2">
                        <dt>Maximum saving</dt>
                        <dd className="font-semibold text-[#282C3F]">{formatTaka(coupon.maxDiscountPaisa)}</dd>
                      </div>
                    ) : null}
                    <div className="flex justify-between gap-2">
                      <dt>Expires</dt>
                      <dd className="font-semibold text-[#282C3F]">{coupon.expiresAt ? formatDate(coupon.expiresAt) : "No expiry"}</dd>
                    </div>
                  </dl>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-dashed border-[#D4D5D9] px-3.5 py-2.5">
                <code className="font-mono text-[12px] font-bold tracking-[.08em] text-[#282C3F]">{coupon.code}</code>
                <span className="flex items-center gap-3">
                  {coupon.collected || collected[coupon.code] ? (
                    <span className="text-[10px] font-bold uppercase tracking-[.06em] text-[#03A685]">In your wallet</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void collect(coupon)}
                      disabled={busyCode === coupon.code}
                      className="text-[10.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:underline disabled:opacity-50"
                    >
                      {busyCode === coupon.code ? "Collecting…" : "Collect"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void copy(coupon.code)}
                    className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#C21847] transition hover:underline"
                  >
                    {copied === coupon.code ? <Check size={12} aria-hidden /> : <BadgePercent size={12} aria-hidden />}
                    {copied === coupon.code ? "Copied" : "Copy code"}
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {wallet?.used?.length ? (
        <div className="mt-6">
          <p className="text-[11px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">Used coupons</p>
          <ul className="mt-2 divide-y divide-[#F2F2F4] rounded-[4px] border border-[#EAEAEC]">
            {wallet.used.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate font-mono text-[11.5px] font-bold text-[#282C3F]">{row.code ?? "Promotion"}</span>
                  <span className="block text-[10px] text-[#5F636E]">{row.label} · {formatDate(row.usedAt)}</span>
                </span>
                <span className="shrink-0 text-[11px] font-bold text-[#03A685]">−{formatTaka(row.discountPaisa)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {wallet?.expired?.length ? (
        <div className="mt-6">
          <p className="text-[11px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">Expired coupons</p>
          <ul className="mt-2 divide-y divide-[#F2F2F4] rounded-[4px] border border-[#EAEAEC]">
            {wallet.expired.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="font-mono text-[11.5px] font-bold text-[#5F636E] line-through">{row.code}</span>
                <span className="text-[10px] font-bold uppercase text-[#5F636E]">{row.reason === "REVOKED" ? "Revoked" : "Expired"}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------- wallet */

function WalletSection({ wallet }: { wallet: WalletData | null }) {
  const [platform, setPlatform] = useState<CapabilityOverviewLike>(null);
  useEffect(() => {
    void fetch("/api/platform", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => { if (payload) setPlatform(payload as CapabilityOverviewLike); })
      .catch(() => undefined);
  }, []);
  if (!wallet) {
    return <div className="h-32 animate-pulse rounded-[4px] bg-[#F5F5F6]" />;
  }
  return (
    <div>
      <section className="rounded-[4px] bg-[#F5F5F6] p-4 sm:p-5">
        <p className="text-[10.5px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Refund credit balance (not spendable yet)</p>
        <p className="mt-1 text-[28px] font-bold leading-none text-[#282C3F]">{formatTaka(wallet.balancePaisa)}</p>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11.5px] text-[#535766]">
          <span>
            Credited <span className="font-bold text-[#03A685]">{formatTaka(wallet.creditedPaisa)}</span>
          </span>
          <span>
            Debited <span className="font-bold text-[#C21847]">{formatTaka(wallet.debitedPaisa)}</span>
          </span>
        </div>
        <p className="mt-2.5 text-[11px] leading-5 text-[#5F636E]">{wallet.notice}</p>
      </section>

      <div className="mt-4 overflow-hidden rounded-[4px] border border-[#EAEAEC]">
        <div className="flex items-center justify-between gap-2 border-b border-[#EAEAEC] px-3.5 py-2.5">
          <h3 className="text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F]">Transactions</h3>
          <span className="text-[10.5px] text-[#5F636E]">{wallet.transactions.length}</span>
        </div>
        {!wallet.transactions.length ? (
          <div className="px-5 py-10 text-center">
            <WalletIcon className="mx-auto text-[#BFC0C6]" size={22} aria-hidden />
            <p className="mt-2 text-[12.5px] font-bold text-[#282C3F]">No wallet activity yet</p>
            <p className="mx-auto mt-1 max-w-sm text-[11.5px] leading-5 text-[#5F636E]">
              Refunds and credits will show up here with the amount and date.
            </p>
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-[#EAEAEC] text-left">
                <th className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-[.06em] text-[#5F636E]">Date</th>
                <th className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-[.06em] text-[#5F636E]">Detail</th>
                <th className="px-3.5 py-2 text-right text-[10px] font-bold uppercase tracking-[.06em] text-[#5F636E]">Amount</th>
              </tr>
            </thead>
            <tbody>
              {wallet.transactions.map((entry) => (
                <tr key={entry.id} className="border-b border-[#F2F2F4] last:border-b-0">
                  <td className="whitespace-nowrap px-3.5 py-2.5 text-[11.5px] text-[#535766]">{formatDate(entry.createdAt)}</td>
                  <td className="px-3.5 py-2.5 text-[12px] text-[#282C3F]">{entry.description}</td>
                  <td
                    className={`whitespace-nowrap px-3.5 py-2.5 text-right text-[12px] font-bold ${
                      entry.type === "CREDIT" ? "text-[#03A685]" : "text-[#C21847]"
                    }`}
                  >
                    {entry.type === "CREDIT" ? "+" : "−"}
                    {formatTaka(entry.amountPaisa)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <p className="mt-3 text-[11px] leading-5 text-[#5F636E]">{walletNotice(platform)}</p>
    </div>
  );
}

/* ------------------------------------------------------------------- loyalty */

function LoyaltySection({ loyalty }: { loyalty: LoyaltyData | null }) {
  if (!loyalty) {
    return <div className="h-32 animate-pulse rounded-[4px] bg-[#F5F5F6]" />;
  }
  return (
    <div>
      <section className="rounded-[4px] bg-[#F5F5F6] p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Loyalty points</p>
            <p className="mt-1 text-[26px] font-bold leading-none text-[#282C3F]">{loyalty.membership.pointsBalance}</p>
          </div>
          <span className="rounded-full border border-[#03A685] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[.06em] text-[#03A685]">
            {prettyStatus(loyalty.membership.tier)}
          </span>
        </div>
        <p className="mt-3 text-[11.5px] text-[#535766]">
          Lifetime spend <span className="font-bold text-[#282C3F]">{formatTaka(loyalty.membership.lifetimeSpendPaisa)}</span>
        </p>
        {loyalty.membership.nextTier ? (
          <p className="mt-1 text-[11.5px] text-[#535766]">
            {formatTaka(loyalty.membership.spendToNextTierPaisa)} more to reach{" "}
            <span className="font-bold text-[#282C3F]">{prettyStatus(loyalty.membership.nextTier)}</span>
          </p>
        ) : (
          <p className="mt-1 text-[11.5px] text-[#535766]">You are on the highest tier.</p>
        )}
        <p className="mt-2 text-[11px] text-[#5F636E]">Earning rule: {loyalty.membership.earnRule}.</p>
      </section>

      <div className="mt-4 rounded-[4px] border border-[#EAEAEC]">
        <h3 className="border-b border-[#EAEAEC] px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F]">
          Points history
        </h3>
        {!loyalty.ledger.length ? (
          <div className="px-5 py-10 text-center">
            <Sparkles className="mx-auto text-[#BFC0C6]" size={22} aria-hidden />
            <p className="mt-2 text-[12.5px] font-bold text-[#282C3F]">No points earned yet</p>
            <p className="mx-auto mt-1 max-w-sm text-[11.5px] leading-5 text-[#5F636E]">
              Points are credited once a seller order is delivered.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#F2F2F4]">
            {loyalty.ledger.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium text-[#282C3F]">{entry.description}</p>
                  <p className="mt-0.5 text-[10.5px] text-[#5F636E]">{formatDate(entry.createdAt)}</p>
                </div>
                <span className={`shrink-0 text-[12px] font-bold ${entry.points >= 0 ? "text-[#03A685]" : "text-[#C21847]"}`}>
                  {entry.points >= 0 ? "+" : ""}
                  {entry.points} pts
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
        {loyalty.tierBenefits.map((tier) => (
          <div key={tier.tier} className="rounded-[4px] border border-[#EAEAEC] p-3">
            <p className="text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">{prettyStatus(tier.tier)}</p>
            <p className="mt-0.5 text-[10.5px] text-[#5F636E]">From {formatTaka(tier.minimumSpendPaisa)} lifetime spend</p>
            <ul className="mt-1.5 space-y-1">
              {tier.benefits.map((benefit) => (
                <li key={benefit} className="flex gap-1.5 text-[11px] leading-4 text-[#535766]">
                  <Check size={12} className="mt-0.5 shrink-0 text-[#03A685]" aria-hidden />
                  {benefit}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- profile */

function ProfileSection({
  profile,
  setProfile,
  setNotice,
  setError,
}: {
  profile: Profile;
  setProfile: (profile: Profile) => void;
  setNotice: (value: string) => void;
  setError: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: profile.name ?? "", email: profile.email ?? "" });

  const rows = [
    { label: "Full name", value: profile.name || "Not added", verified: Boolean(profile.name) },
    { label: "Email address", value: profile.email || "Not added", verified: Boolean(profile.email && profile.emailVerifiedAt) },
    { label: "Mobile number", value: profile.phone || "Not added", verified: Boolean(profile.phone && profile.phoneVerifiedAt) },
    ...(profile.role ? [{ label: "Account type", value: profile.role.charAt(0) + profile.role.slice(1).toLowerCase(), verified: false }] : []),
    { label: "Member since", value: formatDate(profile.createdAt), verified: false },
  ];

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/account/me", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          ...(form.email.trim() ? { email: form.email.trim() } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to update your profile.");
      setProfile({ ...profile, ...data.user });
      toast(data.message || "Profile saved");
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update your profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <dl className="overflow-hidden rounded-[4px] border border-[#EAEAEC]">
        {rows.map((row, index) => (
          <div
            key={row.label}
            className={`flex items-start justify-between gap-3 px-3.5 py-3 ${index === 0 ? "" : "border-t border-[#EAEAEC]"}`}
          >
            <div className="min-w-0">
              <dt className="text-[10px] font-bold uppercase tracking-[.08em] text-[#5F636E]">{row.label}</dt>
              <dd className="mt-0.5 break-words text-[12.5px] font-medium text-[#282C3F]">{row.value}</dd>
            </div>
            {row.verified ? (
              <Check size={15} className="mt-1 shrink-0 text-[#03A685]" aria-label="Verified" />
            ) : null}
          </div>
        ))}
      </dl>

      {editing ? (
        <form onSubmit={save} className="mt-4 rounded-[4px] border border-[#EAEAEC] p-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[.08em] text-[#5F636E]">Full name</span>
              <input
                required
                minLength={2}
                maxLength={100}
                value={form.name}
                onChange={(event) => setForm((value) => ({ ...value, name: event.target.value }))}
                className={`${field} mt-1`}
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-[.08em] text-[#5F636E]">Email address</span>
              <input
                type="email"
                value={form.email}
                onChange={(event) => setForm((value) => ({ ...value, email: event.target.value }))}
                placeholder="you@example.com"
                className={`${field} mt-1`}
              />
            </label>
          </div>
          <p className="mt-2 text-[10.5px] leading-4 text-[#5F636E]">
            Adding a new email clears its verified status until it is verified again. Mobile number is edited
            below — a new number needs a fresh OTP before your next order.
          </p>
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={saving} className={pinkButton}>
              {saving ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Check size={14} aria-hidden />}
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className={outlineButton}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setEditing(true)} className={`${pinkButton} mt-4 w-full`}>
          <Pencil size={14} aria-hidden /> Edit
        </button>
      )}
      <div className="mt-4">
        <ChangePhoneForm
          currentPhone={profile.phone}
          hasPassword={profile.hasPassword !== false}
          onSaved={() => {
            void fetch("/api/account/me", { cache: "no-store" })
              .then((response) => (response.ok ? response.json() : null))
              .then((data) => { if (data?.user) setProfile({ ...profile, ...data.user }); })
              .catch(() => undefined);
          }}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ payments */

function PaymentsSection() {
  const [commerce, setCommerce] = useState<CommercePolicy | null>(null);
  useEffect(() => {
    void fetch("/api/platform/commerce-policy")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data) setCommerce(data as CommercePolicy); })
      .catch(() => undefined);
  }, []);
  const available = commerce?.payments.filter((method) => method.available) ?? [];
  const paymentText = paymentSummary(commerce);
  return (
    <div>
      <div className="rounded-[4px] border border-dashed border-[#D4D5D9] px-5 py-12 text-center">
        <CreditCard className="mx-auto text-[#BFC0C6]" size={24} aria-hidden />
        <p className="mt-2.5 text-[13px] font-bold text-[#282C3F]">No saved cards yet</p>
        <p className="mx-auto mt-1.5 max-w-md text-[11.5px] leading-5 text-[#5F636E]">
          {paymentText} ANAN never stores your card or wallet password. Where a gateway payment is offered at
          checkout, it runs on the provider&apos;s hosted page; no card details are kept on your account.
        </p>
      </div>
      {available.length ? available.map((method) => (
        <div key={method.code} className="mt-4 flex items-center gap-2.5 rounded-[4px] border border-[#EAEAEC] p-3.5">
          <Truck size={16} className="shrink-0 text-[#C21847]" aria-hidden />
          <div>
            <p className="text-[12px] font-bold text-[#282C3F]">{method.label}{method.environment === "sandbox" ? " (test mode)" : method.environment === "live" ? " (live)" : ""}</p>
            <p className="mt-0.5 text-[11px] text-[#535766]">{method.summary}</p>
          </div>
        </div>
      )) : (
        <div className="mt-4 flex items-center gap-2.5 rounded-[4px] border border-[#EAEAEC] p-3.5">
          <Truck size={16} className="shrink-0 text-[#C21847]" aria-hidden />
          <div>
            <p className="text-[12px] font-bold text-[#282C3F]">Payment options</p>
            <p className="mt-0.5 text-[11px] text-[#535766]">Payment options are confirmed at checkout.</p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- addresses */

function FloatingField({
  label,
  value,
  onChange,
  type = "text",
  required,
  span,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  span?: boolean;
}) {
  return (
    <label className={`relative block ${span ? "col-span-2" : ""}`}>
      <input
        type={type}
        required={required}
        value={value}
        placeholder=" "
        onChange={(event) => onChange(event.target.value)}
        className="peer w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 pb-2 pt-5 text-[13px] text-[#282C3F] outline-none transition focus:border-[#FF3F6C]"
      />
      <span className="pointer-events-none absolute left-3 top-1.5 text-[9.5px] font-bold uppercase tracking-[.06em] text-[#5F636E] transition-all peer-placeholder-shown:top-1/2 peer-placeholder-shown:-translate-y-1/2 peer-placeholder-shown:text-[12px] peer-placeholder-shown:font-normal peer-placeholder-shown:normal-case peer-placeholder-shown:tracking-normal peer-placeholder-shown:text-[#BFC0C6] peer-focus:top-1.5 peer-focus:translate-y-0 peer-focus:text-[9.5px] peer-focus:font-bold peer-focus:uppercase peer-focus:tracking-[.06em] peer-focus:text-[#C21847]">
        {label}
      </span>
    </label>
  );
}

function AddressesSection({
  addresses,
  setAddresses,
  setNotice,
  setError,
}: {
  addresses: Address[];
  setAddresses: (addresses: Address[]) => void;
  setNotice: (value: string) => void;
  setError: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ ...emptyAddress });

  function openNew() {
    setEditingId(null);
    setForm({ ...emptyAddress });
    setOpen(true);
  }

  function openEdit(address: Address) {
    setEditingId(address.id);
    setForm({
      label: address.label,
      recipientName: address.recipientName,
      phone: address.phone,
      division: address.division,
      district: address.district,
      upazila: address.upazila,
      area: address.area,
      addressLine: address.addressLine,
      postalCode: address.postalCode ?? "",
      isDefault: address.isDefault,
      divisionId: address.divisionId ?? undefined,
      districtId: address.districtId ?? undefined,
      upazilaId: address.upazilaId ?? undefined,
      unionId: address.unionId ?? undefined,
      cityCorporationId: address.cityCorporationId ?? undefined,
      postcodeId: address.postcodeId ?? undefined,
      latitude: address.latitude ?? undefined,
      longitude: address.longitude ?? undefined,
    });
    setOpen(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(editingId ? `/api/account/me/addresses/${editingId}` : "/api/account/me/addresses", {
        method: editingId ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, postalCode: form.postalCode || undefined }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to save this address.");
      const saved = data.address as Address;
      if (editingId) {
        setAddresses(addresses.map((address) => (address.id === saved.id ? saved : saved.isDefault ? { ...address, isDefault: false } : address)));
      } else {
        setAddresses([saved, ...addresses.map((address) => (saved.isDefault ? { ...address, isDefault: false } : address))]);
      }
      setOpen(false);
      toast(data.message || "Address saved");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this address.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/account/me/addresses/${id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to delete this address.");
      setAddresses(addresses.filter((address) => address.id !== id));
      toast(data.message || "Address deleted");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to delete this address.");
    }
  }

  return (
    <div>
      <button type="button" onClick={openNew} className={`${outlineButton} w-full border-[#FF3F6C] text-[#C21847]`}>
        <Plus size={14} aria-hidden /> Add new address
      </button>

      {!addresses.length ? (
        <div className="mt-4 rounded-[4px] border border-dashed border-[#D4D5D9] px-5 py-12 text-center">
          <MapPin className="mx-auto text-[#BFC0C6]" size={24} aria-hidden />
          <p className="mt-2.5 text-[13px] font-bold text-[#282C3F]">No saved addresses</p>
          <p className="mx-auto mt-1 max-w-sm text-[11.5px] leading-5 text-[#5F636E]">
            Save an address to make checkout faster.
          </p>
        </div>
      ) : (
        <ul className="mt-3 space-y-3">
          {addresses.map((address) => (
            <li key={address.id} className="overflow-hidden rounded-[4px] border border-[#EAEAEC]">
              <div className="p-3.5">
                <p className="text-[12.5px] font-bold text-[#282C3F]">
                  {address.recipientName}
                  {address.isDefault ? (
                    <span className="ml-2 rounded-full bg-[#FFF0F4] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.06em] text-[#C21847]">
                      Default
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">
                  {address.addressLine}, {address.area}, {address.upazila}, {address.district}, {address.division}
                  {address.postalCode ? ` - ${address.postalCode}` : ""}
                </p>
                <p className="mt-1 text-[11.5px] text-[#535766]">{address.phone}</p>
                <span className="mt-2 inline-flex rounded-full bg-[#F5F5F6] px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[.06em] text-[#535766]">
                  {address.label}
                </span>
              </div>
              <div className="grid grid-cols-2 divide-x divide-[#EAEAEC] border-t border-[#EAEAEC]">
                <button
                  type="button"
                  onClick={() => openEdit(address)}
                  className="py-2.5 text-center text-[11px] font-bold uppercase tracking-[.06em] text-[#535766] transition hover:text-[#C21847]"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => void remove(address.id)}
                  className="py-2.5 text-center text-[11px] font-bold uppercase tracking-[.06em] text-[#535766] transition hover:text-[#C21847]"
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#282C3F]/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={editingId ? "Edit address" : "Add address"}>
          <div className="max-h-[92vh] w-full max-w-[480px] overflow-y-auto bg-white p-5 shadow-[0_2px_24px_rgba(0,0,0,0.12)]">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-[15px] font-bold text-[#282C3F]">{editingId ? "Edit address" : "Add new address"}</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-[#5F636E] hover:text-[#282C3F]">
                <X size={18} aria-hidden />
              </button>
            </div>

            <form onSubmit={save} className="mt-4">
              <fieldset>
                <legend className="text-[10px] font-bold uppercase tracking-[.08em] text-[#5F636E]">Address type</legend>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {["Home", "Work"].map((option) => (
                    <label
                      key={option}
                      className={`flex cursor-pointer items-center justify-center gap-2 rounded-[4px] border px-3 py-2.5 text-[12px] font-bold transition ${
                        form.label === option ? "border-[#FF3F6C] text-[#C21847]" : "border-[#D4D5D9] text-[#535766]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="address-type"
                        value={option}
                        checked={form.label === option}
                        onChange={() => setForm((value) => ({ ...value, label: option }))}
                        className="sr-only"
                      />
                      {option}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <FloatingField label="Recipient name" value={form.recipientName} onChange={(value) => setForm((current) => ({ ...current, recipientName: value }))} required />
                <FloatingField label="Mobile number" type="tel" value={form.phone} onChange={(value) => setForm((current) => ({ ...current, phone: value }))} required />
                <BangladeshAddressPicker
                  value={form}
                  onChange={(patch: GeoPatch) => setForm((current) => ({ ...current, ...patch }))}
                />
                <FloatingField label="Area / locality or landmark" value={form.area} onChange={(value) => setForm((current) => ({ ...current, area: value }))} required span />
                <FloatingField label="House, road and full address" value={form.addressLine} onChange={(value) => setForm((current) => ({ ...current, addressLine: value }))} required span />
              </div>

              <label className="mt-2.5 flex items-center gap-2 text-[11.5px] text-[#535766]">
                <input
                  type="checkbox"
                  checked={form.isDefault}
                  onChange={(event) => setForm((value) => ({ ...value, isDefault: event.target.checked }))}
                  className="h-4 w-4 accent-[#FF3F6C]"
                />
                Use as my default delivery address
              </label>

              <button type="submit" disabled={saving} className={`${pinkButton} mt-4 w-full`}>
                {saving ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Check size={14} aria-hidden />}
                {saving ? "Saving…" : "Save address"}
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------- delete */

function DeleteSection({ logout, onClosed }: { logout: () => Promise<boolean>; onClosed: () => void }) {
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function removeAccount() {
    setDeleting(true);
    setError("");
    try {
      const response = await fetch("/api/account/me", { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to close your account.");
      onClosed();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to close your account.");
      setDeleting(false);
    }
  }

  return (
    <div>
      <div className="rounded-[4px] border border-[#EAEAEC] p-4">
        <p className="flex items-center gap-2 text-[13px] font-bold text-[#282C3F]">
          <ShieldCheck size={15} className="text-[#C21847]" aria-hidden /> What closing your account does
        </p>
        <ul className="mt-2 space-y-1.5 text-[11.5px] leading-5 text-[#535766]">
          <li className="flex gap-1.5">
            <CircleSlash2 size={12} className="mt-1 shrink-0 text-[#5F636E]" aria-hidden />
            Your name, email and phone number are removed and you are signed out everywhere.
          </li>
          <li className="flex gap-1.5">
            <CircleSlash2 size={12} className="mt-1 shrink-0 text-[#5F636E]" aria-hidden />
            Saved addresses, cart and wishlist are cleared.
          </li>
          <li className="flex gap-1.5">
            <CircleSlash2 size={12} className="mt-1 shrink-0 text-[#5F636E]" aria-hidden />
            Order records stay on file for accounting without your contact details, so a paid or delivered order cannot be
            erased from history.
          </li>
          <li className="flex gap-1.5">
            <CircleSlash2 size={12} className="mt-1 shrink-0 text-[#5F636E]" aria-hidden />
            Orders still in progress block closure until they are delivered or cancelled.
          </li>
        </ul>
      </div>

      {error ? (
        <p role="alert" className="mt-3 rounded-[4px] border border-[#FF3F6C]/30 bg-[#FFF5F7] px-3.5 py-2.5 text-[12px] text-[#C4244A]">
          {error}
        </p>
      ) : null}

      <label className="mt-4 block">
        <span className="text-[11px] font-bold text-[#535766]">
          Type <span className="font-mono text-[#282C3F]">DELETE</span> to confirm
        </span>
        <input
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          placeholder="DELETE"
          autoComplete="off"
          className={`${field} mt-1`}
        />
      </label>

      <button
        type="button"
        onClick={() => void removeAccount()}
        disabled={confirmation.trim().toUpperCase() !== "DELETE" || deleting}
        className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-[4px] border border-[#FF3F6C] px-4 py-2.5 text-[12px] font-bold uppercase tracking-[.06em] text-[#C21847] transition hover:bg-[#FFF5F7] disabled:cursor-not-allowed disabled:border-[#D4D5D9] disabled:text-[#BFC0C6]"
      >
        {deleting ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Trash2 size={14} aria-hidden />}
        {deleting ? "Closing account…" : "Close my account"}
      </button>

      <p className="mt-2 text-[10.5px] leading-4 text-[#5F636E]">
        Need help instead? <Link href="/help" className="font-bold text-[#C21847] hover:underline">Contact support</Link> or{" "}
        <button type="button" onClick={() => void logout()} className="font-bold text-[#C21847] hover:underline">
          sign out
        </button>
        .
      </p>
    </div>
  );
}
