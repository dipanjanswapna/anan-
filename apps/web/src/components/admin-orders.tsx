"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, BadgeCheck, FileText, RefreshCw, ShieldCheck, Truck, XCircle } from "lucide-react";
import { confirmAction } from "@/components/confirm-dialog";
import { ContactActions } from "@/components/contact-actions";

type Shipment = { courierName: string; trackingNumber: string | null; status: string; trackingUrl: string | null; events: { id: string; status: string; description: string; occurredAt: string }[] } | null;
type SellerOrder = { id: string; status: string; seller: { storeName: string; storeSlug: string }; shipment: Shipment };
type Order = { id: string; status: string; paymentStatus: string; paymentMethod: string; totalPaisa: string; createdAt: string; customer: { id: string; name: string | null; phone: string | null }; sellerOrders: SellerOrder[] };
type Count = { status: string; count: number };
const filters = ["ALL", "PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"];
const money = (paisa: string) => new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 2 }).format(Number(paisa) / 100);
const pretty = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const method = (value: string) => value === "CASH_ON_DELIVERY" ? "Cash on delivery" : value === "SSLCOMMERZ" ? "Online payment" : value;

export function AdminOrders() {
  const [filter, setFilter] = useState("ALL");
  const [orders, setOrders] = useState<Order[]>([]);
  const [counts, setCounts] = useState<Count[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async (status: string) => {
    setLoading(true); setError("");
    try {
      const query = status === "ALL" ? "" : `?status=${encodeURIComponent(status)}`;
      const response = await fetch(`/api/admin/orders${query}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to load orders.");
      setOrders(data.orders ?? []); setCounts(data.counts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load orders.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(filter); }, [filter, load]);
  const countFor = (status: string) => counts.find((item) => item.status === status)?.count ?? 0;

  async function decide(id: string, decision: "CONFIRM" | "DECLINE") {
    if (decision === "DECLINE" && !(await confirmAction({ title: "Decline this order?", message: "Stock goes back on sale and the order is cancelled.", confirmLabel: "Decline order", danger: true }))) return;
    setBusy(id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/admin/orders/${encodeURIComponent(id)}/confirm-cod`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          decision,
          ...(decision === "DECLINE" ? { note: "Declined by Admin from the order console." } : {}),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Order update failed.");
      setNotice(decision === "CONFIRM" ? "Cash-on-delivery order confirmed. Sellers can accept it now." : "Order declined, cancelled and stock restored.");
      await load(filter);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Order update failed.");
    } finally { setBusy(""); }
  }

  return <div><div className="min-w-0">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">ANAN Admin Console</p><h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] text-[#282C3F]">Order management</h1><p className="mt-1 text-sm text-[#535766]">Confirm cash-on-delivery orders, then monitor seller fulfilment and courier updates.</p></div>
      <div className="flex flex-wrap gap-2"><button onClick={() => void load(filter)} className="inline-flex items-center gap-2 rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white"><RefreshCw size={14}/> Refresh</button></div>
    </header>
    <section aria-label="Order status totals" className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {filters.slice(1).map((status) => <div key={status} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-[#535766]">{pretty(status)}</p><p className="mt-2 text-2xl font-extrabold text-[#282C3F]">{countFor(status)}</p></div>)}
    </section>
    <nav aria-label="Filter orders" className="mt-7 flex flex-wrap gap-2">{filters.map((status) => <button key={status} onClick={() => setFilter(status)} aria-pressed={filter === status} className={`rounded-full px-4 py-2 text-xs font-bold ${filter === status ? "bg-brand-600 text-white" : "border border-[#EAEAEC] bg-white text-[#535766]"}`}>{status === "ALL" ? "All orders" : pretty(status)}</button>)}</nav>
    {error && <p role="alert" className="mt-5 flex items-center gap-2 rounded-[4px] bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={16}/>{error}</p>}
    {notice && <p role="status" className="mt-5 flex items-center gap-2 rounded-[4px] bg-emerald-50 p-3 text-sm text-emerald-800"><BadgeCheck size={16}/>{notice}</p>}
    {loading ? <p className="py-20 text-center text-sm text-[#535766]">Loading orders…</p> : !orders.length ? <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center text-sm text-[#535766]">No orders in this view.</div> :
      <div className="mt-6 space-y-4">{orders.map((order) => <article key={order.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-extrabold text-[#282C3F]">Order #{order.id.slice(-8).toUpperCase()}</h2><p className="mt-1 text-xs text-[#535766]">{new Date(order.createdAt).toLocaleString("en-BD")} · {order.customer.name || "Customer"} · {order.customer.phone || "No phone"}</p><div className="mt-1"><ContactActions phone={order.customer.phone} name={order.customer.name} orderRef={order.id.slice(-8).toUpperCase()} size="xs" /></div></div><div className="text-right"><p className="font-extrabold text-[#282C3F]">{money(order.totalPaisa)}</p><p className="mt-1 text-xs text-[#535766]">{pretty(order.status)} · {method(order.paymentMethod)} · Payment {pretty(order.paymentStatus)}</p><Link href={`/admin/orders/${encodeURIComponent(order.id)}/invoice`} className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-brand-700 underline"><FileText size={12}/> Invoice</Link></div></div>

        {order.status === "PENDING_ADMIN_CONFIRMATION" ? (
          <section className="mt-4 rounded-[4px] border border-[#FFF0D9] bg-[#FFFBF3] p-4">
            <p className="text-sm font-bold text-[#8A5A12]">Cash-on-delivery confirmation needed</p>
            <p className="mt-1 text-xs text-[#7A5C2E]">Call the customer and check the address. Confirm to send the order to sellers. Decline to cancel it and restore stock.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={busy === order.id} onClick={() => void decide(order.id, "CONFIRM")} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-emerald-700 px-4 text-[11px] font-bold uppercase tracking-[.04em] text-white disabled:opacity-50"><BadgeCheck size={13}/> Confirm COD</button>
              <button disabled={busy === order.id} onClick={() => void decide(order.id, "DECLINE")} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] bg-white px-4 text-[11px] font-bold uppercase tracking-[.04em] text-[#535766] disabled:opacity-50"><XCircle size={13}/> Decline</button>
            </div>
          </section>
        ) : null}

        <div className="mt-4 grid gap-3 md:grid-cols-2">{order.sellerOrders.map((child) => <section key={child.id} className="rounded-[4px] bg-[#F5F5F6] p-4"><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-bold text-[#282C3F]">{child.seller.storeName}</p><span className="text-[11px] font-bold text-brand-700">{pretty(child.status)}</span></div>{child.shipment ? <div className="mt-3 space-y-1 text-xs text-[#535766]"><p className="flex items-center gap-2"><Truck size={13}/>{child.shipment.courierName} · {child.shipment.status}</p><p>Tracking: {child.shipment.trackingNumber || "Not assigned"}</p>{child.shipment.trackingUrl && <a href={child.shipment.trackingUrl} target="_blank" rel="noreferrer" className="inline-block font-bold text-brand-700 underline">Courier tracking</a>}<p>{child.shipment.events.length} recent tracking event(s)</p></div> : <p className="mt-3 text-xs text-[#535766]">Shipment not created yet.</p>}</section>)}</div>
      </article>)}</div>}
    <p className="mt-8 flex items-start gap-2 text-xs text-[#94969F]"><ShieldCheck size={15} className="mt-0.5 shrink-0"/> Admin controls cash-on-delivery confirmation. Seller acceptance and courier updates stay with the seller workflow.</p>
  </div></div>;
}
