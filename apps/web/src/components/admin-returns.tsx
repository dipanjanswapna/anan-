"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/toast";
import Link from "next/link";
import { RefreshCw, ShieldAlert, Wallet } from "lucide-react";

type ReturnItem = { id: string; productNameEn: string; productNameBn: string | null; quantity: number; lineTotalPaisa: string; variantColorName?: string | null; variantSize?: string | null };
type ReturnRequest = {
  id: string; reason: string; details: string | null; status: string; sellerNotes: string | null; adminNotes: string | null;
  refundReference: string | null; refundMethod: string | null; refundAmountPaisa: string | null; createdAt: string;
  subsidyReversalPaisa?: string | null; subsidySellerSharePaisa?: string | null; subsidyPlatformSharePaisa?: string | null;
  customer: { name: string | null; phone: string | null; email: string | null };
  sellerOrder: { id: string; status: string; subtotalPaisa: string; deliverySubsidyPaisa?: string | null; deliveryAssignments?: Array<{ id: string; status: string; riderName: string | null }>; seller: { storeName: string; storeSlug: string }; items: ReturnItem[]; order: { id: string; paymentMethod: string; paymentStatus: string; createdAt: string } };
};
const filters = ["ALL", "REQUESTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "PICKUP_SCHEDULED", "PICKED_UP", "RETURNED", "ITEM_RECEIVED", "INSPECTED", "REFUND_PROCESSING", "REFUNDED", "DISPUTED"];
const label = (v: string) => v.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const money = (paisa: string) => `৳${(Number(paisa) / 100).toLocaleString("en-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function AdminReturns() {
  const [items, setItems] = useState<ReturnRequest[]>([]);
  const [filter, setFilter] = useState("ALL");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [refund, setRefund] = useState<Record<string, { reference: string; method: string; amount: string; confirmed: boolean }>>({});
  const [gatewayEligibility, setGatewayEligibility] = useState<Record<string, { eligible: boolean; reason?: string; provider?: string | null }>>({});
  const [gatewayBusy, setGatewayBusy] = useState("");
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
    async function load(next = filter) {
    const query = next === "ALL" ? "" : `?status=${next}`;
    const response = await fetch(`/api/admin/returns${query}`, { cache: "no-store" });
    if (response.status === 401) { window.location.assign("/login?next=/admin/returns"); return; }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "Unable to load return requests.");
    setItems(payload.requests || []);
  }
  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load returns.")).finally(() => setLoading(false)); }, []);
  async function getStepUpToken(): Promise<string | null> {
    const secret = window.prompt("Re-enter your admin password, or a current two-factor / recovery code if you sign in with Google:");
    if (!secret) return null;
    try {
      const response = await fetch("/api/auth/admin/step-up", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: secret, code: secret }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || typeof payload.stepUpToken !== "string") { setError(payload.message || "Step-up authentication failed."); return null; }
      return payload.stepUpToken;
    } catch { setError("Step-up authentication service unavailable."); return null; }
  }
  async function act(item: ReturnRequest, action: string) {
    const payment = refund[item.id] || { reference: "", method: "BKASH", amount: "", confirmed: false };
    if (action === "REFUNDED" && !payment.confirmed) { setError("Confirm the external refund was completed before recording it."); return; }
    const stepUpToken = await getStepUpToken();
    if (!stepUpToken) return;
    setBusy(item.id); setError(""); try {
      const body = action === "REFUNDED"
        ? { action, notes: notes[item.id] || "", refundReference: payment.reference, refundMethod: payment.method, refundAmountPaisa: payment.amount, confirmManualRefund: payment.confirmed }
        : { action, notes: notes[item.id] || "" };
      const response = await fetch(`/api/admin/returns/${encodeURIComponent(item.id)}`, { method: "PATCH", headers: { "content-type": "application/json", "x-admin-step-up": stepUpToken }, body: JSON.stringify(body) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to update return request.");
      toast(payload.message || "Return request updated.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to update return request."); }
    finally { setBusy(""); }
  }
  async function loadEligibility(item: ReturnRequest) {
    setGatewayBusy(item.id); setError(""); try {
      const response = await fetch(`/api/admin/returns/${encodeURIComponent(item.id)}/gateway-refund`, { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Could not check the refund path.");
      setGatewayEligibility((old) => ({ ...old, [item.id]: payload }));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not check the refund path."); }
    finally { setGatewayBusy(""); }
  }
  async function actGateway(item: ReturnRequest) {
    const pay = refund[item.id] || { reference: "", method: "BKASH", amount: "", confirmed: false };
    const provider = gatewayEligibility[item.id]?.provider;
    if (!pay.amount) { setError("Enter the refund amount in paisa first."); return; }
    const stepUpToken = await getStepUpToken();
    if (!stepUpToken) { setGatewayBusy(""); return; }
    setGatewayBusy(item.id); setError(""); try {
      const response = await fetch(`/api/admin/returns/${encodeURIComponent(item.id)}`, {
        method: "PATCH", headers: { "content-type": "application/json", "x-admin-step-up": stepUpToken },
        body: JSON.stringify({ action: "GATEWAY_REFUND", notes: notes[item.id] || "", refundAmountPaisa: pay.amount, refundProvider: provider ?? undefined }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Gateway refund failed.");
      toast(payload.message || "Gateway refund sent.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Gateway refund failed."); }
    finally { setGatewayBusy(""); }
  }
  function setRefundField(id: string, key: "reference" | "method" | "amount" | "confirmed", value: string | boolean) {
    setRefund((old) => ({ ...old, [id]: { ...{ reference: "", method: "BKASH", amount: "", confirmed: false }, ...old[id], [key]: value } }));
  }
  return <div><div className="min-w-0">
    <header className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">ANAN Admin Console</p><h1 className="mt-1.5 flex items-center gap-2 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] text-[#282C3F]"><ShieldAlert size={22}/> Return & dispute review</h1><p className="mt-1 text-sm text-[#535766]">Review seller decisions, confirm returned items and record manually completed refunds.</p></div><div className="flex gap-3"><button onClick={() => { setLoading(true); void load().catch((e) => setError(e instanceof Error ? e.message : "Refresh failed.")).finally(() => setLoading(false)); }} className="inline-flex items-center gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#535766]"><RefreshCw size={14}/> Refresh</button></div></header>
    <div className="mt-6 flex flex-wrap gap-2">{filters.map((f) => <button key={f} onClick={() => { setFilter(f); setLoading(true); void load(f).catch((e) => setError(e instanceof Error ? e.message : "Filter failed.")).finally(() => setLoading(false)); }} className={`rounded-full px-3 py-2 text-xs font-bold ${filter === f ? "bg-brand-600 text-white" : "border border-[#EAEAEC] bg-white text-[#535766]"}`}>{label(f)}</button>)}</div>
    {error && <p role="alert" className="mt-4 rounded-[4px] bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {loading ? <p className="py-20 text-center text-sm text-[#535766]">Loading return requests…</p> : !items.length ? <div className="mt-7 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center text-sm text-[#535766]">No return requests in this view.</div> :
      <div className="mt-6 grid gap-4 lg:grid-cols-2">{items.map((item) => {
        const pay = refund[item.id] || { reference: "", method: "BKASH", amount: "", confirmed: false };
        return <article key={item.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-[11px] text-[#5F636E]">Return · {item.id}</p><h2 className="mt-1 font-extrabold text-[#282C3F]">Order {item.sellerOrder.order.id}</h2></div><span className="rounded-full bg-[#F5F5F6] px-3 py-1 text-xs font-bold text-brand-700">{label(item.status)}</span></div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#535766]"><p>Seller: <b>{item.sellerOrder.seller.storeName}</b></p><p>Customer: <b>{item.customer.name || "Customer"}</b></p><p>Phone: {item.customer.phone || "—"}</p><p>Payment: {label(item.sellerOrder.order.paymentMethod)} / {label(item.sellerOrder.order.paymentStatus)}</p><p>Item subtotal: <b>{money(item.sellerOrder.subtotalPaisa)}</b></p><p>Reason: <b>{label(item.reason)}</b></p></div>
          {item.details && <p className="mt-3 rounded-lg bg-[#F5F5F6] p-3 text-xs text-[#535766]">{item.details}</p>}
          {Array.isArray((item as { evidenceUrls?: string[] }).evidenceUrls) && (item as { evidenceUrls?: string[] }).evidenceUrls!.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{(item as { evidenceUrls?: string[] }).evidenceUrls!.map((url) => <a key={url} href={url} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-brand-700 underline">Evidence</a>)}</div>}
          <div className="mt-3 space-y-1 border-t border-[#EAEAEC] pt-3">{item.sellerOrder.items.map((line) => <p key={line.id} className="text-xs text-[#535766]">{line.productNameEn}{line.variantColorName || line.variantSize ? <span className="text-[#5F636E]"> · {[line.variantColorName, line.variantSize ? `Size ${line.variantSize}` : null].filter(Boolean).join(" / ")}</span> : null} × {line.quantity} · {money(line.lineTotalPaisa)}</p>)}</div>
          {item.sellerNotes && <p className="mt-3 text-xs text-[#535766]">Seller decision: {item.sellerNotes}</p>}
          {item.sellerOrder.deliverySubsidyPaisa && BigInt(item.sellerOrder.deliverySubsidyPaisa) > 0n && <p className="mt-2 text-[11px] font-bold text-brand-700">Free-delivery subsidy on this order: {money(item.sellerOrder.deliverySubsidyPaisa)}{item.sellerOrder.deliveryAssignments?.[0]?.riderName ? ` · Rider ${item.sellerOrder.deliveryAssignments[0].riderName}` : ""}</p>}
          {item.refundReference && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">Refund recorded: {money(item.refundAmountPaisa || "0")} via {label(item.refundMethod || "")} · Ref {item.refundReference}</p>}
          {item.subsidyReversalPaisa && BigInt(item.subsidyReversalPaisa) > 0n && <p className="mt-2 rounded-lg bg-rose-50 p-3 text-xs font-semibold text-rose-700">Free-delivery subsidy reversed on refund: {money(item.subsidyReversalPaisa)}{item.subsidySellerSharePaisa && item.subsidyPlatformSharePaisa ? ` — seller share ${money(item.subsidySellerSharePaisa)}, platform share ${money(item.subsidyPlatformSharePaisa)}` : ""}. This reduces the net subsidy in the delivery finance report.</p>}
          <label className="mt-4 block text-xs font-semibold text-[#535766]">Admin decision / dispute notes<textarea rows={2} maxLength={1500} value={notes[item.id] ?? item.adminNotes ?? ""} onChange={(e) => setNotes((old) => ({ ...old, [item.id]: e.target.value }))} className="mt-1 w-full rounded-lg border border-[#EAEAEC] p-2 text-sm" placeholder="Record findings and decision rationale"/></label>
          <div className="mt-3 flex flex-wrap gap-2">
            {(item.status === "REQUESTED" || item.status === "REJECTED" || item.status === "UNDER_REVIEW") && <><button disabled={busy === item.id} onClick={() => void act(item, "APPROVE")} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Approve</button><button disabled={busy === item.id} onClick={() => void act(item, "REJECT")} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50">Reject</button><button disabled={busy === item.id} onClick={() => void act(item, "UNDER_REVIEW")} className="rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] disabled:opacity-50">Mark under review</button></>}
            {item.status === "APPROVED" && <><button disabled={busy === item.id} onClick={() => void act(item, "SCHEDULE_PICKUP")} className="rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] disabled:opacity-50">Schedule pickup</button><button disabled={busy === item.id} onClick={() => void act(item, "ITEM_RECEIVED")} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Confirm item received</button></>}
            {item.status === "PICKUP_SCHEDULED" && <button disabled={busy === item.id} onClick={() => void act(item, "MARK_PICKED_UP")} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Mark picked up</button>}
            {(item.status === "PICKED_UP" || item.status === "RETURNED") && <button disabled={busy === item.id} onClick={() => void act(item, "ITEM_RECEIVED")} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Confirm item received</button>}
            {(item.status === "ITEM_RECEIVED" || item.status === "INSPECTED") && <button disabled={busy === item.id} onClick={() => void act(item, "INSPECT")} className="rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] disabled:opacity-50">Mark inspected</button>}
            {(item.status === "INSPECTED" || item.status === "ITEM_RECEIVED") && <button disabled={busy === item.id} onClick={() => void act(item, "START_REFUND_PROCESSING")} className="rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] disabled:opacity-50">Start refund processing</button>}
            {item.status === "DISPUTED" && <button disabled={busy === item.id} onClick={() => void act(item, "RESOLVE_DISPUTE")} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Resolve dispute</button>}
            {!item.status.includes("REFUNDED") && !item.status.includes("REJECTED") && !item.status.includes("CANCELLED") && <button disabled={busy === item.id} onClick={() => void act(item, "OPEN_DISPUTE")} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50">Open dispute</button>}
          </div>
          {item.status === "ITEM_RECEIVED" && <div className="mt-4 rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] p-3"><p className="flex items-center gap-2 text-xs font-bold text-[#282C3F]"><Wallet size={15}/> Record manual refund (paisa)</p><div className="mt-3 grid gap-2 sm:grid-cols-2"><input value={pay.amount} onChange={(e) => setRefundField(item.id, "amount", e.target.value)} placeholder="Refund amount in paisa" inputMode="numeric" className="rounded-lg border border-[#EAEAEC] bg-white p-2 text-xs"/><input value={pay.reference} onChange={(e) => setRefundField(item.id, "reference", e.target.value)} placeholder="External transaction reference" className="rounded-lg border border-[#EAEAEC] bg-white p-2 text-xs"/><select value={pay.method} onChange={(e) => setRefundField(item.id, "method", e.target.value)} className="rounded-lg border border-[#EAEAEC] bg-white p-2 text-xs"><option value="BKASH">bKash</option><option value="NAGAD">Nagad</option><option value="ROCKET">Rocket</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CASH">Cash</option><option value="WALLET">Wallet credit (ANAN wallet)</option></select></div><label className="mt-3 flex items-start gap-2 text-xs text-[#535766]"><input type="checkbox" checked={pay.confirmed} onChange={(e) => setRefundField(item.id, "confirmed", e.target.checked)} className="mt-0.5"/> For external methods: I confirm the money was already refunded outside ANAN. For Wallet credit: credit the buyer's ANAN wallet instead of paying outside.</label><button disabled={busy === item.id || !pay.confirmed} onClick={() => void act(item, "REFUNDED")} className="mt-3 rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Record completed refund</button><div className="mt-4 border-t border-[#EAEAEC] pt-3"><p className="text-xs font-bold text-[#282C3F]">Or refund through the payment provider</p><p className="mt-1 text-[11px] text-[#5F636E]">For orders paid by SSLCommerz or bKash merchant, ANAN can send the refund itself. Cash on delivery, personal bKash/Nagad/Rocket and wallet orders stay manual above.</p>{gatewayEligibility[item.id]?.eligible ? <p className="mt-2 rounded-lg bg-emerald-50 p-2 text-[11px] font-semibold text-emerald-800">This order was paid with {label(gatewayEligibility[item.id]?.provider || "")}. The refund goes back through that same provider — same amount field as above.</p> : gatewayEligibility[item.id] ? <p className="mt-2 rounded-lg bg-[#F5F5F6] p-2 text-[11px] text-[#535766]">{gatewayEligibility[item.id]?.reason === "NOT_PAID_ONLINE" ? "This order was not paid through a gateway, so the manual path above is the right one." : gatewayEligibility[item.id]?.reason === "ALREADY_REFUNDED" ? "This payment is already refunded in full." : "Gateway refund needs review for this payment. Use the manual path only after checking the evidence."}</p> : null}<div className="mt-2 flex flex-wrap gap-2"><button disabled={gatewayBusy === item.id} onClick={() => void loadEligibility(item)} className="rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#282C3F] disabled:opacity-50">{gatewayBusy === item.id ? "Checking…" : "Check refund path"}</button>{gatewayEligibility[item.id]?.eligible ? <button disabled={gatewayBusy === item.id || !pay.amount} onClick={() => void actGateway(item)} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Refund via {label(gatewayEligibility[item.id]?.provider || "gateway")}</button> : null}</div></div></div>}
        </article>;
      })}</div>}
    <p className="mt-7 text-xs leading-5 text-[#5F636E]">Two refund paths, never mixed: orders paid by SSLCommerz or bKash merchant can be refunded through that same provider (button above, with a server-side check). Cash on delivery, personal bKash/Nagad/Rocket and wallet orders use the manual record only — validate the external evidence and amount before recording it. Courier reverse pickup is still handled outside this screen.</p>
  </div></div>;
}
