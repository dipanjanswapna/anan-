"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, Check, Clock3, FileText, ImageIcon, LoaderCircle, Package, Plus, RefreshCw, RotateCcw, Store, Truck, X } from "lucide-react";
import { confirmAction } from "@/components/confirm-dialog";
import { formatDateTime, formatTaka } from "@/lib/format";
import { ContactActions } from "@/components/contact-actions";

type SellerOrder = {
  id: string; status: string; subtotalPaisa: string; acceptanceDeadlineAt: string | null; createdAt: string;
  parcelReadyAt?: string | null; rejectionReason?: string | null;
  shipment?: { id: string; courierName?: string; trackingNumber?: string; trackingUrl?: string | null; status?: string; providerStatus?: string | null } | null;
  order: { id: string; createdAt: string; addressSnapshot: { recipientName?: string; phone?: string; district?: string; upazila?: string; addressLine?: string } };
  items: Array<{
    id: string;
    productNameEn: string;
    quantity: number;
    lineTotalPaisa: string;
    variantColorName?: string | null;
    variantSize?: string | null;
    variantSku?: string | null;
  }>;
};
type Payload = { seller: { storeName: string; storeSlug: string }; stats: { pending: number; active: number; completed: number }; orders: SellerOrder[] };
type PreOrderSummary = {
  campaigns: number; activeCampaigns: number; pendingApproval: number; totalReservations: number; reservedQuantity: number;
  targetQuantity: number; paidCount: number; partialCount: number; unpaidCount: number; noPaymentCount: number; cancelled: number;
  advanceCollectedPaisa: string; remainingPaisa: string; conversionPercent: number; nextStockArrival: string | null; nextStockProduct: string | null;
};
type Policy = { key: string; label: string; status: "LIVE" | "PARTIAL" | "PLANNED" | "TARGET"; summary: string };
const policyKeys = ["catalogue.product_approval", "trust.seller_verification", "orders.acceptance_deadline", "seller.earnings_release", "seller.revenue_model"];
const policyTone: Record<Policy["status"], string> = {
  LIVE: "bg-[#EAF7F3] text-[#037A62]",
  PARTIAL: "bg-[#FFF4EC] text-[#B45A1B]",
  PLANNED: "bg-[#F5F5F6] text-[#535766]",
  TARGET: "bg-[#FFF0F4] text-[#C21E45]",
};
const policyLabel: Record<Policy["status"], string> = { LIVE: "Live", PARTIAL: "Partially live", PLANNED: "Planned", TARGET: "Target" };
const money = (value: string) => { const paisa = BigInt(value); const whole = new Intl.NumberFormat("en-BD").format(paisa / 100n); const fraction = (paisa % 100n).toString().padStart(2, "0"); return `৳${whole}.${fraction}`; };

const quickLinks = [
  { href: "/seller/products/new", label: "Add a product", detail: "Create a draft listing", icon: Plus },
  { href: "/seller/products", label: "Manage products", detail: "Drafts, review, live", icon: Package },
  { href: "/seller/preorders", label: "Pre-orders", detail: "Campaigns, advance, stock", icon: CalendarClock },
  { href: "/seller/returns", label: "Return requests", detail: "After-sales decisions", icon: RotateCcw },
  { href: "/seller/store", label: "Store profile", detail: "Branding, policies, reviews", icon: Store },
  { href: "/seller/delivery", label: "My courier partners", detail: "Your courier accounts & pickup", icon: Truck },
];

export function SellerDashboard() {
  const [data, setData] = useState<Payload | null>(null);
  const [couriers, setCouriers] = useState<Array<{ provider: string; label: string; enabled: boolean; ready: boolean }>>([]);
  const [bookingFor, setBookingFor] = useState("");
  const [bookingChoice, setBookingChoice] = useState<Record<string, string>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [parcelInputs, setParcelInputs] = useState<Record<string, { weightGrams?: string; lengthCm?: string; widthCm?: string; heightCm?: string }>>({});
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [preOrders, setPreOrders] = useState<PreOrderSummary | null>(null);
  const load = async () => {
    const response = await fetch("/api/seller/dashboard", { cache: "no-store" });
    if (response.status === 401) { window.location.assign("/seller/login"); return; }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "Unable to load seller dashboard.");
    setData(payload);
  };
  useEffect(() => {
    void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load dashboard.")).finally(() => setLoading(false));
    void (async () => {
      try {
        const response = await fetch("/api/seller/delivery/couriers", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        setCouriers(Array.isArray(payload.couriers) ? payload.couriers : []);
      } catch { /* courier list is optional */ }
    })();
  }, []);
  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/seller/preorders/summary", { cache: "no-store" });
        if (!response.ok) return;
        setPreOrders((await response.json()) as PreOrderSummary);
      } catch { /* the pre-order card is optional */ }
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
        // Policy copy is optional; the workspace still works without it.
      }
    })();
  }, []);

  async function bookDelivery(id: string) {
    const provider = bookingChoice[id] || couriers.find((c) => c.enabled && c.ready)?.provider || "";
    const parcel = data?.orders.find((o) => o.id === id);
    if (!parcel?.parcelReadyAt) { setError("Mark the parcel ready for pickup before booking a courier."); return; }
    if (!provider) { setError("No courier is available. Connect your own courier account under Delivery, or ask the Admin to switch one on."); return; }
    setBusy(`book:${id}`); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/seller/delivery/orders/${id}/book`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Delivery booking failed.");
      setNotice(payload.message ?? "Parcel booked.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Delivery booking failed.");
    } finally { setBusy(""); }
  }

  async function refreshDelivery(id: string) {
    setBusy(`refresh:${id}`); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/seller/delivery/orders/${id}/refresh-status`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Status refresh failed.");
      setNotice(payload.message ?? "Status refreshed.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Status refresh failed.");
    } finally { setBusy(""); }
  }

  async function cancelBooking(id: string) {
    if (!(await confirmAction({ title: "Cancel the courier booking?", confirmLabel: "Cancel booking", danger: true }))) return;
    setBusy(`cancel:${id}`); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/seller/delivery/orders/${id}/cancel-booking`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Booking cancel failed.");
      setNotice(payload.message ?? "Booking cancelled.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Booking cancel failed.");
    } finally { setBusy(""); }
  }

  async function action(id: string, kind: "accept" | "reject") {
    if (kind === "reject" && !(rejectReasons[id] ?? "").trim()) {
      setError("Write a reason for rejecting this order.");
      return;
    }
    setBusy(id); setError("");
    try {
      const response = await fetch(`/api/seller/orders/${id}/${kind}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: kind === "reject" ? JSON.stringify({ reason: (rejectReasons[id] ?? "").trim() }) : undefined,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Order update failed.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Order update failed.");
    } finally { setBusy(""); }
  }

  async function markReady(id: string) {
    const raw = parcelInputs[id] ?? {};
    const numberOrUndefined = (value?: string) => {
      if (!value || !value.trim()) return undefined;
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : undefined;
    };
    setBusy(`ready:${id}`); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/seller/orders/${id}/ready`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          weightGrams: numberOrUndefined(raw.weightGrams),
          lengthCm: numberOrUndefined(raw.lengthCm),
          widthCm: numberOrUndefined(raw.widthCm),
          heightCm: numberOrUndefined(raw.heightCm),
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to mark the parcel ready.");
      setNotice(payload.message ?? "Parcel ready for pickup.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to mark the parcel ready.");
    } finally { setBusy(""); }
  }

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-20 animate-pulse rounded-[4px] bg-[#F5F5F6]" />
        <div className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((key) => <div key={key} className="h-24 animate-pulse rounded-[4px] bg-[#F5F5F6]" />)}
        </div>
        <p className="pt-2 text-[12px] text-[#94969F]">Loading your seller workspace…</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-8">
        <p role="alert" className="text-[13px] font-semibold text-[#FF5722]">{error || "Seller workspace unavailable."}</p>
        <Link href="/seller/login" className="mt-3 inline-flex text-[11px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] underline underline-offset-2">Sign in again</Link>
      </div>
    );
  }

  const acceptanceLabel = policies.find((policy) => policy.key === "orders.acceptance_deadline")?.label ?? "Accept within 24 hours";
  const stats = [
    { label: "Awaiting acceptance", value: data.stats.pending, detail: acceptanceLabel, tone: "text-[#FF905A]" },
    { label: "In progress", value: data.stats.active, detail: "Packing and shipping", tone: "text-[#FF3F6C]" },
    { label: "Delivered", value: data.stats.completed, detail: "Completed seller orders", tone: "text-[#03A685]" },
  ];

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">Store overview</p>
          <h1 className="mt-1.5 truncate text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">
            {data.seller.storeName}
          </h1>
          <p className="mt-1.5 text-[12.5px] text-[#535766]">Accept orders quickly, keep listings current and handle returns fairly.</p>
        </div>
        <Link href={`/stores/${encodeURIComponent(data.seller.storeSlug)}`} className="inline-flex h-10 items-center gap-2 rounded-[4px] border border-[#D4D5D9] px-4 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:border-[#282C3F]">
          <Store size={14} aria-hidden /> View store
        </Link>
      </header>

      <section aria-label="Seller order totals" className="grid gap-3 sm:grid-cols-3">
        {stats.map((stat) => (
          <article key={stat.label} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
            <p className="text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">{stat.label}</p>
            <p className={`mt-2 text-[30px] font-extrabold leading-none tracking-[-.02em] ${stat.tone}`}>{stat.value}</p>
            <p className="mt-2 text-[11px] text-[#535766]">{stat.detail}</p>
          </article>
        ))}
      </section>

      {preOrders && preOrders.campaigns > 0 ? (
        <section aria-labelledby="preorder-overview" className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="preorder-overview" className="text-[14px] font-extrabold text-[#282C3F]">Pre-orders</h2>
              <p className="mt-0.5 text-[11px] text-[#535766]">Demand, advance money and the next stock arrival across your campaigns.</p>
            </div>
            <Link href="/seller/preorders" className="text-[11px] font-bold text-brand-700 underline">Manage pre-orders</Link>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Reservations", `${preOrders.totalReservations} (${preOrders.reservedQuantity} units)`],
              ["Advance collected", formatTaka(preOrders.advanceCollectedPaisa)],
              ["Still to collect", formatTaka(preOrders.remainingPaisa)],
              ["Target reached", preOrders.targetQuantity ? `${Math.min(100, Math.round((preOrders.reservedQuantity / preOrders.targetQuantity) * 100))}%` : "No target"],
              ["Paid · partial · unpaid", `${preOrders.paidCount} · ${preOrders.partialCount} · ${preOrders.unpaidCount + preOrders.noPaymentCount}`],
              ["Advance-secured rate", `${preOrders.conversionPercent}%`],
              ["Cancelled", String(preOrders.cancelled)],
              ["Next stock", preOrders.nextStockArrival ? `${formatDateTime(preOrders.nextStockArrival)}${preOrders.nextStockProduct ? ` · ${preOrders.nextStockProduct}` : ""}` : "Not set"],
            ].map(([title, value]) => (
              <div key={title} className="rounded-[4px] bg-[#F5F5F6] p-3">
                <p className="text-[9.5px] font-bold uppercase tracking-[.08em] text-[#94969F]">{title}</p>
                <p className="mt-1 text-[12.5px] font-bold text-[#282C3F]">{value}</p>
              </div>
            ))}
          </div>
          {preOrders.pendingApproval > 0 && (
            <p className="mt-3 text-[11px] text-amber-800">{preOrders.pendingApproval} campaign(s) wait for ANAN Admin approval.</p>
          )}
        </section>
      ) : null}

      <section aria-label="Quick actions" className="grid gap-3 sm:grid-cols-3">
        {quickLinks.map((link) => (
          <Link key={link.href} href={link.href} className="group flex items-center gap-3 rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] px-4 py-3.5 transition hover:border-[#FF3F6C] hover:bg-white">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[4px] bg-white text-[#282C3F] transition group-hover:bg-[#FFF0F4] group-hover:text-[#FF3F6C]">
              <link.icon size={16} aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[12px] font-bold text-[#282C3F]">{link.label}</span>
              <span className="block text-[10.5px] text-[#535766]">{link.detail}</span>
            </span>
          </Link>
        ))}
      </section>

      {policies.length ? (
        <section aria-labelledby="selling-rules" className="rounded-[4px] border border-[#EAEAEC] bg-white">
          <div className="border-b border-[#EAEAEC] px-5 py-3.5">
            <h2 id="selling-rules" className="text-[14px] font-extrabold text-[#282C3F]">How selling works on ANAN</h2>
            <p className="mt-0.5 text-[11px] text-[#535766]">The same rules the Admin console maintains, shown here as they apply to your store.</p>
          </div>
          <ul className="divide-y divide-[#EAEAEC]">
            {policyKeys.map((key) => {
              const policy = policies.find((item) => item.key === key);
              if (!policy) return null;
              return (
                <li key={policy.key} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3.5">
                  <div className="min-w-0 max-w-2xl">
                    <p className="text-[11.5px] font-bold text-[#282C3F]">{policy.label}</p>
                    <p className="mt-0.5 text-[11px] leading-5 text-[#535766]">{policy.summary}</p>
                  </div>
                  <span className={`shrink-0 rounded-[4px] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.06em] ${policyTone[policy.status]}`}>
                    {policyLabel[policy.status]}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="seller-orders">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#EAEAEC] pb-3">
          <div>
            <h2 id="seller-orders" className="text-[16px] font-extrabold text-[#282C3F]">Seller orders</h2>
            <p className="mt-0.5 text-[11.5px] text-[#535766]">Newest first. Accepting confirms you can fulfil the order.</p>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-[.08em] text-[#94969F]">{data.orders.length} shown</span>
        </div>

        {error ? <p role="alert" className="mt-4 rounded-[4px] border border-[#FFD4C7] bg-[#FFF4F0] p-3 text-[11.5px] text-[#B23A18]">{error}</p> : null}
        {notice ? <p role="status" className="mt-4 rounded-[4px] border border-[#BFEAD8] bg-[#EAF7F3] p-3 text-[11.5px] text-[#037A62]">{notice}</p> : null}

        {!data.orders.length ? (
          <div className="mt-5 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center">
            <Package size={22} className="mx-auto text-[#D4D5D9]" aria-hidden />
            <p className="mt-3 text-[13px] font-bold text-[#282C3F]">No seller orders yet</p>
            <p className="mx-auto mt-1 max-w-sm text-[11.5px] leading-5 text-[#535766]">When a shopper buys one of your products, the order appears here for acceptance.</p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {data.orders.map((order) => (
              <article key={order.id} className="rounded-[4px] border border-[#EAEAEC] bg-white">
                <div className="flex flex-wrap items-start justify-between gap-3 p-5">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[.08em] text-[#94969F]">Seller order · {order.id.slice(-8).toUpperCase()}</p>
                    <p className="mt-1 text-[13px] font-bold text-[#282C3F]">Parent order {order.order.id.slice(-8).toUpperCase()}</p>
                    <p className="mt-1 text-[11px] text-[#535766]">{new Date(order.createdAt).toLocaleString("en-BD")}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[14px] font-extrabold text-[#282C3F]">{money(order.subtotalPaisa)}</p>
                    <span className={`mt-1.5 inline-flex rounded-[4px] px-2 py-1 text-[9px] font-bold uppercase tracking-[.08em] ${
                      order.status === "PENDING_ACCEPTANCE" ? "bg-[#FFF4EC] text-[#C4621F]" : order.status === "DELIVERED" ? "bg-[#EAF7F3] text-[#03A685]" : "bg-[#F5F5F6] text-[#535766]"
                    }`}>
                      {order.status.replaceAll("_", " ")}
                    </span>
                    <Link href={`/seller/orders/${encodeURIComponent(order.id)}/invoice`} className="mt-2 flex items-center justify-end gap-1 text-[10.5px] font-bold text-[#FF3F6C] underline">
                      <FileText size={12} aria-hidden /> Invoice
                    </Link>
                  </div>
                </div>

                {order.status === "AWAITING_ADMIN_CONFIRMATION" ? (
                  <p className="border-t border-[#EAEAEC] px-5 py-3 text-[10.5px] text-[#535766]">
                    ANAN Admin is confirming this cash-on-delivery order. You can accept it after that.
                  </p>
                ) : null}

                <div className="grid gap-4 border-t border-[#EAEAEC] px-5 py-4 sm:grid-cols-2">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#94969F]">Items</p>
                    {order.items.map((item) => (
                      <p key={item.id} className="mt-1 text-[11.5px] text-[#535766]">
                        {item.productNameEn}
                        {item.variantColorName || item.variantSize ? (
                          <span className="text-[#94969F]">
                            {" "}· {[item.variantColorName, item.variantSize ? `Size ${item.variantSize}` : null].filter(Boolean).join(" / ")}
                            {item.variantSku ? ` · ${item.variantSku}` : ""}
                          </span>
                        ) : null}{" "}
                        × {item.quantity} · {money(item.lineTotalPaisa)}
                      </p>
                    ))}
                  </div>
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#94969F]">Delivery details</p>
                    <p className="mt-1 text-[11.5px] text-[#535766]">{order.order.addressSnapshot.recipientName || "Customer"} · {order.order.addressSnapshot.phone || ""}</p>
                    <div className="mt-1.5">
                      <ContactActions phone={order.order.addressSnapshot.phone} name={order.order.addressSnapshot.recipientName} orderRef={order.id.slice(-8).toUpperCase()} />
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#94969F]">
                      {[order.order.addressSnapshot.addressLine, order.order.addressSnapshot.upazila, order.order.addressSnapshot.district].filter(Boolean).join(", ")}
                    </p>
                  </div>
                </div>

                {order.shipment?.trackingNumber ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAEAEC] px-5 py-3.5 text-[11.5px] text-[#535766]">
                    <span className="inline-flex items-center gap-1.5">
                      <Truck size={14} className="text-[#FF3F6C]" aria-hidden />
                      <span><strong className="text-[#282C3F]">{order.shipment.courierName ?? "Courier"}</strong> · {order.shipment.trackingNumber}{order.shipment.providerStatus ? ` · ${order.shipment.providerStatus}` : ""}</span>
                      {order.shipment.trackingUrl ? <a href={order.shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className="font-bold text-[#FF3F6C] underline">Track</a> : null}
                    </span>
                    <span className="flex gap-2">
                      <button disabled={busy === `refresh:${order.id}`} onClick={() => void refreshDelivery(order.id)} className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#D4D5D9] px-2.5 text-[10px] font-bold uppercase tracking-[.04em] text-[#535766] disabled:opacity-50">
                        {busy === `refresh:${order.id}` ? <LoaderCircle size={11} className="animate-spin" aria-hidden /> : <RefreshCw size={11} aria-hidden />} Refresh status
                      </button>
                      <button disabled={busy === `cancel:${order.id}`} onClick={() => void cancelBooking(order.id)} className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#FFD4C7] px-2.5 text-[10px] font-bold uppercase tracking-[.04em] text-[#B23A18] disabled:opacity-50">
                        Cancel booking
                      </button>
                    </span>
                  </div>
                ) : ["ACCEPTED", "PROCESSING", "SHIPPED"].includes(order.status) ? (
                  <div className="space-y-3 border-t border-[#EAEAEC] px-5 py-3.5">
                    <div className="flex flex-wrap items-end gap-2">
                      <p className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-[#535766]">
                        <Package size={13} className="text-[#FF3F6C]" aria-hidden /> {order.parcelReadyAt ? "Parcel ready — weight & size can be updated" : "Pack the parcel, then mark it ready"}
                      </p>
                      {([
                        ["weightGrams", "Weight (g)"],
                        ["lengthCm", "Length (cm)"],
                        ["widthCm", "Width (cm)"],
                        ["heightCm", "Height (cm)"],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="text-[9px] font-bold uppercase tracking-[.06em] text-[#94969F]">
                          {label}
                          <input type="number" min={1} value={parcelInputs[order.id]?.[key] ?? ""} onChange={(e) => setParcelInputs((current) => ({ ...current, [order.id]: { ...(current[order.id] ?? {}), [key]: e.target.value } }))} className="mt-0.5 block h-8 w-20 rounded-[4px] border border-[#D4D5D9] px-2 text-[11px] text-[#282C3F]" />
                        </label>
                      ))}
                      <button disabled={busy === `ready:${order.id}`} onClick={() => void markReady(order.id)} className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#282C3F] px-3 text-[10.5px] font-bold uppercase tracking-[.04em] text-[#282C3F] disabled:opacity-50">
                        {busy === `ready:${order.id}` ? <LoaderCircle size={12} className="animate-spin" aria-hidden /> : <Package size={12} aria-hidden />} {order.parcelReadyAt ? "Update parcel" : "Mark parcel ready"}
                      </button>
                    </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="inline-flex items-center gap-1.5 text-[10.5px] text-[#535766]">
                      <Truck size={13} className="text-[#FF3F6C]" aria-hidden /> Book a courier for this parcel
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <select aria-label="Delivery partner" className="h-9 rounded-[4px] border border-[#D4D5D9] px-2 text-[11px] font-semibold text-[#282C3F]" value={bookingChoice[order.id] ?? couriers.find((c) => c.enabled && c.ready)?.provider ?? couriers.find((c) => c.enabled)?.provider ?? ""} onChange={(e) => setBookingChoice((current) => ({ ...current, [order.id]: e.target.value, }))}>
                        {couriers.length === 0 ? <option value="">No courier available — connect one under Delivery</option> : null}
                        {couriers.map((courier) => (
                          <option key={courier.provider} value={courier.provider} disabled={!courier.ready}>
                            {courier.label}{courier.ready ? "" : courier.enabled ? " (keys missing)" : " (off)"}
                          </option>
                        ))}
                      </select>
                      <button disabled={busy === `book:${order.id}` || !order.parcelReadyAt} title={order.parcelReadyAt ? undefined : "Mark the parcel ready for pickup first"} onClick={() => void bookDelivery(order.id)} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#282C3F] px-3.5 text-[10.5px] font-bold uppercase tracking-[.04em] text-white disabled:opacity-40">
                        {busy === `book:${order.id}` ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Truck size={13} aria-hidden />} Book parcel
                      </button>
                    </div>
                  </div>
                  </div>
                ) : null}

                {order.rejectionReason ? (
                  <p className="border-t border-[#EAEAEC] px-5 py-2.5 text-[11px] font-semibold text-rose-700">Rejected: {order.rejectionReason}</p>
                ) : null}

                {order.status === "PENDING_ACCEPTANCE" ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAEAEC] px-5 py-3.5">
                    <p className="inline-flex items-center gap-1.5 text-[10.5px] text-[#535766]">
                      <Clock3 size={13} className="text-[#FF905A]" aria-hidden /> {acceptanceLabel}
                      {order.acceptanceDeadlineAt ? ` · ${new Date(order.acceptanceDeadlineAt).toLocaleString("en-BD")}` : ""}
                    </p>
                    <input aria-label="Rejection reason" placeholder="Reason for rejecting (required)" value={rejectReasons[order.id] ?? ""} onChange={(e) => setRejectReasons((current) => ({ ...current, [order.id]: e.target.value }))} className="h-9 min-w-44 flex-1 rounded-[4px] border border-[#D4D5D9] px-2.5 text-[11px] text-[#282C3F]" />
                    <div className="flex gap-2">
                      <button disabled={busy === order.id} onClick={() => void action(order.id, "reject")} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-3 text-[10.5px] font-bold uppercase tracking-[.04em] text-[#535766] transition hover:border-[#282C3F] disabled:opacity-50">
                        <X size={13} aria-hidden /> Reject
                      </button>
                      <button disabled={busy === order.id} onClick={() => void action(order.id, "accept")} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#FF3F6C] px-4 text-[10.5px] font-bold uppercase tracking-[.04em] text-white transition hover:bg-[#E6325C] disabled:opacity-50">
                        {busy === order.id ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Check size={13} aria-hidden />} Accept order
                      </button>
                    </div>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      <p className="flex items-start gap-2 text-[10.5px] leading-5 text-[#94969F]">
        <ImageIcon size={13} className="mt-0.5 shrink-0" aria-hidden />
        Products and images are reviewed by ANAN Admin. A listing is only public after approval.
      </p>
    </div>
  );
}
