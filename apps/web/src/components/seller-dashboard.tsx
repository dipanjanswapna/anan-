"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight, BadgePercent, CalendarClock, LayoutDashboard, MessageSquare, Package, Plus, RotateCcw, ShoppingBag, Store, Truck, Wallet,
} from "lucide-react";
import { formatTaka } from "@/lib/format";

type SellerOrder = {
  id: string;
  status: string;
  subtotalPaisa: string;
  createdAt: string;
  items: Array<{ id: string; productNameEn: string; quantity: number }>;
};
type Payload = {
  seller: { storeName: string; storeSlug: string };
  stats: {
    pending: number;
    active: number;
    completed: number;
    accepted?: number;
    processing?: number;
    readyToShip?: number;
    shipped?: number;
    cancelled?: number;
    returnRequests?: number;
    delayed?: number;
  };
  orders: SellerOrder[];
};
type PreOrderSummary = {
  campaigns: number;
  totalReservations: number;
  reservedQuantity: number;
  advanceCollectedPaisa: string;
  remainingPaisa: string;
  targetQuantity: number;
  pendingApproval: number;
};
type Policy = { key: string; label: string; status: "LIVE" | "PARTIAL" | "PLANNED" | "TARGET"; summary: string };

const policyKeys = ["catalogue.product_approval", "trust.seller_verification", "orders.acceptance_deadline", "seller.earnings_release"];
const policyTone: Record<Policy["status"], string> = {
  LIVE: "bg-[#E8F8EE] text-[#1F7A46]",
  PARTIAL: "bg-[#FFF6E5] text-[#A4680A]",
  PLANNED: "bg-[#F2F3F6] text-[#6B7183]",
  TARGET: "bg-[#EAF4FF] text-[#1C64A8]",
};

const quickLinks = [
  { href: "/seller/orders", label: "Orders", detail: "Accept, cancel and ship", icon: ShoppingBag, tone: "from-[#E8F8EE] to-[#F3FBF6] text-[#1F7A46]" },
  { href: "/seller/products", label: "Products", detail: "Add, edit or delete listings", icon: Package, tone: "from-[#EAF4FF] to-[#F5FAFF] text-[#1C64A8]" },
  { href: "/seller/preorders", label: "Pre-orders", detail: "Campaigns and advance", icon: CalendarClock, tone: "from-[#EEEBFF] to-[#F7F5FF] text-[#5B45B8]" },
  { href: "/seller/returns", label: "Return requests", detail: "After-sales decisions", icon: RotateCcw, tone: "from-[#FFF6E5] to-[#FFFBF4] text-[#A4680A]" },
  { href: "/seller/finance", label: "Finance & payouts", detail: "Earnings and payouts", icon: Wallet, tone: "from-[#E8F8EE] to-[#F5FBF7] text-[#2F8A5B]" },
  { href: "/seller/delivery", label: "Delivery details", detail: "Couriers and pickup", icon: Truck, tone: "from-[#EAF4FF] to-[#F6FBFF] text-[#1C64A8]" },
];

const statusTone: Record<string, string> = {
  PENDING_ACCEPTANCE: "bg-[#FFF6E5] text-[#A4680A]",
  ACCEPTED: "bg-[#EAF4FF] text-[#1C64A8]",
  PROCESSING: "bg-[#EAF4FF] text-[#1C64A8]",
  SHIPPED: "bg-[#EEEBFF] text-[#5B45B8]",
  DELIVERED: "bg-[#E8F8EE] text-[#1F7A46]",
  REJECTED: "bg-[#FFEDEF] text-[#B0243F]",
  CANCELLED: "bg-[#F2F3F6] text-[#6B7183]",
};

const money = (value: string) => {
  const paisa = BigInt(value);
  const whole = new Intl.NumberFormat("en-BD").format(paisa / 100n);
  const fraction = (paisa % 100n).toString().padStart(2, "0");
  return `৳${whole}.${fraction}`;
};

export function SellerDashboard() {
  const [data, setData] = useState<Payload | null>(null);
  const [preOrders, setPreOrders] = useState<PreOrderSummary | null>(null);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/seller/dashboard", { cache: "no-store" });
        if (response.status === 401) {
          window.location.assign("/seller/login");
          return;
        }
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message || "Unable to load the seller workspace.");
        setData(payload as Payload);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Unable to load the seller workspace.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/seller/preorders/summary", { cache: "no-store" });
        if (!response.ok) return;
        setPreOrders((await response.json()) as PreOrderSummary);
      } catch {
        // The pre-order card is optional.
      }
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/platform", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        setPolicies((payload.capabilities ?? []).filter((capability: Policy) => policyKeys.includes(capability.key)));
      } catch {
        // Policy copy is optional.
      }
    })();
  }, []);

  if (loading) {
    return (
      <div className="compact-page space-y-3" aria-busy="true">
        <div className="h-20 animate-pulse rounded-[4px] bg-[#F1F7F3]" />
        <div className="grid gap-2 sm:grid-cols-3">
          {[0, 1, 2].map((key) => <div key={key} className="h-20 animate-pulse rounded-[4px] bg-[#F3F7FA]" />)}
        </div>
        <p className="pt-1 text-[11.5px] text-[#9AA3AF]">Loading your seller workspace…</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-[4px] border border-[#E7EDF3] bg-white p-4">
        <p role="alert" className="text-[12.5px] font-semibold text-[#B0243F]">{error || "Seller workspace unavailable."}</p>
        <Link href="/seller/login" className="mt-3 inline-flex text-[11px] font-bold uppercase tracking-[.06em] text-[#2F8A5B] underline underline-offset-2">
          Sign in again
        </Link>
      </div>
    );
  }

  const stats = [
    { label: "Awaiting you", value: data.stats.pending, detail: data.stats.delayed ? `${data.stats.delayed} past the deadline` : "Accept within 24 hours", tone: "text-[#A4680A]", ring: "from-[#FFF6E5] to-[#FFFCF5]", href: "/seller/orders" },
    { label: "Processing", value: (data.stats.accepted ?? 0) + (data.stats.processing ?? 0) - (data.stats.readyToShip ?? 0), detail: "Accepted, not packed yet", tone: "text-[#1C64A8]", ring: "from-[#EAF4FF] to-[#F7FBFF]", href: "/seller/orders" },
    { label: "Ready to ship", value: data.stats.readyToShip ?? 0, detail: "Packed for courier pickup", tone: "text-[#1C64A8]", ring: "from-[#EAF4FF] to-[#F7FBFF]", href: "/seller/orders" },
    { label: "Shipped", value: data.stats.shipped ?? 0, detail: "In transit with courier or rider", tone: "text-[#1C64A8]", ring: "from-[#EAF4FF] to-[#F7FBFF]", href: "/seller/orders" },
    { label: "Delivered", value: data.stats.completed, detail: "Completed seller orders", tone: "text-[#1F7A46]", ring: "from-[#E8F8EE] to-[#F7FCF9]", href: "/seller/orders" },
    { label: "Cancelled", value: data.stats.cancelled ?? 0, detail: "Closed without delivery", tone: "text-[#B42318]", ring: "from-[#FDECEC] to-[#FFF8F8]", href: "/seller/orders" },
    { label: "Return requests", value: data.stats.returnRequests ?? 0, detail: "Open or approved returns", tone: "text-[#A4680A]", ring: "from-[#FFF6E5] to-[#FFFCF5]", href: "/seller/returns" },
  ];
  const recent = data.orders.slice(0, 4);

  return (
    <div className="compact-page space-y-3">
      <header className="rounded-[4px] border border-[#DDF3E4] bg-[linear-gradient(120deg,#F1FBF4_0%,#F0F8FF_52%,#F4F1FF_100%)] p-3 sm:p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[9.5px] font-bold uppercase tracking-[.16em] text-[#2F8A5B]">Store overview</p>
            <h1 className="mt-1 truncate text-[22px] font-extrabold leading-tight tracking-[-.02em] text-[#22303F]">
              {data.seller.storeName}
            </h1>
            <p className="mt-1 max-w-xl text-[11.5px] leading-4 text-[#5C6875]">
              Your orders, listings and money in one place. Orders are yours to accept or cancel — no Admin approval step.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Link href="/seller/orders" className="compact-btn compact-btn-primary" style={{ background: "#2F8A5B", borderColor: "#2F8A5B" }}>
              <ShoppingBag size={13} aria-hidden /> Manage orders
            </Link>
            <Link href={`/stores/${encodeURIComponent(data.seller.storeSlug)}`} className="compact-btn">
              <Store size={13} aria-hidden /> View store
            </Link>
          </div>
        </div>
      </header>

      <section aria-label="Order totals" className="grid gap-2 sm:grid-cols-3">
        {stats.map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className={`group rounded-[4px] border border-[#E7EDF3] bg-gradient-to-br ${stat.ring} p-3 transition hover:border-[#BFDCE8]`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#7C8794]">{stat.label}</p>
              <ArrowRight size={13} className="text-[#A9B4BF] transition group-hover:translate-x-0.5 group-hover:text-[#2F8A5B]" aria-hidden />
            </div>
            <p className={`mt-1.5 text-[24px] font-extrabold leading-none tracking-[-.02em] ${stat.tone}`}>{stat.value}</p>
            <p className="mt-1 text-[11px] text-[#5C6875]">{stat.detail}</p>
          </Link>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)]">
        <section aria-labelledby="recent-orders" className="overflow-hidden rounded-[4px] border border-[#E7EDF3] bg-white">
          <div className="flex items-center justify-between gap-2 border-b border-[#F0F4F8] px-3 py-2.5">
            <div>
              <h2 id="recent-orders" className="text-[13px] font-extrabold text-[#22303F]">Recent orders</h2>
              <p className="text-[11px] text-[#7C8794]">Open an order to accept, cancel or ship it.</p>
            </div>
            <Link href="/seller/orders" className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2F8A5B]">
              All orders <ArrowRight size={12} aria-hidden />
            </Link>
          </div>
          {recent.length ? (
            <ul className="divide-y divide-[#F0F4F8]">
              {recent.map((order) => (
                <li key={order.id}>
                  <Link href="/seller/orders" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 transition hover:bg-[#FAFCFD]">
                    <div className="min-w-0">
                      <p className="font-mono text-[11.5px] font-extrabold text-[#22303F]">#{order.id.slice(-8).toUpperCase()}</p>
                      <p className="mt-0.5 truncate text-[10.5px] text-[#7C8794]">
                        {order.items.map((item) => `${item.productNameEn} × ${item.quantity}`).join(", ") || "Order items"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[.04em] ${statusTone[order.status] ?? "bg-[#F2F3F6] text-[#6B7183]"}`}>
                        {order.status.replaceAll("_", " ")}
                      </span>
                      <span className="text-[11.5px] font-extrabold text-[#22303F]">{money(order.subtotalPaisa)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-3 py-6 text-center">
              <Package size={18} className="mx-auto text-[#C4CDD6]" aria-hidden />
              <p className="mt-1.5 text-[12px] font-bold text-[#22303F]">No orders yet</p>
              <p className="mt-0.5 text-[11px] text-[#7C8794]">A new customer order shows up here straight away.</p>
            </div>
          )}
        </section>

        <section aria-labelledby="quick-actions" className="min-w-0 overflow-hidden rounded-[4px] border border-[#E7EDF3] bg-white">
          <div className="border-b border-[#F0F4F8] px-3 py-2.5">
            <h2 id="quick-actions" className="text-[13px] font-extrabold text-[#22303F]">Jump to</h2>
            <p className="text-[11px] text-[#7C8794]">Every part of your store, one tap away.</p>
          </div>
          <div className="grid gap-1.5 p-2 sm:grid-cols-2">
            {quickLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`group flex items-center gap-2 rounded-[4px] border border-transparent bg-gradient-to-br ${link.tone} px-2.5 py-2 transition hover:border-[#D7E6EE]`}
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[4px] bg-white/80">
                  <link.icon size={14} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[11.5px] font-bold text-[#22303F]">{link.label}</span>
                  <span className="block truncate text-[10px] text-[#6B7683]">{link.detail}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <section aria-labelledby="preorder-overview" className="min-w-0 rounded-[4px] border border-[#E7EDF3] bg-white p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="preorder-overview" className="text-[13px] font-extrabold text-[#22303F]">Pre-orders</h2>
              <p className="text-[11px] text-[#7C8794]">Demand, advance money and stock arrival.</p>
            </div>
            <Link href="/seller/preorders" className="text-[11px] font-bold text-[#2F8A5B] underline">Manage</Link>
          </div>
          {preOrders && preOrders.campaigns > 0 ? (
            <>
              <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {[
                  ["Reservations", `${preOrders.totalReservations} (${preOrders.reservedQuantity} units)`],
                  ["Advance collected", formatTaka(preOrders.advanceCollectedPaisa)],
                  ["Still to collect", formatTaka(preOrders.remainingPaisa)],
                  ["Target reached", preOrders.targetQuantity ? `${Math.min(100, Math.round((preOrders.reservedQuantity / preOrders.targetQuantity) * 100))}%` : "No target"],
                ].map(([title, value]) => (
                  <div key={title} className="rounded-[4px] bg-[#F6FAF8] px-2.5 py-2">
                    <p className="text-[9.5px] font-bold uppercase tracking-[.08em] text-[#7C8794]">{title}</p>
                    <p className="mt-0.5 text-[12px] font-bold text-[#22303F]">{value}</p>
                  </div>
                ))}
              </div>
              {preOrders.pendingApproval > 0 ? (
                <p className="mt-2 text-[10.5px] text-[#A4680A]">{preOrders.pendingApproval} campaign(s) wait for ANAN Admin approval.</p>
              ) : null}
            </>
          ) : (
            <p className="mt-2 rounded-[4px] bg-[#F6FAF8] px-2.5 py-2 text-[11px] leading-5 text-[#6B7683]">
              No pre-order campaign yet. Start one from a product page to collect advance before stock arrives.
            </p>
          )}
        </section>

        {policies.length ? (
          <section aria-labelledby="selling-rules" className="min-w-0 overflow-hidden rounded-[4px] border border-[#E7EDF3] bg-white">
            <div className="border-b border-[#F0F4F8] px-3 py-2.5">
              <h2 id="selling-rules" className="text-[13px] font-extrabold text-[#22303F]">How selling works</h2>
              <p className="text-[11px] text-[#7C8794]">The same rules the Admin console shows you.</p>
            </div>
            <ul className="divide-y divide-[#F0F4F8]">
              {policyKeys.map((key) => {
                const policy = policies.find((item) => item.key === key);
                if (!policy) return null;
                return (
                  <li key={policy.key} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
                    <div className="min-w-0 max-w-md">
                      <p className="text-[11.5px] font-bold text-[#22303F]">{policy.label}</p>
                      <p className="mt-0.5 text-[10.5px] leading-4 text-[#5C6875]">{policy.summary}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[.04em] ${policyTone[policy.status]}`}>
                      {policy.status}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>

      <section className="grid gap-1.5 rounded-[4px] border border-[#E7EDF3] bg-[linear-gradient(120deg,#F7FCF9_0%,#F7FBFF_100%)] p-2.5 sm:grid-cols-3">
        {[
          { href: "/seller/products/new", label: "Add a product", detail: "Save as a draft anytime", icon: Plus },
          { href: "/seller/promotions", label: "Coupons", detail: "Discounts for your buyers", icon: BadgePercent },
          { href: "/seller/chat", label: "Messages", detail: "Answer buyer questions", icon: MessageSquare },
        ].map((item) => (
          <Link key={item.href} href={item.href} className="flex items-center gap-2 rounded-[4px] px-2 py-1.5 transition hover:bg-white">
            <span className="grid h-7 w-7 place-items-center rounded-[4px] bg-white text-[#2F8A5B] shadow-[0_1px_2px_rgba(34,48,63,.06)]">
              <item.icon size={14} aria-hidden />
            </span>
            <span>
              <span className="block text-[11.5px] font-bold text-[#22303F]">{item.label}</span>
              <span className="block text-[10px] text-[#7C8794]">{item.detail}</span>
            </span>
          </Link>
        ))}
      </section>

      <p className="flex items-start gap-2 text-[10.5px] leading-5 text-[#9AA3AF]">
        <LayoutDashboard size={13} className="mt-0.5 shrink-0" aria-hidden />
        Orders expire if you do not accept them in 24 hours. You can cancel an order any time before its parcel ships.
      </p>
    </div>
  );
}
