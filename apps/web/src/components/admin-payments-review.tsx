"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { CheckCircle2, Clock3, RefreshCw, ShieldAlert } from "lucide-react";

type Attempt = {
  id: string;
  orderId: string;
  tranId: string;
  amountPaisa: string;
  currency: string;
  provider: string;
  riskLevel: number | null;
  failureReason: string | null;
  cardBrand: string | null;
  preOrderAdvance: boolean;
  createdAt: string;
  order: { id: string; status: string; paymentStatus: string; paymentMethod: string; totalPaisa: string; loyaltyPointsSpent?: number };
  customer: { id: string; name: string | null; phone: string | null; email: string | null };
};

type GatewayRefund = {
  id: string;
  orderId: string;
  provider: string;
  status: string;
  amountPaisa: string;
  clientReference: string;
  providerRefundId: string | null;
  failureReason: string | null;
  createdAt: string;
};

const label = (v: string) => v.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const money = (paisa: string) => `৳${(Number(paisa) / 100).toLocaleString("en-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function AdminPaymentsReview() {
  const [items, setItems] = useState<Attempt[]>([]);
  const [refunds, setRefunds] = useState<GatewayRefund[]>([]);
  const [refundNotes, setRefundNotes] = useState<Record<string, string>>({});
  const [busyRefund, setBusyRefund] = useState("");
  const [refundNotice, setRefundNotice] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    const response = await fetch(`/api/admin/payments-review`, { cache: "no-store" });
    if (response.status === 401) { window.location.assign("/login?next=/admin/payments-review"); return; }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load the payment review queue.");
    setItems(payload.attempts || []);
    try {
      const refundResponse = await fetch(`/api/admin/payments/gateway-refunds/review`, { cache: "no-store" });
      const refundPayload = await refundResponse.json().catch(() => ({}));
      if (refundResponse.ok) setRefunds(refundPayload.refunds || []);
    } catch { /* gateway list is best effort here */ }
  }

  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load the review queue.")).finally(() => setLoading(false)); }, []);

  async function actRefund(item: GatewayRefund, action: "verify" | "complete") {
    if (action === "complete" && (refundNotes[item.id] || "").trim().length < 10) { setError("Write where you checked the provider proof (at least 10 characters). "); return; }
    setBusyRefund(item.id); setError(""); setRefundNotice((old) => ({ ...old, [item.id]: "" }));
    try {
      const response = await fetch(`/api/admin/payments/gateway-refunds/review/${encodeURIComponent(item.id)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(action === "complete" ? { action: "complete", note: refundNotes[item.id] || "" } : { action: "verify" }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Gateway refund check failed.");
      setRefundNotice((old) => ({ ...old, [item.id]: payload.message || "Checked." }));
      toast(payload.message || "Gateway refund checked.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Gateway refund check failed."); }
    finally { setBusyRefund(""); }
  }

  async function act(item: Attempt, action: "APPROVE_PAID" | "REJECT_RELEASE") {
    setBusy(item.id); setError("");
    try {
      const response = await fetch(`/api/admin/payments-review/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, note: notes[item.id] || "" }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to resolve this payment.");
      toast(payload.message || "Payment review updated.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to resolve this payment."); }
    finally { setBusy(""); }
  }

  return <div><div className="min-w-0">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">ANAN Admin Console</p>
        <h1 className="mt-1.5 flex items-center gap-2 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] text-[#282C3F]"><ShieldAlert size={22} /> Payment review</h1>
        <p className="mt-1 text-sm text-[#535766]">Payments the provider flagged as <b>review required</b>. Verify the money arrived (provider dashboard / bank tran id) before approving. Rejecting releases the unpaid order, its stock, coupon and loyalty points.</p>
      </div>
      <button onClick={() => { setLoading(true); void load().catch((e) => setError(e instanceof Error ? e.message : "Refresh failed.")).finally(() => setLoading(false)); }} className="inline-flex items-center gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#535766]"><RefreshCw size={14} /> Refresh</button>
    </header>

    {error && <p role="alert" className="mt-4 rounded-[4px] bg-red-50 p-3 text-sm text-red-700">{error}</p>}

    {loading ? <p className="py-20 text-center text-sm text-[#535766]">Loading review queue…</p>
      : !items.length ? <div className="mt-7 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center text-sm text-[#535766]">No payments are waiting for review.</div>
      : <div className="mt-6 grid gap-4 lg:grid-cols-2">{items.map((item) => (
        <article key={item.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[11px] text-[#94969F]">Tran {item.tranId}</p>
              <h2 className="mt-1 font-extrabold text-[#282C3F]">Order {item.orderId}</h2>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700"><Clock3 size={12} /> {money(item.amountPaisa)} {item.currency}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#535766]">
            <p>Customer: <b>{item.customer.name || "Customer"}</b></p>
            <p>Phone: {item.customer.phone || "—"}</p>
            <p>Email: {item.customer.email || "—"}</p>
            <p>Order: {label(item.order.status)} / {label(item.order.paymentStatus)}</p>
            <p>Method: {label(item.order.paymentMethod)}</p>
            <p>Order total: <b>{money(item.order.totalPaisa)}</b></p>
            <p>Provider: {label(item.provider)}{item.cardBrand ? ` · ${item.cardBrand}` : ""}</p>
            <p>Risk level: {item.riskLevel ?? "—"}{item.preOrderAdvance ? " · pre-order advance" : ""}</p>
            {item.order.loyaltyPointsSpent ? <p>Loyalty spent: <b>{item.order.loyaltyPointsSpent} pts</b></p> : null}
          </div>
          {item.failureReason && <p className="mt-3 rounded-lg bg-[#F5F5F6] p-3 text-xs text-[#535766]">Provider note: {item.failureReason}</p>}
          <label className="mt-4 block text-xs font-semibold text-[#535766]">Review note<textarea rows={2} maxLength={500} value={notes[item.id] ?? ""} onChange={(e) => setNotes((old) => ({ ...old, [item.id]: e.target.value }))} className="mt-1 w-full rounded-lg border border-[#EAEAEC] p-2 text-sm" placeholder="Evidence checked (bank tran id / dashboard reference)" /></label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button disabled={busy === item.id} onClick={() => void act(item, "APPROVE_PAID")} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Approve as paid</button>
            <button disabled={busy === item.id} onClick={() => void act(item, "REJECT_RELEASE")} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50">Reject &amp; release order</button>
          </div>
        </article>
      ))}</div>}
    <p className="mt-7 text-xs leading-5 text-[#94969F]">Approving marks the attempt and order PAID in one audited transaction and confirms any reserved coupon. Rejecting cancels the unpaid order and returns its stock, coupon and spent loyalty points exactly once. A payment that is no longer in review cannot be decided twice.</p>

    <section className="mt-10 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">Gateway refunds</p>
          <h2 className="mt-1.5 flex items-center gap-2 text-[20px] font-extrabold text-[#282C3F]"><ShieldAlert size={18} /> Refund review queue</h2>
          <p className="mt-1 max-w-2xl text-sm text-[#535766]">Refunds that timed out or could not be verified. “Verify with provider” only asks the provider. It never sends money again. “Mark completed” works only after the provider confirms completion.</p>
        </div>
        <button onClick={() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Refresh failed.")); }} className="inline-flex items-center gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#535766]"><RefreshCw size={14} /> Refresh refunds</button>
      </div>
      {!refunds.length ? <p className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-[#FAFAFB] p-8 text-center text-sm text-[#535766]">No gateway refunds are waiting for review.</p> : (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">{refunds.map((item) => (
          <article key={item.id} className="rounded-[4px] border border-[#EAEAEC] bg-[#FAFAFB] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><p className="text-[11px] text-[#94969F]">Refund {item.id}</p><h3 className="mt-1 font-extrabold text-[#282C3F]">Order {item.orderId}</h3></div>
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700">{label(item.status)}</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#535766]">
              <p>Provider: <b>{label(item.provider)}</b></p>
              <p>Amount: <b>{money(item.amountPaisa)}</b></p>
              <p>Our reference: <span className="font-mono">{item.clientReference}</span></p>
              <p>Provider refund: <span className="font-mono">{item.providerRefundId || "—"}</span></p>
              <p>Created: {new Date(item.createdAt).toLocaleString("en-BD")}</p>
            </div>
            {item.failureReason && <p className="mt-3 rounded-lg bg-white p-3 text-xs text-[#535766]">Reason: {item.failureReason}</p>}
            <label className="mt-3 block text-xs font-semibold text-[#535766]">Proof note (for mark completed)<textarea rows={2} maxLength={500} value={refundNotes[item.id] ?? ""} onChange={(e) => setRefundNotes((old) => ({ ...old, [item.id]: e.target.value }))} className="mt-1 w-full rounded-lg border border-[#EAEAEC] bg-white p-2 text-sm" placeholder="Where you checked provider proof" /></label>
            {refundNotice[item.id] && <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-emerald-50 p-3 text-xs font-semibold text-emerald-700"><CheckCircle2 size={14} className="mt-0.5 shrink-0" />{refundNotice[item.id]}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={busyRefund === item.id} onClick={() => void actRefund(item, "verify")} className="rounded-lg border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#282C3F] disabled:opacity-50">Verify with provider</button>
              <button disabled={busyRefund === item.id} onClick={() => void actRefund(item, "complete")} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Mark completed after proof</button>
            </div>
          </article>
        ))}</div>
      )}
      <p className="mt-4 text-xs leading-5 text-[#94969F]">A failed or stuck refund is never sent again from this screen. For a failed refund, ask the admin on the Returns screen to use the right path again with the same stable reference after the provider answer is clear.</p>
    </section>
  </div></div>;
}
