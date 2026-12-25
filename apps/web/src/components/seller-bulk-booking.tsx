"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "@/components/toast";

type Order = {
  id: string;
  status: string;
  parcelReadyAt: string | null;
  order: { id: string };
  shipment: { trackingNumber: string | null } | null;
};
type Courier = { provider: string; label: string; enabled: boolean; ready: boolean };
type Result = { orderId: string; ok: boolean; skipped?: boolean; trackingNumber?: string; message: string };

const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4";
const field = "h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";

export function SellerBulkBooking() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [provider, setProvider] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [ordersRes, couriersRes] = await Promise.all([
        fetch("/api/seller/orders?status=ALL&limit=50", { cache: "no-store" }),
        fetch("/api/seller/delivery/couriers", { cache: "no-store" }),
      ]);
      if (ordersRes.status === 401 || couriersRes.status === 401) { window.location.assign("/seller/login"); return; }
      if (!ordersRes.ok) throw new Error("Orders could not load.");
      const ordersPayload = await ordersRes.json().catch(() => null) as { orders?: Order[] } | null;
      const couriersPayload = couriersRes.ok ? await couriersRes.json().catch(() => null) as { couriers?: Courier[] } | null : null;
      const ready = (Array.isArray(ordersPayload?.orders) ? ordersPayload.orders : []).filter(
        (row) => ["ACCEPTED", "PROCESSING"].includes(row.status) && row.parcelReadyAt && !row.shipment?.trackingNumber,
      );
      setOrders(ready);
      const usable = (Array.isArray(couriersPayload?.couriers) ? couriersPayload.couriers : []).filter((row) => row.enabled && row.ready);
      setCouriers(usable);
      setProvider((current) => current || usable[0]?.provider || "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Orders could not load.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function book() {
    if (!selected.length || !provider) { toast("Select orders and a courier.", "error"); return; }
    setBusy(true);
    setResults([]);
    try {
      const response = await fetch("/api/seller/delivery/orders/bulk-book", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderIds: selected, provider }),
      });
      const payload = await response.json().catch(() => null) as { results?: Result[]; message?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? "Bulk booking failed.");
      setResults(Array.isArray(payload?.results) ? payload.results : []);
      toast(payload?.message ?? "Bulk booking finished.");
      setSelected([]);
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Bulk booking failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={card} aria-labelledby="bulk-booking-title">
      <h3 id="bulk-booking-title" className="text-[14px] font-extrabold text-[#282C3F]">Bulk booking</h3>
      <p className="mt-1 text-[12px] text-[#535766]">Book up to 20 ready parcels with one courier. Each parcel gets its own result, so one failure does not hide the rest.</p>
      {error ? <p className="mt-2 rounded-[4px] bg-rose-50 px-3 py-2 text-[12px] text-rose-700" role="alert">{error}</p> : null}
      <div className="mt-3 max-h-56 overflow-y-auto rounded-[4px] border border-[#EAEAEC]">
        {orders.length ? orders.map((row) => (
          <label key={row.id} className="flex cursor-pointer items-center gap-2 border-b border-[#EAEAEC] px-3 py-2 text-[12px] last:border-b-0">
            <input
              type="checkbox"
              checked={selected.includes(row.id)}
              onChange={() => setSelected((current) => current.includes(row.id) ? current.filter((id) => id !== row.id) : [...current, row.id])}
            />
            <span className="font-bold text-[#282C3F]">#{row.id.slice(-8).toUpperCase()}</span>
            <span className="text-[#535766]">{row.status}</span>
          </label>
        )) : (
          <p className="px-4 py-5 text-center text-[12px] text-[#535766]">{loading ? "Loading ready parcels..." : "No ready parcel to book."}</p>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select className={`${field} max-w-[240px]`} value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="Courier">
          {couriers.length ? couriers.map((row) => <option key={row.provider} value={row.provider}>{row.label}</option>) : <option value="">No courier ready</option>}
        </select>
        <button type="button" onClick={() => void book()} disabled={busy || !selected.length || !provider} className="inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">
          {busy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null} Book {selected.length} parcel(s)
        </button>
      </div>
      {results.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-[12px]">
            <thead>
              <tr className="text-[10px] uppercase tracking-[.08em] text-[#5e526d]">
                <th className="py-2 pr-3">Order</th>
                <th className="py-2 pr-3">Result</th>
                <th className="py-2">Tracking / reason</th>
              </tr>
            </thead>
            <tbody>
              {results.map((row) => (
                <tr key={row.orderId} className="border-t border-[#EAEAEC]">
                  <td className="py-2 pr-3">#{row.orderId.slice(-8).toUpperCase()}</td>
                  <td className={`py-2 pr-3 font-bold ${row.ok ? "text-emerald-700" : "text-rose-700"}`}>{row.skipped ? "Already booked" : row.ok ? "Booked" : "Refused"}</td>
                  <td className="py-2 text-[11px] text-[#535766]">{row.trackingNumber ?? row.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
