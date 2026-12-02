"use client";

import { useEffect, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";

type ReturnItem = { id: string; productNameEn: string; productNameBn: string | null; quantity: number; variantColorName?: string | null; variantSize?: string | null };
type ReturnRequest = {
  id: string; reason: string; details: string | null; status: string; sellerNotes: string | null;
  createdAt: string; customer: { name: string | null; phone: string | null };
  sellerOrder: { id: string; status: string; orderId: string; items: ReturnItem[]; order: { createdAt: string } };
};
const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export function SellerReturns() {
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const load = async () => {
    const response = await fetch("/api/seller/returns", { cache: "no-store" });
    if (response.status === 401) { window.location.assign("/seller/login"); return; }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "Unable to load return requests.");
    setRequests(payload.requests);
  };
  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load returns.")); }, []);
  async function review(id: string, decision: "APPROVED" | "REJECTED") {
    setBusy(id); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/seller/returns/${encodeURIComponent(id)}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, notes: notes[id] || "" }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to review this request.");
      setMessage(payload.message || "Return request updated.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to review this request."); }
    finally { setBusy(""); }
  }
  return <div className="space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-[#EAEAEC] pb-4">
      <div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">After-sales</p><h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">Return requests</h1><p className="mt-1 text-[12.5px] text-[#535766]">Approve or decline customer returns for your store. Approval records your decision only.</p></div>
      <button onClick={() => void load().catch((e) => setError(e instanceof Error ? e.message : "Refresh failed."))} className="inline-flex items-center gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#535766]"><RefreshCw size={14}/> Refresh</button>
    </header>
    {error && <p role="alert" className="mt-4 rounded-[4px] bg-red-50 p-3 text-xs text-red-700">{error}</p>}
    {message && <p role="status" className="mt-4 rounded-[4px] bg-[#F5F5F6] p-3 text-xs text-[#282C3F]">{message}</p>}
    {!requests.length ? <div className="mt-5 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-8 text-center text-sm text-[#535766]">No return requests yet.</div> :
      <div className="mt-5 grid gap-4 lg:grid-cols-2">{requests.map((item) => <article key={item.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-[11px] text-[#94969F]">Return · {item.id}</p><p className="mt-1 text-sm font-bold text-[#282C3F]">Order {item.sellerOrder.orderId}</p></div><span className="rounded-full bg-[#F5F5F6] px-3 py-1 text-xs font-bold text-brand-700">{label(item.status)}</span></div>
        <p className="mt-3 text-xs text-[#535766]">Customer: {item.customer.name || "Customer"} · {item.customer.phone || "No phone"}</p>
        <p className="mt-2 text-xs font-semibold text-[#535766]">Reason: {label(item.reason)}</p>
        {item.details && <p className="mt-2 rounded-lg bg-[#F5F5F6] p-3 text-xs text-[#535766]">{item.details}</p>}
        <div className="mt-3 space-y-1">{item.sellerOrder.items.map((line) => <p key={line.id} className="text-xs text-[#535766]">{line.productNameEn}{line.productNameBn ? ` · ${line.productNameBn}` : ""}{line.variantColorName || line.variantSize ? <span className="text-[#94969F]"> · {[line.variantColorName, line.variantSize ? `Size ${line.variantSize}` : null].filter(Boolean).join(" / ")}</span> : null} × {line.quantity}</p>)}</div>
        {item.sellerNotes && <p className="mt-3 text-xs text-[#535766]">Seller note: {item.sellerNotes}</p>}
        {item.status === "REQUESTED" ? <div className="mt-4 border-t border-[#EAEAEC] pt-4">
          <label className="block text-xs font-semibold text-[#535766]">Decision note (optional)<textarea value={notes[item.id] || ""} onChange={(e) => setNotes((old) => ({ ...old, [item.id]: e.target.value }))} maxLength={1000} rows={2} className="mt-1 w-full rounded-lg border border-[#EAEAEC] p-2 text-sm" placeholder="Explain your decision to the customer"/></label>
          <div className="mt-3 flex flex-wrap gap-2"><button disabled={busy === item.id} onClick={() => void review(item.id, "REJECTED")} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50"><X size={14}/> Reject</button><button disabled={busy === item.id} onClick={() => void review(item.id, "APPROVED")} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Check size={14}/> Approve return</button></div>
          <p className="mt-2 text-[11px] text-[#94969F]">Approval records the seller decision only; it does not arrange pickup, issue a refund, or change payment status.</p>
        </div> : null}
      </article>)}</div>}
  </div>;
}
