"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, FileText, RefreshCw, ShieldCheck, Truck } from "lucide-react";
import { ContactActions } from "@/components/contact-actions";

type Shipment = { courierName: string; trackingNumber: string | null; status: string; trackingUrl: string | null; events: { id: string; status: string; description: string; occurredAt: string }[] } | null;
type SellerOrder = { id: string; status: string; seller: { storeName: string; storeSlug: string }; shipment: Shipment };
type Order = { id: string; status: string; paymentStatus: string; paymentMethod: string; totalPaisa: string; createdAt: string; customer: { id: string; name: string | null; phone: string | null }; sellerOrders: SellerOrder[] };
type Count = { status: string; count: number };
const filters = ["ALL", "PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE", "PROCESSING", "PARTIALLY_SHIPPED", "SHIPPED", "PARTIALLY_COMPLETED", "DELIVERED", "CANCELLED"];
const money = (paisa: string) => new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 2 }).format(Number(paisa) / 100);
const pretty = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const method = (value: string) => ({ CASH_ON_DELIVERY: "Cash on delivery", SSLCOMMERZ: "SSLCommerz", BKASH_MERCHANT: "bKash merchant", BKASH: "bKash", NAGAD: "Nagad", ROCKET: "Rocket", UPAY: "uPay" } as Record<string, string>)[value] ?? value;

export function AdminOrders() {
  const [filter, setFilter] = useState("ALL");
  const [orders, setOrders] = useState<Order[]>([]);
  const [counts, setCounts] = useState<Count[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  return <div><div className="min-w-0">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">ANAN Admin Console</p><h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] text-[#282C3F]">Order management</h1><p className="mt-1 text-sm text-[#535766]">Orders go straight to the seller. Admin watches fulfilment, courier updates and disputes.</p></div>
      <div className="flex flex-wrap gap-2"><button onClick={() => void load(filter)} className="inline-flex items-center gap-2 rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white"><RefreshCw size={14}/> Refresh</button></div>
    </header>
    <section aria-label="Order status totals" className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {filters.slice(1).map((status) => <div key={status} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-[#535766]">{pretty(status)}</p><p className="mt-2 text-2xl font-extrabold text-[#282C3F]">{countFor(status)}</p></div>)}
    </section>
    <nav aria-label="Filter orders" className="mt-7 flex flex-wrap gap-2">{filters.map((status) => <button key={status} onClick={() => setFilter(status)} aria-pressed={filter === status} className={`rounded-full px-4 py-2 text-xs font-bold ${filter === status ? "bg-brand-600 text-white" : "border border-[#EAEAEC] bg-white text-[#535766]"}`}>{status === "ALL" ? "All orders" : pretty(status)}</button>)}</nav>
    {error && <p role="alert" className="mt-5 flex items-center gap-2 rounded-[4px] bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={16}/>{error}</p>}
    {loading ? <p className="py-20 text-center text-sm text-[#535766]">Loading orders…</p> : !orders.length ? <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center text-sm text-[#535766]">No orders in this view.</div> :
      <div className="mt-6 space-y-4">{orders.map((order) => <article key={order.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-extrabold text-[#282C3F]">Order #{order.id.slice(-8).toUpperCase()}</h2><p className="mt-1 text-xs text-[#535766]">{new Date(order.createdAt).toLocaleString("en-BD")} · {order.customer.name || "Customer"} · {order.customer.phone || "No phone"}</p><div className="mt-1"><ContactActions phone={order.customer.phone} name={order.customer.name} orderRef={order.id.slice(-8).toUpperCase()} size="xs" /></div></div><div className="text-right"><p className="font-extrabold text-[#282C3F]">{money(order.totalPaisa)}</p><p className="mt-1 text-xs text-[#535766]">{pretty(order.status)} · {method(order.paymentMethod)} · Payment {pretty(order.paymentStatus)}</p><Link href={`/admin/orders/${encodeURIComponent(order.id)}/invoice`} className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-brand-700 underline"><FileText size={12}/> Invoice</Link></div></div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">{order.sellerOrders.map((child) => <section key={child.id} className="rounded-[4px] bg-[#F5F5F6] p-4"><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-bold text-[#282C3F]">{child.seller.storeName}</p><span className="text-[11px] font-bold text-brand-700">{pretty(child.status)}</span></div>{child.shipment ? <div className="mt-3 space-y-1 text-xs text-[#535766]"><p className="flex items-center gap-2"><Truck size={13}/>{child.shipment.courierName} · {child.shipment.status}</p><p>Tracking: {child.shipment.trackingNumber || "Not assigned"}</p>{child.shipment.trackingUrl && <a href={child.shipment.trackingUrl} target="_blank" rel="noreferrer" className="inline-block font-bold text-brand-700 underline">Courier tracking</a>}<p>{child.shipment.events.length} recent tracking event(s)</p></div> : <p className="mt-3 text-xs text-[#535766]">Shipment not created yet.</p>}</section>)}</div>
      </article>)}</div>}
    <p className="mt-8 flex items-start gap-2 text-xs text-[#5F636E]"><ShieldCheck size={15} className="mt-0.5 shrink-0"/> Admin does not approve orders. The seller accepts, packs and ships each order, and calls the customer when a cash-on-delivery order needs a word.</p>
  </div></div>;
}
