"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, PackageCheck } from "lucide-react";
import { toast } from "@/components/toast";

type Eligible = { id: string; courierName: string; trackingNumber: string; orderNumber: string; pickupAddressId: string | null };
type Batch = {
  id: string; status: string; note: string | null; handoverNote: string | null; shipmentCount: number;
  createdAt: string; handedOverAt: string | null;
  pickupAddress: { id: string; label: string; area: string | null; district: string | null } | null;
  shipments: Array<{ id: string; courierName: string; trackingNumber: string; status: string }>;
};
type Pickup = { id: string; label: string; area: string | null; district: string | null };

const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4";
const field = "h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";

function when(iso: string | null) {
  return iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

export function SellerPickupBatches() {
  const [eligible, setEligible] = useState<Eligible[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [pickups, setPickups] = useState<Pickup[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [pickupAddressId, setPickupAddressId] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [eligibleRes, batchesRes, pickupsRes] = await Promise.all([
        fetch("/api/seller/delivery/pickup-batches/eligible", { cache: "no-store" }),
        fetch("/api/seller/delivery/pickup-batches", { cache: "no-store" }),
        fetch("/api/seller/delivery/pickup-addresses", { cache: "no-store" }),
      ]);
      if ([eligibleRes, batchesRes, pickupsRes].some((response) => response.status === 401)) {
        window.location.assign("/seller/login");
        return;
      }
      if (!eligibleRes.ok || !batchesRes.ok) throw new Error("Pickup batches could not load.");
      const eligiblePayload = await eligibleRes.json().catch(() => null) as { shipments?: Eligible[] } | null;
      const batchesPayload = await batchesRes.json().catch(() => null) as { batches?: Batch[] } | null;
      const pickupsPayload = pickupsRes.ok ? await pickupsRes.json().catch(() => null) as { addresses?: Pickup[]; pickups?: Pickup[] } | null : null;
      setEligible(Array.isArray(eligiblePayload?.shipments) ? eligiblePayload.shipments : []);
      setBatches(Array.isArray(batchesPayload?.batches) ? batchesPayload.batches : []);
      setPickups(Array.isArray(pickupsPayload?.addresses) ? pickupsPayload.addresses : Array.isArray(pickupsPayload?.pickups) ? pickupsPayload.pickups : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Pickup batches could not load.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  function toggle(id: string) {
    setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  async function createBatch(event: React.FormEvent) {
    event.preventDefault();
    if (!selected.length) { toast("Select at least one parcel.", "error"); return; }
    setBusy("create");
    try {
      const response = await fetch("/api/seller/delivery/pickup-batches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ shipmentIds: selected, pickupAddressId: pickupAddressId || undefined, note: note || undefined }),
      });
      const payload = await response.json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? "The pickup batch could not be created.");
      toast("Pickup batch requested.");
      setSelected([]);
      setNote("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "The pickup batch could not be created.", "error");
    } finally {
      setBusy("");
    }
  }

  async function handover(id: string) {
    setBusy(id);
    try {
      const response = await fetch(`/api/seller/delivery/pickup-batches/${encodeURIComponent(id)}/handover`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = await response.json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? "Handover could not be saved.");
      toast("Batch marked handed over.");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Handover could not be saved.", "error");
    } finally {
      setBusy("");
    }
  }

  return (
    <section className={card} aria-labelledby="pickup-batches-title">
      <h3 id="pickup-batches-title" className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]">
        <PackageCheck size={15} className="text-brand-600" aria-hidden /> Bulk pickup and handover
      </h3>
      <p className="mt-1 text-[12px] text-[#535766]">Pick booked parcels that wait for the courier. The batch only records your pickup request and handover; it does not call a courier pickup API.</p>
      {error ? <p className="mt-2 rounded-[4px] bg-rose-50 px-3 py-2 text-[12px] text-rose-700" role="alert">{error}</p> : null}
      <form onSubmit={(event) => void createBatch(event)} className="mt-3 space-y-3">
        <div className="max-h-56 overflow-y-auto rounded-[4px] border border-[#EAEAEC]">
          {eligible.length ? eligible.map((row) => (
            <label key={row.id} className="flex cursor-pointer items-center gap-2 border-b border-[#EAEAEC] px-3 py-2 last:border-b-0 text-[12px]">
              <input type="checkbox" checked={selected.includes(row.id)} onChange={() => toggle(row.id)} />
              <span className="font-bold text-[#282C3F]">#{row.orderNumber}</span>
              <span className="text-[#535766]">{row.courierName} · {row.trackingNumber}</span>
            </label>
          )) : (
            <p className="px-4 py-5 text-center text-[12px] text-[#535766]">{loading ? "Loading parcels..." : "No booked parcel waits for pickup."}</p>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto]">
          <select className={field} value={pickupAddressId} onChange={(e) => setPickupAddressId(e.target.value)} aria-label="Pickup address">
            <option value="">Use default pickup address</option>
            {pickups.map((row) => <option key={row.id} value={row.id}>{row.label || `${row.area ?? ""} ${row.district ?? ""}`.trim() || row.id}</option>)}
          </select>
          <input className={field} maxLength={300} placeholder="Note for the rider (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Pickup note" />
          <button type="submit" disabled={busy === "create" || !selected.length} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[4px] bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">
            {busy === "create" ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null} Request pickup ({selected.length})
          </button>
        </div>
      </form>
      <div className="mt-4 space-y-2">
        {batches.length ? batches.map((batch) => (
          <div key={batch.id} className="rounded-[4px] border border-[#EAEAEC] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12px] font-bold text-[#282C3F]">
                {batch.shipmentCount} parcel(s) · {batch.status} · {when(batch.createdAt)}
              </p>
              {batch.status === "REQUESTED" ? (
                <button type="button" onClick={() => void handover(batch.id)} disabled={busy === batch.id} className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-2.5 text-[11px] font-bold text-[#5e526d] disabled:opacity-50">
                  {busy === batch.id ? <LoaderCircle size={12} className="animate-spin" aria-hidden /> : null} Mark handed over
                </button>
              ) : (
                <span className="text-[11px] text-[#535766]">Handed over {when(batch.handedOverAt)}</span>
              )}
            </div>
            {batch.pickupAddress ? <p className="mt-1 text-[11.5px] text-[#535766]">Pickup: {batch.pickupAddress.label || `${batch.pickupAddress.area ?? ""} ${batch.pickupAddress.district ?? ""}`.trim()}</p> : null}
            {batch.note ? <p className="mt-1 text-[11px] text-[#535766]">Note: {batch.note}</p> : null}
            <p className="mt-1 text-[11px] text-[#8E99A5]">{batch.shipments.map((row) => `${row.courierName} ${row.trackingNumber}`).join(", ")}</p>
          </div>
        )) : <p className="rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-5 text-center text-[12px] text-[#535766]">{loading ? "Loading batches..." : "No pickup batch yet."}</p>}
      </div>
    </section>
  );
}
