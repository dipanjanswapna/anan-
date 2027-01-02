"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { formatDateTime, formatTaka } from "@/lib/format";
import { confirmAction } from "@/components/confirm-dialog";

type Type = { id: string; code: string; nameEn: string; description: string | null; defaultDeliveryMode: string; isActive: boolean; productCount: number; inputSchema: Field[] };
type Field = { key: string; label: string; type: string; required: boolean; options?: string[] };
type Plan = { id: string; name: string; pricePaisa: number; costPaisa: number; durationDays: number | null; stockLabel: string | null; isActive: boolean };
type Product = {
  id: string; slug: string; nameEn: string; status: string; deliveryMode: string; pricePaisa: number; supplierKey: string | null;
  downloadUrl: string | null; slaMinutes: number; type: { code: string; nameEn: string }; plans: Plan[];
};
type OrderRow = {
  id: string; orderNumber: string; status: string; paymentMethod: string; totalPaisa: number;
  customer: { name: string | null; phone: string }; createdAt: string;
  items: { id: string; productNameEn: string; planName: string; quantity: number; fulfillmentStatus: string; lastError: string | null }[];
};
type OrderDetail = {
  id: string; orderNumber: string; status: string; paymentMethod: string; paymentReference: string | null; paidAt: string | null;
  totalPaisa: number; createdAt: string; customer: { name: string | null; phone: string; email: string | null };
  items: { id: string; productName: string; planName: string; quantity: number; fulfillmentStatus: string; attempts: number; lastError: string | null; providerRef: string | null; input: Record<string, unknown> | null; deliveries: { id: string; type: string; note: string | null; code: string | null }[] }[];
  events: { id: string; eventType: string; note: string | null; actorRole: string; createdAt: string }[];
};
type Summary = {
  orders: Record<string, number>; products: Record<string, number>; codes: Record<string, number>;
  lowStock: { id: string; nameEn: string; available: number }[];
  finance: { revenuePaisa: number; costPaisa: number; marginPaisa: number; refundedPaisa: number; refundCount: number };
  subscriptions: Record<string, number>;
  providers: { configured: string[]; attempted: number; delivered: number; successRate: number | null };
};
type Supplier = {
  id: string; key: string; name: string; kind: string; contactNote: string | null; isActive: boolean; adapterConfigured: boolean;
};
type Subscription = {
  id: string; status: string; autoRenew: boolean; consentAt: string | null; startsAt: string; expiresAt: string;
  durationDays: number; renewalPricePaisa: number; customer: { name: string | null; phone: string; email: string | null };
  product: { nameEn: string; slug: string }; plan: { name: string } | null; orderNumber: string;
  renewals: { id: string; status: string; amountPaisa: number; periodEnd: string; createdAt: string }[];
};
type LedgerEntry = { id: string; kind: string; amountPaisa: number; costPaisa: number; orderNumber: string | null; note: string | null; createdAt: string };

const MODES = ["CODE_POOL", "MANUAL", "PROVIDER_API", "INSTANT_DOWNLOAD"];
const STATUSES = ["PENDING_PAYMENT", "PAID", "QUEUED", "PROCESSING", "DELIVERED", "REQUIRES_REVIEW", "FAILED", "PARTIALLY_DELIVERED", "REFUND_PENDING", "REFUNDED", "CANCELLED"];

async function api(path: string, init?: RequestInit) {
  const response = await fetch(`/api/admin/digital/${path}`, {
    ...init,
    headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...(init?.headers ?? {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.message === "string" ? payload.message : Array.isArray(payload.message) ? payload.message.join(", ") : "Request failed.");
  return payload;
}

function tk(value: string) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

const statusTone = (status: string) =>
  status === "DELIVERED" ? "bg-[#E9F8F3] text-[#0b6b56]"
  : status === "REQUIRES_REVIEW" || status === "FAILED" ? "bg-[#FFF0F4] text-[#d92c52]"
  : status === "REFUNDED" || status === "CANCELLED" ? "bg-[#F5F5F6] text-[#535766]"
  : "bg-[#EEF4FF] text-[#3155a6]";

export function AdminDigital() {
  const [tab, setTab] = useState<"orders" | "products" | "types" | "suppliers" | "subscriptions" | "finance">("orders");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [orderCounts, setOrderCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [types, setTypes] = useState<Type[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [adapters, setAdapters] = useState<string[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [subscriptionCounts, setSubscriptionCounts] = useState<Record<string, number>>({});
  const [subscriptionFilter, setSubscriptionFilter] = useState("");
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [pricingFor, setPricingFor] = useState<Product | null>(null);
  const [planDrafts, setPlanDrafts] = useState<Plan[]>([]);
  const [supplierForm, setSupplierForm] = useState({ key: "", name: "", kind: "API", contactNote: "" });
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [codesFor, setCodesFor] = useState<string | null>(null);
  const [codeText, setCodeText] = useState("");
  const [codeCounts, setCodeCounts] = useState<Record<string, number>>({});
    const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [productForm, setProductForm] = useState({
    typeId: "", nameEn: "", shortDescription: "", instructions: "", deliveryMode: "CODE_POOL", status: "DRAFT",
    price: "", planName: "Standard", supplierKey: "", downloadUrl: "", slaMinutes: "15",
  });
  const [typeForm, setTypeForm] = useState({ code: "", nameEn: "", description: "", defaultDeliveryMode: "CODE_POOL", schema: '[{"key":"player_id","label":"Player ID","type":"text","required":true}]' });

  const load = useCallback(async () => {
    setError("");
    try {
      const [sum, orderPage, productPage, typePage, supplierPage, subscriptionPage, ledgerPage] = await Promise.all([
        api("summary"),
        api(`orders?limit=30${status ? `&status=${status}` : ""}${search ? `&search=${encodeURIComponent(search)}` : ""}`),
        api("products?limit=50"),
        api("types"),
        api("suppliers"),
        api(`subscriptions${subscriptionFilter ? `?status=${subscriptionFilter}` : ""}`),
        api("ledger"),
      ]);
      setSummary(sum);
      setOrders(orderPage.items ?? []);
      setOrderCounts(orderPage.counts ?? {});
      setProducts(productPage.items ?? []);
      setTypes(typePage.types ?? []);
      setSuppliers(supplierPage.suppliers ?? []);
      setAdapters(supplierPage.adapters ?? []);
      setSubscriptions(subscriptionPage.subscriptions ?? []);
      setSubscriptionCounts(subscriptionPage.counts ?? {});
      setLedger(ledgerPage.entries ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load digital commerce data.");
    }
  }, [search, status, subscriptionFilter]);

  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(""); try {
      await action();
      toast(success);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  const openOrder = async (id: string) => {
    setError("");
    try {
      const payload = await api(`orders/${id}`);
      setDetail(payload.order);
      setReference("");
      setNote("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load the order.");
    }
  };

  const openPricing = (product: Product) => {
    setPricingFor(product);
    setPlanDrafts(product.plans.map((plan) => ({ ...plan })));
  };

  const openCodes = async (id: string) => {
    setCodesFor(id); setCodeText(""); setCodeCounts({});
    try {
      const payload = await api(`products/${id}/codes`);
      setCodeCounts(payload.counts ?? {});
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load code stock.");
    }
  };

  const createProduct = () =>
    run(async () => {
      const type = types.find((row) => row.id === productForm.typeId);
      if (!type) throw new Error("Choose a product type.");
      if (!productForm.nameEn.trim()) throw new Error("Product name is required.");
      await api("products", {
        method: "POST",
        body: JSON.stringify({
          typeId: type.id,
          nameEn: productForm.nameEn.trim(),
          shortDescription: productForm.shortDescription || undefined,
          instructions: productForm.instructions || undefined,
          deliveryMode: productForm.deliveryMode,
          status: productForm.status,
          pricePaisa: tk(productForm.price),
          supplierKey: productForm.supplierKey || undefined,
          downloadUrl: productForm.downloadUrl || undefined,
          slaMinutes: Number(productForm.slaMinutes) || 15,
          plans: [{ name: productForm.planName || "Standard", pricePaisa: tk(productForm.price) }],
        }),
      });
      setProductForm((current) => ({ ...current, nameEn: "", shortDescription: "", instructions: "", price: "" }));
    }, "Digital product saved. Approve it to publish on the storefront.");

  if (!summary && !error) return <p className="p-6 text-sm text-[#535766]">Loading digital commerce…</p>;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10.5px] font-extrabold uppercase tracking-[.14em] text-[#C21847]">Digital commerce</p>
          <h1 className="mt-1 text-[26px] font-extrabold tracking-[-.02em] text-[#282C3F]">Control center</h1>
          <p className="mt-1 text-xs text-[#535766]">Approve products, verify payments, deliver manually and protect code stock.</p>
        </div>
        <button onClick={() => void load()} className="h-9 rounded-[4px] border border-[#D4D5D9] bg-white px-4 text-xs font-extrabold text-[#282C3F] hover:border-[#FF3F6C]">Refresh</button>
      </header>

      {summary && (
        <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {[
            ["Pending payment", summary.orders.PENDING_PAYMENT ?? 0],
            ["Needs review", summary.orders.REQUIRES_REVIEW ?? 0],
            ["Delivered", summary.orders.DELIVERED ?? 0],
            ["Refunded", summary.orders.REFUNDED ?? 0],
            ["Approved products", summary.products.APPROVED ?? 0],
            ["Codes available", summary.codes.AVAILABLE ?? 0],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-3">
              <p className="text-[10px] font-extrabold uppercase tracking-[.08em] text-[#5F636E]">{label}</p>
              <p className="mt-1 text-xl font-extrabold text-[#282C3F]">{value}</p>
            </div>
          ))}
        </div>
      )}

      {summary && (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Net revenue", formatTaka(summary.finance.revenuePaisa)],
            ["Gross margin", formatTaka(summary.finance.marginPaisa)],
            ["Refunds", `${formatTaka(summary.finance.refundedPaisa)} (${summary.finance.refundCount})`],
            ["Provider success", summary.providers.successRate == null ? "No attempts" : `${summary.providers.successRate}%`],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-[4px] border border-[#EAEAEC] bg-gradient-to-br from-white to-[#FCFBFE] px-3 py-3">
              <p className="text-[10px] font-extrabold uppercase tracking-[.08em] text-[#5F636E]">{label}</p>
              <p className="mt-1 text-base font-extrabold text-[#282C3F]">{value}</p>
            </div>
          ))}
        </div>
      )}

      {summary && summary.lowStock.length > 0 && (
        <div className="rounded-[4px] border border-[#F2D9A6] bg-[#FFF7E6] px-4 py-3 text-xs text-[#a86a00]">
          <b>Low code stock:</b> {summary.lowStock.map((row) => `${row.nameEn} (${row.available})`).join(", ")}. Add codes before the next order.
        </div>
      )}

      
      {error && <p className="rounded-[4px] border border-[#F5C2CF] bg-[#FFF0F4] px-4 py-2.5 text-xs font-bold text-[#d92c52]">{error}</p>}

      <div className="flex gap-1 border-b border-[#EAEAEC]">
        {([["orders", "Fulfilment"], ["products", "Catalogue & codes"], ["types", "Product types"], ["suppliers", `Suppliers (${suppliers.length})`], ["subscriptions", `Subscriptions (${Object.values(subscriptionCounts).reduce((sum, value) => sum + value, 0)})`], ["finance", "Finance & ledger"]] as const).map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)} className={`-mb-px border-b-2 px-4 py-2 text-xs font-extrabold ${tab === key ? "border-[#FF3F6C] text-[#C21847]" : "border-transparent text-[#535766] hover:text-[#282C3F]"}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === "orders" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select value={status} onChange={(event) => setStatus(event.target.value)} className="h-9 rounded-[4px] border border-[#D4D5D9] bg-white px-2 text-xs font-semibold">
              <option value="">All statuses</option>
              {STATUSES.map((row) => <option key={row} value={row}>{row.replaceAll("_", " ")} {orderCounts[row] ? `(${orderCounts[row]})` : ""}</option>)}
            </select>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Order number, phone or name" className="h-9 min-w-[220px] flex-1 rounded-[4px] border border-[#D4D5D9] px-3 text-xs" />
            <button onClick={() => void load()} className="h-9 rounded-[4px] border border-[#D4D5D9] bg-white px-4 text-xs font-extrabold">Filter</button>
          </div>

          <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FCFBFE] text-[10px] uppercase tracking-[.06em] text-[#5F636E]">
                <tr><th className="px-3 py-2">Order</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Items</th><th className="px-3 py-2">Total</th><th className="px-3 py-2">Status</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id} className="border-t border-[#EAEAEC] align-top">
                    <td className="px-3 py-2.5"><p className="font-extrabold text-[#282C3F]">{order.orderNumber}</p><p className="mt-0.5 text-[10.5px] text-[#5F636E]">{formatDateTime(order.createdAt)}</p></td>
                    <td className="px-3 py-2.5"><p className="font-semibold text-[#282C3F]">{order.customer.name ?? "Customer"}</p><p className="text-[10.5px] text-[#5F636E]">{order.customer.phone}</p></td>
                    <td className="px-3 py-2.5"><p>{order.items.map((item) => `${item.productNameEn} · ${item.planName}`).join(", ")}</p>{order.items.some((item) => item.lastError) && <p className="mt-0.5 text-[10.5px] text-[#a86a00]">{order.items.find((item) => item.lastError)?.lastError}</p>}</td>
                    <td className="px-3 py-2.5 font-bold text-[#282C3F]">{formatTaka(order.totalPaisa)}</td>
                    <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-1 text-[10px] font-extrabold ${statusTone(order.status)}`}>{order.status.replaceAll("_", " ")}</span></td>
                    <td className="px-3 py-2.5"><button onClick={() => void openOrder(order.id)} className="h-7 rounded-[3px] border border-[#D4D5D9] px-2 text-[11px] font-extrabold hover:border-[#FF3F6C] hover:text-[#C21847]">Open</button></td>
                  </tr>
                ))}
                {!orders.length && <tr><td colSpan={6} className="px-3 py-10 text-center text-[#5F636E]">No digital orders match this filter.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "products" && (
        <div className="grid gap-4 xl:grid-cols-[1.25fr_.75fr]">
          <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FCFBFE] text-[10px] uppercase tracking-[.06em] text-[#5F636E]">
                <tr><th className="px-3 py-2">Product</th><th className="px-3 py-2">Mode</th><th className="px-3 py-2">Price</th><th className="px-3 py-2">Status</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr key={product.id} className="border-t border-[#EAEAEC]">
                    <td className="px-3 py-2.5"><p className="font-extrabold text-[#282C3F]">{product.nameEn}</p><p className="text-[10.5px] text-[#5F636E]">{product.type.nameEn} · /{product.slug}</p></td>
                    <td className="px-3 py-2.5 text-[11px]">{product.deliveryMode.replaceAll("_", " ")}</td>
                    <td className="px-3 py-2.5 font-bold">{formatTaka(product.pricePaisa)}</td>
                    <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-1 text-[10px] font-extrabold ${product.status === "APPROVED" ? "bg-[#E9F8F3] text-[#0b6b56]" : "bg-[#F5F5F6] text-[#535766]"}`}>{product.status}</span></td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button onClick={() => void run(() => api(`products/${product.id}`, { method: "PATCH", body: JSON.stringify({ status: product.status === "APPROVED" ? "DRAFT" : "APPROVED" }) }), product.status === "APPROVED" ? "Product unpublished." : "Product approved and published.")} disabled={busy} className="h-7 rounded-[3px] border border-[#D4D5D9] px-2 text-[11px] font-extrabold hover:border-[#FF3F6C]">{product.status === "APPROVED" ? "Unpublish" : "Approve"}</button>
                        <button onClick={() => openPricing(product)} className="h-7 rounded-[3px] border border-[#D4D5D9] px-2 text-[11px] font-extrabold hover:border-[#FF3F6C]">Pricing</button>
                        {product.deliveryMode === "CODE_POOL" && <button onClick={() => void openCodes(product.id)} className="h-7 rounded-[3px] border border-[#D4D5D9] px-2 text-[11px] font-extrabold hover:border-[#FF3F6C]">Codes</button>}
                      </div>
                    </td>
                  </tr>
                ))}
                {!products.length && <tr><td colSpan={5} className="px-3 py-10 text-center text-[#5F636E]">No digital products yet.</td></tr>}
              </tbody>
            </table>
            {codesFor && (
              <div className="border-t border-[#EAEAEC] bg-[#FCFBFE] p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-extrabold text-[#282C3F]">Secure code stock — {Object.entries(codeCounts).map(([key, value]) => `${key} ${value}`).join(" · ") || "empty"}</p>
                  <button onClick={() => setCodesFor(null)} className="text-[11px] font-bold text-[#5F636E] hover:text-[#C21847]">Close</button>
                </div>
                <textarea value={codeText} onChange={(event) => setCodeText(event.target.value)} placeholder="Paste one code per line" className="mt-2 min-h-[90px] w-full rounded-[4px] border border-[#D4D5D9] bg-white p-2 font-mono text-xs" />
                <button
                  onClick={() => void run(async () => {
                    const codes = codeText.split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
                    if (!codes.length) throw new Error("Paste at least one code.");
                    const payload = await api(`products/${codesFor}/codes`, { method: "POST", body: JSON.stringify({ codes }) });
                    setCodeText("");
                    await openCodes(codesFor);
                    return payload;
                  }, "Codes encrypted and added to stock.")}
                  disabled={busy}
                  className="mt-2 h-8 rounded-[3px] bg-[#282C3F] px-3 text-[11px] font-extrabold text-white"
                >
                  Add codes
                </button>
                <p className="mt-2 text-[10.5px] text-[#5F636E]">Codes are encrypted at rest and only decrypted for the buyer after verified delivery.</p>
              </div>
            )}
          </div>

          <form onSubmit={(event) => { event.preventDefault(); void createProduct(); }} className="h-fit rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <h2 className="text-sm font-extrabold text-[#282C3F]">New digital product</h2>
            <div className="mt-3 space-y-2.5">
              <label className="block"><span className="field-label">Product type *</span>
                <select value={productForm.typeId} onChange={(event) => setProductForm({ ...productForm, typeId: event.target.value })} className="field-input" required>
                  <option value="">Select type</option>
                  {types.map((type) => <option key={type.id} value={type.id}>{type.nameEn}</option>)}
                </select>
              </label>
              <label className="block"><span className="field-label">Name *</span><input value={productForm.nameEn} onChange={(event) => setProductForm({ ...productForm, nameEn: event.target.value })} className="field-input" required maxLength={140} /></label>
              <label className="block"><span className="field-label">Short description</span><input value={productForm.shortDescription} onChange={(event) => setProductForm({ ...productForm, shortDescription: event.target.value })} className="field-input" maxLength={200} /></label>
              <label className="block"><span className="field-label">Delivery instructions</span><textarea value={productForm.instructions} onChange={(event) => setProductForm({ ...productForm, instructions: event.target.value })} className="field-input min-h-[64px]" maxLength={800} /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className="field-label">Delivery mode</span><select value={productForm.deliveryMode} onChange={(event) => setProductForm({ ...productForm, deliveryMode: event.target.value })} className="field-input">{MODES.map((mode) => <option key={mode} value={mode}>{mode.replaceAll("_", " ")}</option>)}</select></label>
                <label className="block"><span className="field-label">Status</span><select value={productForm.status} onChange={(event) => setProductForm({ ...productForm, status: event.target.value })} className="field-input"><option value="DRAFT">Draft</option><option value="APPROVED">Approved</option></select></label>
                <label className="block"><span className="field-label">Price (৳) *</span><input value={productForm.price} onChange={(event) => setProductForm({ ...productForm, price: event.target.value })} className="field-input" inputMode="decimal" required /></label>
                <label className="block"><span className="field-label">Plan name</span><input value={productForm.planName} onChange={(event) => setProductForm({ ...productForm, planName: event.target.value })} className="field-input" /></label>
                <label className="block"><span className="field-label">SLA (minutes)</span><input value={productForm.slaMinutes} onChange={(event) => setProductForm({ ...productForm, slaMinutes: event.target.value })} className="field-input" inputMode="numeric" /></label>
                <label className="block"><span className="field-label">Supplier key</span><input value={productForm.supplierKey} onChange={(event) => setProductForm({ ...productForm, supplierKey: event.target.value })} className="field-input" placeholder="freefire" /></label>
              </div>
              {productForm.deliveryMode === "INSTANT_DOWNLOAD" && (
                <label className="block"><span className="field-label">Download URL (private)</span><input value={productForm.downloadUrl} onChange={(event) => setProductForm({ ...productForm, downloadUrl: event.target.value })} className="field-input" placeholder="https://…" /></label>
              )}
            </div>
            <button type="submit" disabled={busy} className="mt-3 h-9 w-full rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] text-xs font-extrabold text-white disabled:opacity-60">{busy ? "Saving…" : "Save product"}</button>
            <p className="mt-2 text-[10.5px] leading-5 text-[#5F636E]">Saving as a draft keeps it out of the storefront. Only approved products with an active plan are public.</p>
          </form>
        </div>
      )}

      {tab === "suppliers" && (
        <div className="grid gap-4 xl:grid-cols-[1.25fr_.75fr]">
          <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FCFBFE] text-[10px] uppercase tracking-[.06em] text-[#5F636E]">
                <tr><th className="px-3 py-2">Supplier</th><th className="px-3 py-2">Kind</th><th className="px-3 py-2">Adapter</th><th className="px-3 py-2">Route</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody>
                {suppliers.map((supplier) => (
                  <tr key={supplier.id} className="border-t border-[#EAEAEC]">
                    <td className="px-3 py-2.5"><p className="font-extrabold text-[#282C3F]">{supplier.name}</p><p className="font-mono text-[10.5px] text-[#5F636E]">{supplier.key}</p></td>
                    <td className="px-3 py-2.5">{supplier.kind}</td>
                    <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-1 text-[10px] font-extrabold ${supplier.adapterConfigured ? "bg-[#E9F8F3] text-[#0b6b56]" : "bg-[#FFF7E6] text-[#a86a00]"}`}>{supplier.adapterConfigured ? "Configured" : "Manual only"}</span></td>
                    <td className="px-3 py-2.5"><span className={`text-[10.5px] font-extrabold ${supplier.isActive ? "text-[#03A685]" : "text-[#d92c52]"}`}>{supplier.isActive ? "Active" : "Paused"}</span></td>
                    <td className="px-3 py-2.5 text-right"><button onClick={() => void run(() => api(`suppliers/${supplier.id}`, { method: "PATCH", body: JSON.stringify({ isActive: !supplier.isActive }) }), supplier.isActive ? "Supplier paused." : "Supplier enabled.")} disabled={busy} className="h-7 rounded-[3px] border border-[#D4D5D9] px-2 text-[11px] font-extrabold hover:border-[#FF3F6C]">{supplier.isActive ? "Pause" : "Enable"}</button></td>
                  </tr>
                ))}
                {!suppliers.length && <tr><td colSpan={5} className="px-3 py-10 text-center text-[#5F636E]">No suppliers configured.</td></tr>}
              </tbody>
            </table>
            <p className="border-t border-[#EAEAEC] bg-[#FCFBFE] px-3 py-2 text-[10.5px] text-[#5F636E]">Enabled adapters: {adapters.length ? adapters.join(", ") : "none"}. API tokens are read from deployment secrets and are never stored in the database or shown here.</p>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await api("suppliers", { method: "POST", body: JSON.stringify({ key: supplierForm.key.trim(), name: supplierForm.name.trim(), kind: supplierForm.kind, contactNote: supplierForm.contactNote || undefined }) });
                setSupplierForm({ key: "", name: "", kind: "API", contactNote: "" });
              }, "Supplier saved. Attach its key to a product delivery route.");
            }}
            className="h-fit rounded-[4px] border border-[#EAEAEC] bg-white p-4"
          >
            <h2 className="text-sm font-extrabold text-[#282C3F]">New supplier route</h2>
            <div className="mt-3 space-y-2.5">
              <label className="block"><span className="field-label">Supplier key *</span><input value={supplierForm.key} onChange={(event) => setSupplierForm({ ...supplierForm, key: event.target.value })} className="field-input font-mono" placeholder="freefire" required pattern="[a-zA-Z0-9_-]{2,40}" /></label>
              <label className="block"><span className="field-label">Display name *</span><input value={supplierForm.name} onChange={(event) => setSupplierForm({ ...supplierForm, name: event.target.value })} className="field-input" required /></label>
              <label className="block"><span className="field-label">Kind</span><select value={supplierForm.kind} onChange={(event) => setSupplierForm({ ...supplierForm, kind: event.target.value })} className="field-input"><option value="API">API</option><option value="MANUAL">Manual</option><option value="HYBRID">Hybrid</option></select></label>
              <label className="block"><span className="field-label">Internal note</span><textarea value={supplierForm.contactNote} onChange={(event) => setSupplierForm({ ...supplierForm, contactNote: event.target.value })} className="field-input min-h-[64px]" /></label>
            </div>
            <button type="submit" disabled={busy} className="mt-3 h-9 w-full rounded-[4px] bg-[#282C3F] text-xs font-extrabold text-white disabled:opacity-60">Save supplier</button>
          </form>
        </div>
      )}

      {tab === "subscriptions" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select value={subscriptionFilter} onChange={(event) => setSubscriptionFilter(event.target.value)} className="h-9 rounded-[4px] border border-[#D4D5D9] bg-white px-2 text-xs font-semibold">
              <option value="">All subscriptions</option>
              {["ACTIVE", "EXPIRING", "CANCELLED", "EXPIRED"].map((row) => <option key={row} value={row}>{row} {subscriptionCounts[row] ? `(${subscriptionCounts[row]})` : ""}</option>)}
            </select>
            <p className="text-[11px] text-[#5F636E]">Renewal is recorded only after ANAN verifies the payment reference. Expiring means seven days or fewer remain.</p>
          </div>
          <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FCFBFE] text-[10px] uppercase tracking-[.06em] text-[#5F636E]">
                <tr><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Subscription</th><th className="px-3 py-2">Term</th><th className="px-3 py-2">Renewal</th><th className="px-3 py-2">Status</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody>
                {subscriptions.map((subscription) => (
                  <tr key={subscription.id} className="border-t border-[#EAEAEC] align-top">
                    <td className="px-3 py-2.5"><p className="font-semibold text-[#282C3F]">{subscription.customer.name ?? "Customer"}</p><p className="text-[10.5px] text-[#5F636E]">{subscription.customer.phone}</p></td>
                    <td className="px-3 py-2.5"><p className="font-bold text-[#282C3F]">{subscription.product.nameEn}</p><p className="text-[10.5px] text-[#5F636E]">{subscription.plan?.name ?? "Plan"} · {subscription.orderNumber}</p></td>
                    <td className="px-3 py-2.5"><p>{formatDateTime(subscription.startsAt)}</p><p className="text-[10.5px] text-[#5F636E]">to {formatDateTime(subscription.expiresAt)}</p></td>
                    <td className="px-3 py-2.5"><p>{formatTaka(subscription.renewalPricePaisa)} · {subscription.durationDays}d</p><p className={`text-[10.5px] ${subscription.autoRenew ? "text-[#03A685]" : "text-[#5F636E]"}`}>{subscription.autoRenew ? "Consent recorded" : "No auto-renew"}</p></td>
                    <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-1 text-[10px] font-extrabold ${statusTone(subscription.status === "EXPIRING" ? "REQUIRES_REVIEW" : subscription.status === "CANCELLED" ? "CANCELLED" : "DELIVERED")}`}>{subscription.status}</span></td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button disabled={busy || subscription.status === "CANCELLED"} onClick={() => void run(() => api(`subscriptions/${subscription.id}/renew`, { method: "POST", body: JSON.stringify({ note: "Renewal recorded from the Admin console." }) }), "Renewal recorded and expiry extended.")} className="h-7 rounded-[3px] bg-[#03A685] px-2 text-[10px] font-extrabold text-white disabled:opacity-50">Record renewal</button>
                        <button disabled={busy || subscription.status === "CANCELLED"} onClick={async () => { if (await confirmAction({ title: "Cancel this subscription?", message: "Delivered access is not revoked.", confirmLabel: "Cancel subscription", danger: true })) void run(() => api(`subscriptions/${subscription.id}/cancel`, { method: "POST", body: JSON.stringify({ note: "Cancelled from the Admin console." }) }), "Subscription cancelled."); }} className="h-7 rounded-[3px] border border-[#d92c52] px-2 text-[10px] font-extrabold text-[#d92c52] disabled:opacity-50">Cancel</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!subscriptions.length && <tr><td colSpan={6} className="px-3 py-10 text-center text-[#5F636E]">No subscriptions match this filter.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "finance" && summary && (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Net revenue", formatTaka(summary.finance.revenuePaisa)],
              ["Supplier cost", formatTaka(summary.finance.costPaisa)],
              ["Gross margin", formatTaka(summary.finance.marginPaisa)],
              ["Refunded", formatTaka(summary.finance.refundedPaisa)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-3"><p className="text-[10px] font-extrabold uppercase tracking-[.08em] text-[#5F636E]">{label}</p><p className="mt-1 text-xl font-extrabold text-[#282C3F]">{value}</p></div>
            ))}
          </div>
          <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-3 text-xs text-[#535766]">
            <b className="text-[#282C3F]">Provider health:</b> {summary.providers.attempted} attempt(s), {summary.providers.delivered} delivered, {summary.providers.successRate == null ? "no rate yet" : `${summary.providers.successRate}% success`}. Configured adapters: {summary.providers.configured.join(", ") || "none"}. A sale is recognised only after ANAN verifies payment; refunds create a reversal entry and never delete the original.
          </div>
          <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FCFBFE] text-[10px] uppercase tracking-[.06em] text-[#5F636E]"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Entry</th><th className="px-3 py-2">Order</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Cost</th><th className="px-3 py-2">Note</th></tr></thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr key={entry.id} className="border-t border-[#EAEAEC]">
                    <td className="px-3 py-2">{formatDateTime(entry.createdAt)}</td>
                    <td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-[10px] font-extrabold ${entry.kind === "REFUND" ? "bg-[#FFF0F4] text-[#d92c52]" : "bg-[#E9F8F3] text-[#0b6b56]"}`}>{entry.kind}</span></td>
                    <td className="px-3 py-2 font-mono text-[10.5px]">{entry.orderNumber ?? "—"}</td>
                    <td className="px-3 py-2 font-bold">{formatTaka(entry.amountPaisa)}</td>
                    <td className="px-3 py-2">{formatTaka(entry.costPaisa)}</td>
                    <td className="px-3 py-2 text-[10.5px] text-[#535766]">{entry.note ?? "—"}</td>
                  </tr>
                ))}
                {!ledger.length && <tr><td colSpan={6} className="px-3 py-10 text-center text-[#5F636E]">No ledger entries yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "types" && (
        <div className="grid gap-4 xl:grid-cols-[1.2fr_.8fr]">
          <div className="space-y-2">
            {types.map((type) => (
              <div key={type.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-extrabold text-[#282C3F]">{type.nameEn} <span className="ml-1 rounded bg-[#F5F5F6] px-1.5 py-0.5 font-mono text-[10px] text-[#535766]">{type.code}</span></p>
                  <span className="text-[10.5px] font-bold text-[#5F636E]">{type.productCount} product(s) · {type.isActive ? "active" : "inactive"}</span>
                </div>
                <p className="mt-1 text-[11.5px] text-[#535766]">{type.description ?? "No description"}</p>
                <p className="mt-2 font-mono text-[10.5px] text-[#5F636E]">{type.inputSchema.map((field) => `${field.key}:${field.type}${field.required ? "*" : ""}`).join(" · ") || "No customer input fields"}</p>
              </div>
            ))}
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                let schema: unknown;
                try { schema = JSON.parse(typeForm.schema); } catch { throw new Error("Input schema must be valid JSON."); }
                await api("types", { method: "POST", body: JSON.stringify({ code: typeForm.code.toUpperCase(), nameEn: typeForm.nameEn, description: typeForm.description || undefined, defaultDeliveryMode: typeForm.defaultDeliveryMode, inputSchema: schema }) });
                setTypeForm({ code: "", nameEn: "", description: "", defaultDeliveryMode: "CODE_POOL", schema: "[]" });
              }, "Product type created.");
            }}
            className="h-fit rounded-[4px] border border-[#EAEAEC] bg-white p-4"
          >
            <h2 className="text-sm font-extrabold text-[#282C3F]">New product type</h2>
            <p className="mt-1 text-[10.5px] text-[#5F636E]">A type defines the customer form rendered on the product page. No new backend code is needed per product.</p>
            <div className="mt-3 space-y-2.5">
              <label className="block"><span className="field-label">Code *</span><input value={typeForm.code} onChange={(event) => setTypeForm({ ...typeForm, code: event.target.value })} className="field-input font-mono" placeholder="GAME_TOPUP" required /></label>
              <label className="block"><span className="field-label">Name *</span><input value={typeForm.nameEn} onChange={(event) => setTypeForm({ ...typeForm, nameEn: event.target.value })} className="field-input" required /></label>
              <label className="block"><span className="field-label">Description</span><input value={typeForm.description} onChange={(event) => setTypeForm({ ...typeForm, description: event.target.value })} className="field-input" /></label>
              <label className="block"><span className="field-label">Default delivery mode</span><select value={typeForm.defaultDeliveryMode} onChange={(event) => setTypeForm({ ...typeForm, defaultDeliveryMode: event.target.value })} className="field-input">{MODES.map((mode) => <option key={mode} value={mode}>{mode.replaceAll("_", " ")}</option>)}</select></label>
              <label className="block"><span className="field-label">Input schema (JSON)</span><textarea value={typeForm.schema} onChange={(event) => setTypeForm({ ...typeForm, schema: event.target.value })} className="field-input min-h-[130px] font-mono text-[11px]" /></label>
            </div>
            <button type="submit" disabled={busy} className="mt-3 h-9 w-full rounded-[4px] bg-[#282C3F] text-xs font-extrabold text-white disabled:opacity-60">Create type</button>
          </form>
        </div>
      )}

      {pricingFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" onClick={() => setPricingFor(null)}>
          <div className="max-h-[90vh] w-full max-w-[640px] overflow-y-auto rounded-[6px] bg-white p-5" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10.5px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">Plan & pricing</p>
                <h2 className="mt-1 text-lg font-extrabold text-[#282C3F]">{pricingFor.nameEn}</h2>
                <p className="mt-0.5 text-[11px] text-[#5F636E]">Cost is never shown to customers. Margin is calculated per plan.</p>
              </div>
              <button onClick={() => setPricingFor(null)} className="rounded-[3px] border border-[#D4D5D9] px-2 py-1 text-[11px] font-extrabold">Close</button>
            </div>
            <div className="mt-4 space-y-2">
              {planDrafts.map((plan, index) => (
                <div key={plan.id} className="rounded-[4px] border border-[#EAEAEC] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-[#282C3F]">{plan.name}</p>
                    <label className="flex items-center gap-1 text-[10.5px] font-bold text-[#535766]"><input type="checkbox" checked={plan.isActive} onChange={(event) => setPlanDrafts((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, isActive: event.target.checked } : row))} /> Active</label>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <label className="block"><span className="field-label">Selling (৳)</span><input value={plan.pricePaisa / 100} onChange={(event) => setPlanDrafts((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, pricePaisa: tk(event.target.value) } : row))} className="field-input" inputMode="decimal" /></label>
                    <label className="block"><span className="field-label">Cost (৳)</span><input value={plan.costPaisa / 100} onChange={(event) => setPlanDrafts((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, costPaisa: tk(event.target.value) } : row))} className="field-input" inputMode="decimal" /></label>
                    <label className="block"><span className="field-label">Term (days)</span><input value={plan.durationDays ?? ""} onChange={(event) => setPlanDrafts((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, durationDays: event.target.value ? Number(event.target.value) : null } : row))} className="field-input" inputMode="numeric" placeholder="One-time" /></label>
                  </div>
                  <p className="mt-1 text-[10.5px] font-bold text-[#03A685]">Margin {formatTaka(plan.pricePaisa - plan.costPaisa)}</p>
                </div>
              ))}
            </div>
            <button
              disabled={busy}
              onClick={() => void run(async () => {
                await api(`products/${pricingFor.id}`, { method: "PATCH", body: JSON.stringify({ plans: planDrafts.map((plan) => ({ id: plan.id, name: plan.name, pricePaisa: plan.pricePaisa, costPaisa: plan.costPaisa, durationDays: plan.durationDays ?? undefined, stockLabel: plan.stockLabel ?? undefined, isActive: plan.isActive })) }) });
                setPricingFor(null);
              }, "Plan pricing updated.")}
              className="mt-4 h-9 w-full rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] text-xs font-extrabold text-white disabled:opacity-60"
            >
              Save pricing
            </button>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" role="dialog" aria-modal="true" onClick={() => setDetail(null)}>
          <div className="h-full w-full max-w-[560px] overflow-y-auto bg-white p-5" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10.5px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">Digital order</p>
                <h2 className="mt-1 text-lg font-extrabold text-[#282C3F]">{detail.orderNumber}</h2>
                <p className="mt-0.5 text-[11px] text-[#5F636E]">{detail.customer.name ?? "Customer"} · {detail.customer.phone} · {formatDateTime(detail.createdAt)}</p>
              </div>
              <button onClick={() => setDetail(null)} className="rounded-[3px] border border-[#D4D5D9] px-2 py-1 text-[11px] font-extrabold">Close</button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 text-[10.5px] font-extrabold ${statusTone(detail.status)}`}>{detail.status.replaceAll("_", " ")}</span>
              <span className="text-xs font-bold text-[#282C3F]">{formatTaka(detail.totalPaisa)}</span>
              <span className="text-[11px] text-[#5F636E]">Ref: {detail.paymentReference ?? "none"}</span>
            </div>

            <div className="mt-4 space-y-2">
              {detail.items.map((item) => (
                <div key={item.id} className="rounded-[4px] border border-[#EAEAEC] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-[#282C3F]">{item.productName} · {item.planName} × {item.quantity}</p>
                      <p className="mt-0.5 text-[10.5px] text-[#5F636E]">{item.fulfillmentStatus} · {item.attempts} attempt(s) {item.providerRef ? `· ref ${item.providerRef}` : ""}</p>
                    </div>
                  </div>
                  {item.input && Object.keys(item.input).length > 0 && <p className="mt-1.5 text-[11px] text-[#535766]">{Object.entries(item.input).map(([key, value]) => `${key}: ${String(value)}`).join(" · ")}</p>}
                  {item.lastError && <p className="mt-1 text-[11px] text-[#a86a00]">{item.lastError}</p>}
                  {item.deliveries.map((delivery) => (
                    <p key={delivery.id} className="mt-1 break-words rounded bg-[#FCFBFE] px-2 py-1 text-[11px] text-[#535766]">{delivery.type}: {delivery.code ?? delivery.note ?? "—"}</p>
                  ))}
                  {item.fulfillmentStatus !== "SUCCEEDED" && (
                    <div className="mt-2 flex gap-1.5">
                      <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Supplier reference / delivery note" className="h-8 min-w-0 flex-1 rounded-[3px] border border-[#D4D5D9] px-2 text-[11px]" />
                      <button
                        disabled={busy}
                        onClick={() => void run(async () => {
                          if (note.trim().length < 3) throw new Error("Add a delivery note or supplier reference.");
                          await api(`orders/${detail.id}/items/${item.id}/deliver`, { method: "POST", body: JSON.stringify({ note: note.trim() }) });
                          await openOrder(detail.id);
                        }, "Manual delivery recorded.")}
                        className="h-8 rounded-[3px] bg-[#03A685] px-3 text-[11px] font-extrabold text-white disabled:opacity-60"
                      >
                        Record delivery
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-[4px] border border-[#EAEAEC] p-3">
              <p className="text-[10.5px] font-extrabold uppercase tracking-[.08em] text-[#5F636E]">Payment & actions</p>
              <div className="mt-2 flex gap-1.5">
                <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="bKash / bank reference" className="h-8 min-w-0 flex-1 rounded-[3px] border border-[#D4D5D9] px-2 text-[11px]" />
                <button
                  disabled={busy || detail.status !== "PENDING_PAYMENT"}
                  onClick={() => void run(async () => {
                    await api(`orders/${detail.id}/mark-paid`, { method: "POST", body: JSON.stringify({ reference: reference.trim() || undefined }) });
                    await openOrder(detail.id);
                  }, "Payment verified and fulfilment started.")}
                  className="h-8 rounded-[3px] bg-[#D61C4E] hover:bg-[#C21847] px-3 text-[11px] font-extrabold text-white disabled:opacity-50"
                >
                  Mark paid
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  disabled={busy || !["REQUIRES_REVIEW", "FAILED", "PAID", "PARTIALLY_DELIVERED"].includes(detail.status)}
                  onClick={() => void run(async () => {
                    // An item whose supplier call was cut off may already be
                    // delivered. Re-sending it without a check can deliver the
                    // same product twice, so the API refuses until the operator
                    // confirms they asked the supplier.
                    const unsafe = detail.items?.some((item) => String(item.lastError ?? "").startsWith("SUPPLIER_MAY_HAVE_DELIVERED:"));
                    if (unsafe && !(await confirmAction({ title: "Supplier may have delivered", message: "Did you check with the supplier that nothing was delivered?", confirmLabel: "Yes, checked — retry", danger: true }))) return;
                    await api(`orders/${detail.id}/retry`, { method: "POST", body: JSON.stringify({ confirmSupplierChecked: Boolean(unsafe) }) });
                    await openOrder(detail.id);
                  }, "Fulfilment retried.")}
                  className="h-8 rounded-[3px] border border-[#D4D5D9] px-3 text-[11px] font-extrabold disabled:opacity-50"
                >
                  Retry fulfilment
                </button>
                <button
                  disabled={busy || ["REFUNDED", "CANCELLED", "DELIVERED", "PENDING_PAYMENT"].includes(detail.status)}
                  onClick={() => void run(async () => {
                    await api(`orders/${detail.id}/refund`, { method: "POST", body: JSON.stringify({ note: note.trim() || "Refund approved by staff." }) });
                    await openOrder(detail.id);
                  }, "Refund recorded.")}
                  className="h-8 rounded-[3px] border border-[#d92c52] px-3 text-[11px] font-extrabold text-[#d92c52] disabled:opacity-50"
                >
                  Refund
                </button>
              </div>
              <p className="mt-2 text-[10.5px] leading-5 text-[#5F636E]">Marking paid is the only way fulfilment starts. Browser success never triggers delivery. Reserved codes are released automatically on refund.</p>
            </div>

            <div className="mt-4">
              <p className="text-[10.5px] font-extrabold uppercase tracking-[.08em] text-[#5F636E]">Audit trail</p>
              <div className="mt-2 space-y-1.5">
                {detail.events.map((event) => (
                  <div key={event.id} className="flex items-start gap-2 text-[11px]">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D61C4E] hover:bg-[#C21847]" />
                    <p className="text-[#535766]"><b className="text-[#282C3F]">{event.eventType.replaceAll("_", " ")}</b> · {event.actorRole.toLowerCase()} · {formatDateTime(event.createdAt)}{event.note ? ` — ${event.note}` : ""}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
