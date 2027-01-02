"use client";
import { useCallback, useEffect, useState } from "react";
type Row = { sellerOrderId: string; status: string; disputeReason: string | null; subtotalPaisa: string; orderId: string; pinAttempts: number };
export function AdminDeliveryConfirmation() {
  const [rows, setRows] = useState<Row[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const res = await fetch("/api/admin/delivery-confirmation/queue", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setRows((await res.json().catch(() => ({}))).queue ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function manualConfirm(id: string) {
    if (!reasons[id]?.trim()) { setErrors({ ...errors, [id]: "কারণ লিখুন — audit-এ থাকবে।" }); document.getElementById(`mc-${id}`)?.focus(); return; }
    const res = await fetch(`/api/admin/delivery-confirmation/${id}/manual-confirm`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: reasons[id] }) });
    const payload = await res.json().catch(() => ({}));
    setMessage(res.ok ? "ডেলিভারি ম্যানুয়ালি নিশ্চিত হয়েছে।" : payload.message ?? "হয়নি, আবার চেষ্টা করুন।");
    await load();
  }
  return (
    <div className="space-y-3">
      <div><h2 className="text-base font-extrabold text-[#282C3F]">Delivery confirmation · ডেলিভারি নিশ্চিতকরণ</h2>
      <p className="text-xs text-[#535766]">PIN / customer / auto / disputed queue. Payable ও পয়েন্ট শুধু নিশ্চিত হলেই ছাড়া হয়; বিরোধে আটকে থাকে।</p></div>
      {message ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{message}</p> : null}
      {rows.length === 0 ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">✓ অপেক্ষমাণ কিছু নেই।</p> : null}
      {rows.map((r) => (
        <article key={r.sellerOrderId} className={`rounded-xl border p-4 ${r.status === "DISPUTED" ? "border-amber-300 bg-amber-50" : "border-[#EAEAEC] bg-white"}`}>
          <p className="text-sm font-extrabold text-[#282C3F]">{r.status} · Order {r.orderId.slice(-10).toUpperCase()} · ৳{(Number(BigInt(r.subtotalPaisa)) / 100).toLocaleString("en-BD")}</p>
          {r.disputeReason ? <p className="mt-1 text-xs font-semibold text-amber-900">অভিযোগ: {r.disputeReason}</p> : null}
          <p className="text-[11px] text-[#94969F]">PIN attempts: {r.pinAttempts}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input id={`mc-${r.sellerOrderId}`} value={reasons[r.sellerOrderId] ?? ""} onChange={(e) => setReasons({ ...reasons, [r.sellerOrderId]: e.target.value })}
              placeholder="ম্যানুয়াল নিশ্চিতের কারণ" aria-invalid={Boolean(errors[r.sellerOrderId])}
              className={`h-9 min-w-56 flex-1 rounded-lg border bg-white px-3 text-sm outline-none ${errors[r.sellerOrderId] ? "border-red-500 ring-2 ring-red-100" : "border-[#E4E4E9]"}`} />
            <button type="button" onClick={() => void manualConfirm(r.sellerOrderId)} className="h-9 rounded-lg bg-brand-600 px-4 text-xs font-extrabold text-white">Manual confirm</button>
          </div>
          {errors[r.sellerOrderId] ? <p className="mt-1 text-[11px] font-semibold text-red-600">{errors[r.sellerOrderId]}</p> : null}
        </article>
      ))}
    </div>
  );
}
