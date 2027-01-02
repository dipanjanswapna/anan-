"use client";
import { useCallback, useEffect, useState } from "react";
import { normalizeApiError, focusFirstFieldError } from "@/lib/api-error";
/** Customer delivery confirmation: PIN, পণ্য পেয়েছি, পাইনি/সমস্যা. */
export function DeliveryConfirmationCard({ sellerOrderId }: { sellerOrderId: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const res = await fetch(`/api/delivery-confirmation/${sellerOrderId}/status`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const payload = await res.json().catch(() => ({}));
    setStatus(payload.status ?? null); setPin(payload.customerPin ?? null);
  }, [sellerOrderId]);
  useEffect(() => { void load(); }, [load]);
  async function act(action: string, body: Record<string, unknown> = {}) {
    if (busy) return; setBusy(true); setMessage(""); setReasonError("");
    try {
      const res = await fetch(`/api/delivery-confirmation/${sellerOrderId}/${action}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = normalizeApiError(res.status, payload);
        const fe = err.fieldErrors.find((f) => f.field === "reason");
        if (fe) { setReasonError(fe.message); focusFirstFieldError(err.fieldErrors, "dc-"); }
        else setMessage(err.message);
        return;
      }
      setMessage(payload.messageBn ?? "হয়ে গেছে।");
      await load();
    } catch { setMessage("ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।"); }
    finally { setBusy(false); }
  }
  if (!status) return null;
  const confirmed = ["PIN_CONFIRMED", "CUSTOMER_CONFIRMED", "AUTO_CONFIRMED", "ADMIN_CONFIRMED"].includes(status);
  return (
    <div className="mt-4 rounded-xl border border-[#EAEAEC] bg-[#FAFAFB] p-4">
      <h3 className="text-sm font-extrabold text-[#282C3F]">ডেলিভারি নিশ্চিতকরণ</h3>
      {confirmed ? <p className="mt-1 text-sm font-semibold text-emerald-700">✓ ডেলিভারি নিশ্চিত হয়েছে।</p> : null}
      {status === "DISPUTED" ? <p className="mt-1 text-sm font-semibold text-amber-800">আপনার অভিযোগ Admin দেখছেন। টাকা ও পয়েন্ট আটকে রাখা হয়েছে।</p> : null}
      {!confirmed && status !== "DISPUTED" ? (
        <>
          {pin ? <p className="mt-2 text-sm text-[#535766]">পণ্য হাতে পেলে রাইডারকে এই PIN বলুন: <b className="font-mono text-lg tracking-widest text-[#282C3F]">{pin}</b><br /><span className="text-xs">পণ্য হাতে পাওয়ার আগে PIN বলবেন না।</span></p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void act("customer-confirm")} className="h-10 rounded-lg bg-emerald-600 px-4 text-xs font-extrabold text-white disabled:opacity-50">✓ পণ্য পেয়েছি</button>
            <button type="button" disabled={busy} onClick={() => void act("resend-pin")} className="h-10 rounded-lg border border-[#E4E4E9] bg-white px-4 text-xs font-bold text-[#282C3F] disabled:opacity-50">নতুন PIN পাঠান</button>
          </div>
          <label className="mt-3 block text-xs font-bold text-[#535766]">পাইনি / সমস্যা হলে লিখুন
            <textarea id="dc-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2}
              aria-invalid={Boolean(reasonError)}
              className={`mt-1 w-full rounded-lg border bg-white p-2 text-sm outline-none ${reasonError ? "border-red-500 ring-2 ring-red-100" : "border-[#E4E4E9]"}`}
              placeholder="যেমন: পণ্য পাইনি, ভাঙা এসেছে…" />
            {reasonError ? <span className="mt-1 block text-[11px] font-semibold text-red-600">{reasonError}</span> : null}
          </label>
          <button type="button" disabled={busy} onClick={() => void act("dispute", { reason })} className="mt-2 h-9 rounded-lg border border-red-300 bg-white px-4 text-xs font-extrabold text-red-700 disabled:opacity-50">পাইনি / সমস্যা জানান</button>
        </>
      ) : null}
      {message ? <p className="mt-2 text-xs font-semibold text-[#535766]">{message}</p> : null}
    </div>
  );
}
