"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, LoaderCircle, Package, RefreshCw, RotateCcw, Wallet } from "lucide-react";
import { formatTaka } from "@/lib/format";

const label = (s: string) => s.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c: string) => c.toUpperCase());
const money = (v: string | null | undefined) => (v ? formatTaka(v) : "—");

type CodSettlement = {
  id: string; sellerOrderId: string; status: string;
  expectedAmountPaisa: string; collectedAmountPaisa: string | null;
  remittedAmountPaisa: string | null; sellerPayablePaisa: string | null;
  commissionPaisa: string | null; adjustmentPaisa: string;
  settledAt: string | null; discrepancyNote: string | null;
};
type FailedShipment = {
  id: string; sellerOrderId: string; courierName: string; trackingNumber: string;
  failureReason: string | null; failedAttemptCount: number;
  lastFailedAttemptAt: string | null;
};
type ReturnShipment = {
  id: string; sellerOrderId: string; status: string; returnStatus: string;
  courierName: string | null; trackingNumber: string | null;
  events?: Array<{ id: string; status: string; description: string | null }>;
};
type BookingHistory = {
  bookingAttempts: Array<{ id: string; provider: string; success: boolean; failureMessage: string | null; attemptNumber: number; createdAt: string }>;
  deliveryFailures: Array<{ id: string; reason: string; note: string | null; occurredAt: string }>;
  codSettlement: CodSettlement | null;
};

const FAILURE_REASONS = ["CUSTOMER_UNAVAILABLE", "WRONG_ADDRESS", "CUSTOMER_REFUSED", "PARCEL_DAMAGED", "PARCEL_LOST", "DELAYED", "COURIER_ERROR", "OTHER"] as const;
const RETURN_STATUSES = ["PICKUP_SCHEDULED", "PICKED_UP", "IN_TRANSIT", "DELIVERED_TO_SELLER", "REJECTED", "CANCELLED"] as const;

export function SellerDeliveryOps() {
  const [tab, setTab] = useState<"failed" | "cod" | "returns" | "history">("failed");
  const [failed, setFailed] = useState<FailedShipment[]>([]);
  const [cod, setCod] = useState<CodSettlement[]>([]);
  const [returns, setReturns] = useState<ReturnShipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [failReason, setFailReason] = useState<Record<string, string>>({});
  const [historyId, setHistoryId] = useState("");
  const [history, setHistory] = useState<BookingHistory | null>(null);

  const load = useCallback(async () => {
    const [f, c, r] = await Promise.all([
      fetch("/api/seller/delivery/failed-deliveries", { cache: "no-store" }),
      fetch("/api/seller/delivery/cod-settlements", { cache: "no-store" }),
      fetch("/api/seller/delivery/return-shipments", { cache: "no-store" }),
    ]);
    const fj = await f.json().catch(() => ({}));
    const cj = await c.json().catch(() => ({}));
    const rj = await r.json().catch(() => ({}));
    if (!f.ok) throw new Error(fj.message || "Unable to load failed deliveries.");
    if (!c.ok) throw new Error(cj.message || "Unable to load COD records.");
    if (!r.ok) throw new Error(rj.message || "Unable to load return shipments.");
    setFailed((fj.shipments ?? []) as FailedShipment[]);
    setCod((cj.settlements ?? []) as CodSettlement[]);
    setReturns((rj.returnShipments ?? []) as ReturnShipment[]);
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load delivery operations.")).finally(() => setLoading(false));
  }, [load]);

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key); setError(""); setNotice("");
    try { await fn(); }
    catch (e) { setError(e instanceof Error ? e.message : "Action failed."); }
    finally { setBusy(""); }
  }

  async function retryDelivery(sellerOrderId: string) {
    await act(`retry-${sellerOrderId}`, async () => {
      const res = await fetch(`/api/seller/delivery/orders/${sellerOrderId}/retry-delivery`, { method: "POST" });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Delivery retry was not requested.");
      setNotice(payload.message || "Delivery reattempt requested.");
      await load();
    });
  }

  async function recordFailure(sellerOrderId: string) {
    const reason = failReason[sellerOrderId] || "OTHER";
    await act(`fail-${sellerOrderId}`, async () => {
      const res = await fetch(`/api/seller/delivery/orders/${sellerOrderId}/delivery-failure`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Failure was not recorded.");
      setNotice(payload.message || "Failure recorded.");
      await load();
    });
  }

  async function updateReturn(id: string, status: string, trackingNumber?: string) {
    await act(`return-${id}`, async () => {
      const res = await fetch(`/api/seller/delivery/return-shipments/${id}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ status, ...(trackingNumber ? { trackingNumber } : {}) }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Return shipment was not updated.");
      setNotice("Return shipment updated.");
      await load();
    });
  }

  async function loadHistory() {
    const target = historyId.trim();
    if (!target) { setError("Enter a seller order ID to view its booking history."); return; }
    await act("history", async () => {
      const res = await fetch(`/api/seller/delivery/orders/${target}/booking-history`, { cache: "no-store" });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Booking history was not found.");
      setHistory(payload as BookingHistory);
    });
  }

  return (
    <section className="rounded-2xl border border-[#eeeaf3] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#302344]"><Wallet size={14} className="text-brand-600" /> Delivery operations</h2>
        <div className="flex flex-wrap gap-1.5">
          {([["failed", "Failed deliveries"], ["cod", "COD money"], ["returns", "Return parcels"], ["history", "Booking history"]] as const).map(([key, text]) => (
            <button key={key} type="button" onClick={() => setTab(key)} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${tab === key ? "bg-brand-600 text-white" : "bg-[#f6f0fb] text-[#5e526d]"}`}>{text}</button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12px] text-emerald-800">{notice}</p>}

      {loading && tab !== "history" && <p className="mt-3 flex items-center gap-2 text-sm text-[#7b6d8c]"><LoaderCircle size={15} className="animate-spin" /> Loading…</p>}

      {tab === "failed" && !loading && (
        <div className="mt-4 space-y-3">
          <p className="text-[12px] text-[#7b6d8c]">Parcels the courier could not deliver. Record the reason, then ask for a reattempt. The reason history is kept forever.</p>
          {failed.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50/60 px-4 py-3">
              <div>
                <p className="text-[12.5px] font-bold text-[#302344]"><AlertTriangle size={13} className="mr-1 inline text-rose-600" />{s.courierName} · {s.trackingNumber}</p>
                <p className="text-[11.5px] text-[#7b6d8c]">{s.failureReason ? label(s.failureReason) : "Reason not recorded"} · {s.failedAttemptCount} failed attempt{s.failedAttemptCount === 1 ? "" : "s"}{s.lastFailedAttemptAt ? ` · last ${new Date(s.lastFailedAttemptAt).toLocaleString("en-BD")}` : ""}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <select aria-label="Failure reason" value={failReason[s.sellerOrderId] ?? "OTHER"} onChange={(e) => setFailReason((cur) => ({ ...cur, [s.sellerOrderId]: e.target.value }))} className="h-9 rounded-lg border border-[#e8e1f0] bg-white px-2 text-[12px] font-semibold text-[#5e526d]">
                  {FAILURE_REASONS.map((r) => <option key={r} value={r}>{label(r)}</option>)}
                </select>
                <button type="button" disabled={busy === `fail-${s.sellerOrderId}`} onClick={() => void recordFailure(s.sellerOrderId)} className="h-9 rounded-lg border border-rose-200 bg-white px-3 text-[12px] font-bold text-rose-700 disabled:opacity-50">Record reason</button>
                <button type="button" disabled={busy === `retry-${s.sellerOrderId}`} onClick={() => void retryDelivery(s.sellerOrderId)} className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#24143f] px-3 text-[12px] font-bold text-white disabled:opacity-50"><RotateCcw size={13} /> Retry delivery</button>
              </div>
            </div>
          ))}
          {!failed.length && <p className="text-[12.5px] text-[#7b6d8c]">No failed deliveries right now.</p>}
        </div>
      )}

      {tab === "cod" && !loading && (
        <div className="mt-4 space-y-2">
          <p className="text-[12px] text-[#7b6d8c]">Cash on delivery money, step by step. Delivered does not mean settled: ANAN settles only after the courier remits the cash and the amounts match.</p>
          {cod.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#eee6f7] px-4 py-3 text-[12.5px]">
              <p className="font-bold text-[#302344]">Order {c.sellerOrderId.slice(-8)} <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === "SETTLED" ? "bg-emerald-100 text-emerald-700" : c.status === "DISPUTED" || c.status === "RECONCILIATION_REQUIRED" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>{label(c.status)}</span></p>
              <p className="text-[#5e526d]">Expected {money(c.expectedAmountPaisa)} · Collected {money(c.collectedAmountPaisa)} · Remitted {money(c.remittedAmountPaisa)}{c.sellerPayablePaisa ? ` · You get ${money(c.sellerPayablePaisa)}` : ""}</p>
              {c.discrepancyNote && <p className="w-full text-[11.5px] text-rose-600">{c.discrepancyNote}</p>}
            </div>
          ))}
          {!cod.length && <p className="text-[12.5px] text-[#7b6d8c]">No COD records yet. A record opens when you book a cash-on-delivery parcel.</p>}
        </div>
      )}

      {tab === "returns" && !loading && (
        <div className="mt-4 space-y-3">
          <p className="text-[12px] text-[#7b6d8c]">Parcels coming back from customers after an approved return. Update each step; when the parcel reaches you, mark it delivered to you and check the item.</p>
          {returns.map((r) => (
            <div key={r.id} className="rounded-xl border border-[#eee6f7] px-4 py-3 text-[12.5px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-[#302344]"><Package size={13} className="mr-1 inline text-brand-600" />{r.courierName ?? "Return parcel"} {r.trackingNumber ? `· ${r.trackingNumber}` : ""} <span className="ml-1 rounded-full bg-[#f6f0fb] px-2 py-0.5 text-[10px] font-bold text-brand-700">{label(r.status)}</span></p>
                <div className="flex items-center gap-1.5">
                  <select aria-label="Return status" defaultValue={r.status} id={`return-status-${r.id}`} className="h-9 rounded-lg border border-[#e8e1f0] bg-white px-2 text-[12px] font-semibold text-[#5e526d]">
                    {RETURN_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                  </select>
                  <button type="button" disabled={busy === `return-${r.id}`} onClick={() => {
                    const el = document.getElementById(`return-status-${r.id}`) as HTMLSelectElement | null;
                    void updateReturn(r.id, el?.value ?? r.status);
                  }} className="h-9 rounded-lg bg-[#24143f] px-3 text-[12px] font-bold text-white disabled:opacity-50">Update</button>
                </div>
              </div>
              {(r.events ?? []).length > 0 && <p className="mt-1 text-[11.5px] text-[#7b6d8c]">{(r.events ?? []).map((e) => `${label(e.status)}${e.description ? ` — ${e.description}` : ""}`).join(" · ")}</p>}
            </div>
          ))}
          {!returns.length && <p className="text-[12.5px] text-[#7b6d8c]">No return parcels yet. One opens when a return is approved.</p>}
        </div>
      )}

      {tab === "history" && (
        <div className="mt-4 space-y-3">
          <p className="text-[12px] text-[#7b6d8c]">Every courier booking try for one of your orders, including failures. Past tries are never deleted.</p>
          <div className="flex flex-wrap gap-2">
            <input value={historyId} onChange={(e) => setHistoryId(e.target.value)} placeholder="Seller order ID" className="h-10 min-w-[240px] flex-1 rounded-lg border border-[#e8e1f0] px-3 text-[12.5px] outline-none focus:border-brand-400" />
            <button type="button" disabled={busy === "history"} onClick={() => void loadHistory()} className="inline-flex h-10 items-center gap-1 rounded-lg bg-brand-600 px-4 text-[12.5px] font-bold text-white disabled:opacity-50"><RefreshCw size={13} /> {busy === "history" ? "Loading…" : "View history"}</button>
          </div>
          {history && (
            <div className="space-y-2 text-[12.5px]">
              {history.bookingAttempts.map((a) => (
                <p key={a.id} className="rounded-lg border border-[#f3eef9] px-3 py-2">
                  <b>{label(a.provider)}</b> · try {a.attemptNumber} · {a.success ? <span className="font-bold text-emerald-700">Booked</span> : <span className="font-bold text-rose-700">Failed{a.failureMessage ? `: ${a.failureMessage}` : ""}</span>} · {new Date(a.createdAt).toLocaleString("en-BD")}
                </p>
              ))}
              {history.deliveryFailures.map((f) => (
                <p key={f.id} className="rounded-lg border border-rose-100 bg-rose-50/60 px-3 py-2 text-rose-800">Delivery failed: {label(f.reason)}{f.note ? ` — ${f.note}` : ""} · {new Date(f.occurredAt).toLocaleString("en-BD")}</p>
              ))}
              {history.codSettlement && (
                <p className="rounded-lg border border-[#eee6f7] px-3 py-2">COD: <b>{label(history.codSettlement.status)}</b> · expected {money(history.codSettlement.expectedAmountPaisa)} · collected {money(history.codSettlement.collectedAmountPaisa)} · remitted {money(history.codSettlement.remittedAmountPaisa)}</p>
              )}
              {!history.bookingAttempts.length && !history.deliveryFailures.length && <p className="text-[#7b6d8c]">No booking tries recorded for this order yet.</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
