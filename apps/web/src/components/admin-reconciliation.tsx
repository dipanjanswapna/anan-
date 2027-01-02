"use client";
import { useCallback, useEffect, useState } from "react";
type Mismatch = { code: string; orderId: string | null; expectedPaisa: string; actualPaisa: string; reasonEn: string; reasonBn: string };
const taka = (p: string) => `৳${(Number(BigInt(p || "0")) / 100).toLocaleString("en-BD", { minimumFractionDigits: 2 })}`;
export function AdminReconciliation() {
  const [rows, setRows] = useState<Mismatch[]>([]);
  const [meta, setMeta] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ sellerId: "", sellerOrderId: "", amountPaisa: "", reason: "", confirm: "" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState("");
  const load = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin/settlements/reconciliation", { cache: "no-store" });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Reconciliation could not load.");
      setRows(payload.mismatches ?? []);
      setMeta(`Checked ${payload.scanned ?? 0} recent orders at ${payload.checkedAt ?? ""}. Daily job also runs automatically and alerts Admin.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Reconciliation could not load."); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function submitAdjustment() {
    const errs: Record<string, string> = {};
    if (!form.sellerId.trim()) errs.sellerId = "Seller ID লিখুন।";
    if (!/^-?\d+$/.test(form.amountPaisa.trim()) || form.amountPaisa.trim() === "0") errs.amountPaisa = "শূন্য নয় এমন পয়সার অঙ্ক লিখুন (ঋণাত্মক = সেলারের থেকে কাটবে)।";
    if (!form.reason.trim()) errs.reason = "কারণ লিখুন — audit-এ থাকবে।";
    if (form.confirm !== "ADJUST") errs.confirm = "নিশ্চিত করতে ADJUST লিখুন।";
    setFieldErrors(errs);
    if (Object.keys(errs).length) { document.getElementById(`adj-${Object.keys(errs)[0]}`)?.focus(); return; }
    setBusy(true); setDone("");
    try {
      const res = await fetch("/api/admin/settlements/adjustment", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, sellerOrderId: form.sellerOrderId || undefined }) });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const fe: Record<string, string> = {};
        for (const f of payload.fieldErrors ?? []) fe[f.field] = f.messageBn || f.messageEn;
        setFieldErrors(fe);
        throw new Error(payload.message || "Adjustment was not posted.");
      }
      setDone(`Adjustment posted (${payload.reference}). Balance ${taka(payload.balancePaisa)}${payload.debtFlagged ? ` · carry-forward debt ${taka(payload.carryForwardDebtPaisa)}` : ""}. History was not edited.`);
      setForm({ sellerId: "", sellerOrderId: "", amountPaisa: "", reason: "", confirm: "" });
    } catch (e) { setError(e instanceof Error ? e.message : "Adjustment was not posted."); }
    finally { setBusy(false); }
  }
  const field = (bad?: string) => `h-10 w-full rounded-lg border bg-white px-3 text-sm outline-none ${bad ? "border-red-500 ring-2 ring-red-100" : "border-[#E4E4E9]"}`;
  const err = (k: string) => fieldErrors[k] ? <span className="mt-1 block text-[11px] font-semibold text-red-600">{fieldErrors[k]}</span> : null;
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#EAEAEC] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="text-base font-extrabold text-[#282C3F]">Money reconciliation · টাকার হিসাব মেলানো</h2>
          <p className="text-xs text-[#535766]">Orders vs payments vs courier COD vs ledger. Admin takes commission only; corrections are reversal/adjustment entries — history is never edited.</p></div>
          <button type="button" disabled={busy} onClick={() => void load()} className="h-9 rounded-lg bg-brand-600 px-4 text-xs font-bold text-white disabled:opacity-50">{busy ? "Checking…" : "Re-reconcile / আবার মেলান"}</button>
        </div>
        {meta ? <p className="mt-2 text-[11px] text-[#94969F]">{meta}</p> : null}
        {error ? <p className="mt-2 text-xs font-semibold text-red-600">{error}</p> : null}
        {rows.length === 0 && !busy ? <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">✓ কোনো অমিল পাওয়া যায়নি — no mismatches in the scanned orders.</p> : null}
        <div className="mt-3 space-y-2">
          {rows.map((r, i) => (
            <article key={i} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs">
              <p className="font-extrabold text-amber-900">{r.code} · {r.orderId ?? ""}</p>
              <p className="text-amber-800">Expected {taka(r.expectedPaisa)} · Actual {taka(r.actualPaisa)}</p>
              <p className="text-amber-800">{r.reasonBn}</p><p className="text-amber-700">{r.reasonEn}</p>
            </article>
          ))}
        </div>
      </div>
      <div className="rounded-xl border border-[#EAEAEC] bg-white p-4">
        <h3 className="text-sm font-extrabold text-[#282C3F]">Correction tool · সংশোধন (reversal / adjustment)</h3>
        <p className="text-xs text-[#535766]">Overcharge → refund the customer. Undercharge → seller adjustment. Duplicate payment → refund the duplicate. Never edit history.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-[#535766]">Seller ID<input id="adj-sellerId" value={form.sellerId} onChange={(e) => setForm({ ...form, sellerId: e.target.value })} className={field(fieldErrors.sellerId)} />{err("sellerId")}</label>
          <label className="text-xs font-bold text-[#535766]">Seller order ID (optional)<input id="adj-sellerOrderId" value={form.sellerOrderId} onChange={(e) => setForm({ ...form, sellerOrderId: e.target.value })} className={field()} /></label>
          <label className="text-xs font-bold text-[#535766]">Amount (paisa, negative debits seller)<input id="adj-amountPaisa" value={form.amountPaisa} onChange={(e) => setForm({ ...form, amountPaisa: e.target.value })} inputMode="numeric" className={field(fieldErrors.amountPaisa)} />{err("amountPaisa")}</label>
          <label className="text-xs font-bold text-[#535766]">Type ADJUST to confirm<input id="adj-confirm" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} className={field(fieldErrors.confirm)} />{err("confirm")}</label>
          <label className="text-xs font-bold text-[#535766] sm:col-span-2">Reason / কারণ<input id="adj-reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={field(fieldErrors.reason)} />{err("reason")}</label>
        </div>
        {done ? <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{done}</p> : null}
        <button type="button" disabled={busy} onClick={() => void submitAdjustment()} className="mt-3 h-10 rounded-lg bg-brand-600 px-5 text-xs font-extrabold text-white disabled:opacity-50">Post adjustment</button>
      </div>
    </div>
  );
}
