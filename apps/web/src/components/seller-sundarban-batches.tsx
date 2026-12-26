"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "@/components/toast";

type Branch = { id: string; name: string; district: string; branchType: string; active: boolean };
type BatchItem = { id: string; sellerOrderId: string; weightGrams: number | null; codAmountPaisa: string | null; cnNumber: string | null; status: string };
type Batch = { id: string; status: string; totalParcels: number; totalCodPaisa: string; branchId: string | null; createdAt: string; items: BatchItem[] };

const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4";
const field = "h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";

export function SellerSundarbanBatches() {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [orderIds, setOrderIds] = useState("");
  const [note, setNote] = useState("");
  const [selectedBatch, setSelectedBatch] = useState<Batch | null>(null);
  const [cnText, setCnText] = useState("");
  const [trackingCn, setTrackingCn] = useState("");
  const [trackingStatus, setTrackingStatus] = useState("IN_TRANSIT");
  const [handoverCount, setHandoverCount] = useState("");
  const [returnItemIds, setReturnItemIds] = useState("");
  const [returnType, setReturnType] = useState<"item" | "order" | "cn">("item");
  const [returnNote, setReturnNote] = useState("");
  const [trackingImportText, setTrackingImportText] = useState("");
  const [codReconText, setCodReconText] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/seller/delivery/sundarban/batches", { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/seller/login"); return; }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Sundarban batches could not load.");
      setBatches(Array.isArray(payload) ? payload : Array.isArray(payload.batches) ? payload.batches : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sundarban batches could not load.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createBatch(event: React.FormEvent) {
    event.preventDefault();
    const ids = orderIds.split(/[\s,]+/).map((value) => value.trim()).filter(Boolean);
    if (!ids.length) { toast("Enter at least one seller order id.", "error"); return; }
    setBusy("create");
    try {
      const response = await fetch("/api/seller/delivery/sundarban/batches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sellerOrderIds: ids, note: note || undefined }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Batch could not be created.");
      toast("Sundarban batch created.");
      setOrderIds("");
      setNote("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Batch could not be created.", "error");
    } finally {
      setBusy("");
    }
  }

  async function exportBatch(batch: Batch) {
    setBusy(`export-${batch.id}`);
    try {
      const response = await fetch(`/api/seller/delivery/sundarban/batches/${batch.id}/export`, { method: "POST" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Export failed.");
      const blob = new Blob([payload.csv ?? ""], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = payload.filename || `sundarban-batch-${batch.id}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast("CSV downloaded.");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Export failed.", "error");
    } finally {
      setBusy("");
    }
  }

  async function recordHandover(batch: Batch) {
    const count = Number(handoverCount);
    if (!Number.isFinite(count) || count < 1) { toast("Enter a valid parcel count.", "error"); return; }
    setBusy(`handover-${batch.id}`);
    try {
      const response = await fetch(`/api/seller/delivery/sundarban/batches/${batch.id}/handover`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ parcelCount: count, note: note || undefined }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Handover failed.");
      toast("Handover recorded.");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Handover failed.", "error");
    } finally {
      setBusy("");
    }
  }

  async function importCn(batch: Batch) {
    const rows = cnText.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const [invoiceNo, cnNumber] = line.split(/[,\t]/).map((value) => value.trim());
      return { invoiceNo, cnNumber };
    }).filter((row) => row.invoiceNo && row.cnNumber);
    if (!rows.length) { toast("Enter invoice,cn lines.", "error"); return; }
    setBusy(`cn-${batch.id}`);
    try {
      const response = await fetch(`/api/seller/delivery/sundarban/batches/${batch.id}/import-cn`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "CN import failed.");
      toast("CN import done.");
      setCnText("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "CN import failed.", "error");
    } finally {
      setBusy("");
    }
  }

  async function updateTracking() {
    if (!trackingCn.trim()) { toast("Enter CN number.", "error"); return; }
    setBusy("tracking");
    try {
      const response = await fetch("/api/seller/delivery/sundarban/tracking", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cnNumber: trackingCn.trim(), status: trackingStatus }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Tracking update failed.");
      toast("Tracking updated.");
      setTrackingCn("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Tracking update failed.", "error");
    } finally {
      setBusy("");
    }
  }

  async function recordReturn(batch: Batch) {
    const ids = returnItemIds.split(/[\s,]+/).map((v) => v.trim()).filter(Boolean);
    if (!ids.length) { toast("Enter values to return.", "error"); return; }
    const body: any = { note: returnNote || undefined };
    if (returnType === "item") body.itemIds = ids;
    else if (returnType === "order") body.sellerOrderIds = ids;
    else body.cnNumbers = ids;
    setBusy(`return-${batch.id}`);
    try {
      const response = await fetch(`/api/seller/delivery/sundarban/batches/${batch.id}/returns`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Return failed.");
      toast("Return recorded.");
      setReturnItemIds("");
      setReturnNote("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Return failed.", "error");
    } finally {
      setBusy("");
    }
  }

  async function importTracking(batch: Batch) {
    const rows = trackingImportText.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const [cnNumber, status, ...rest] = line.split(/[,\t]/).map((v) => v.trim());
      return { cnNumber, status, note: rest.join(" ") || undefined };
    }).filter((r) => r.cnNumber && r.status);
    if (!rows.length) { toast("Enter cn,status lines.", "error"); return; }
    setBusy(`trackimport-${batch.id}`);
    try {
      const response = await fetch(`/api/seller/delivery/sundarban/batches/${batch.id}/import-tracking`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Tracking import failed.");
      toast("Tracking imported.");
      setTrackingImportText("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Tracking import failed.", "error");
    } finally {
      setBusy("");
    }
  }

  async function reconcileCod(batch: Batch) {
    const rows = codReconText.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const [invoiceNo, amount] = line.split(/[,\t]/).map((v) => v.trim());
      return { invoiceNo, settledAmountPaisa: Number(amount) };
    }).filter((r) => r.invoiceNo);
    if (!rows.length) { toast("Enter invoice,amount lines.", "error"); return; }
    setBusy(`recon-${batch.id}`);
    try {
      const response = await fetch(`/api/seller/delivery/sundarban/batches/${batch.id}/reconcile-cod`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "COD reconciliation failed.");
      toast(`COD reconciled: ${payload.matched ?? 0} items.`);
      setCodReconText("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "COD reconciliation failed.", "error");
    } finally {
      setBusy("");
    }
  }

  if (loading) {
    return <div className="p-6"><p className="flex items-center gap-2 text-sm text-[#535766]"><LoaderCircle size={15} className="animate-spin" /> Loading Sundarban batches…</p></div>;
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <header>
        <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Seller Centre</p>
        <h1 className="mt-1 text-[22px] font-black text-[#282C3F]">Sundarban Courier batches</h1>
        <p className="mt-1 text-sm text-[#535766]">Manual hybrid flow: create a batch, export CSV, hand over parcels, import CN numbers, then track.</p>
      </header>

      {error ? <div className={card}><p className="text-sm text-red-600">{error}</p></div> : null}

      <form onSubmit={createBatch} className={card}>
        <h2 className="text-sm font-bold text-[#282C3F]">Create batch</h2>
        <textarea value={orderIds} onChange={(event) => setOrderIds(event.target.value)} rows={3} placeholder="Seller order ids, comma or new line separated" className={`${field} mt-2 h-auto py-2`} />
        <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note (optional)" className={`${field} mt-2`} />
        <button disabled={busy === "create"} className="mt-3 rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
          {busy === "create" ? "Creating…" : "Create batch"}
        </button>
      </form>

      <div className={card}>
        <h2 className="text-sm font-bold text-[#282C3F]">Manual tracking update</h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input value={trackingCn} onChange={(event) => setTrackingCn(event.target.value)} placeholder="CN number" className={field} />
          <select value={trackingStatus} onChange={(event) => setTrackingStatus(event.target.value)} className={field}>
            <option value="IN_TRANSIT">In transit</option>
            <option value="OUT_FOR_DELIVERY">Out for delivery</option>
            <option value="DELIVERED">Delivered</option>
            <option value="DELIVERY_FAILED">Delivery failed</option>
            <option value="RETURNED">Returned</option>
          </select>
          <button disabled={busy === "tracking"} onClick={() => void updateTracking()} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
            {busy === "tracking" ? "Updating…" : "Update"}
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {batches.map((batch) => (
          <div key={batch.id} className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-[#282C3F]">{batch.id}</p>
                <p className="text-xs text-[#535766]">{batch.status} · {batch.totalParcels} parcels · COD ৳{(Number(batch.totalCodPaisa) / 100).toFixed(2)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button disabled={busy === `export-${batch.id}`} onClick={() => void exportBatch(batch)} className="rounded-lg border border-[#EAEAEC] px-3 py-1.5 text-xs font-bold text-[#282C3F]">
                  {busy === `export-${batch.id}` ? "Exporting…" : "Export CSV"}
                </button>
              </div>
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div>
                <input value={handoverCount} onChange={(event) => setHandoverCount(event.target.value)} placeholder="Parcel count" className={field} />
                <button disabled={busy === `handover-${batch.id}`} onClick={() => void recordHandover(batch)} className="mt-2 rounded-lg border border-[#EAEAEC] px-3 py-1.5 text-xs font-bold text-[#282C3F]">
                  {busy === `handover-${batch.id}` ? "Saving…" : "Record handover"}
                </button>
              </div>
              <div>
                <textarea value={cnText} onChange={(event) => setCnText(event.target.value)} rows={3} placeholder="invoice,cn per line" className={`${field} h-auto py-2`} />
                <button disabled={busy === `cn-${batch.id}`} onClick={() => void importCn(batch)} className="mt-2 rounded-lg border border-[#EAEAEC] px-3 py-1.5 text-xs font-bold text-[#282C3F]">
                  {busy === `cn-${batch.id}` ? "Importing…" : "Import CN"}
                </button>
              </div>
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <div>
                <select value={returnType} onChange={(event) => setReturnType(event.target.value as any)} className={`${field} mb-1`}>
                  <option value="item">By item id</option>
                  <option value="order">By seller order id</option>
                  <option value="cn">By CN number</option>
                </select>
                <textarea value={returnItemIds} onChange={(event) => setReturnItemIds(event.target.value)} rows={2} placeholder={returnType === "item" ? "item ids to return" : returnType === "order" ? "seller order ids to return" : "CN numbers to return"} className={`${field} h-auto py-2`} />
                <input value={returnNote} onChange={(event) => setReturnNote(event.target.value)} placeholder="Return note" className={`${field} mt-1`} />
                <button disabled={busy === `return-${batch.id}`} onClick={() => void recordReturn(batch)} className="mt-2 rounded-lg border border-[#EAEAEC] px-3 py-1.5 text-xs font-bold text-[#282C3F]">
                  {busy === `return-${batch.id}` ? "Saving…" : "Record return"}
                </button>
              </div>
              <div>
                <textarea value={trackingImportText} onChange={(event) => setTrackingImportText(event.target.value)} rows={3} placeholder="cn,status per line" className={`${field} h-auto py-2`} />
                <button disabled={busy === `trackimport-${batch.id}`} onClick={() => void importTracking(batch)} className="mt-2 rounded-lg border border-[#EAEAEC] px-3 py-1.5 text-xs font-bold text-[#282C3F]">
                  {busy === `trackimport-${batch.id}` ? "Importing…" : "Import tracking"}
                </button>
              </div>
              <div>
                <textarea value={codReconText} onChange={(event) => setCodReconText(event.target.value)} rows={3} placeholder="invoice,amount per line" className={`${field} h-auto py-2`} />
                <button disabled={busy === `recon-${batch.id}`} onClick={() => void reconcileCod(batch)} className="mt-2 rounded-lg border border-[#EAEAEC] px-3 py-1.5 text-xs font-bold text-[#282C3F]">
                  {busy === `recon-${batch.id}` ? "Reconciling…" : "Reconcile COD"}
                </button>
              </div>
            </div>

            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-bold text-[#535766]">Items ({batch.items.length})</summary>
              <div className="mt-2 space-y-1 text-xs text-[#535766]">
                {batch.items.map((item) => (
                  <div key={item.id}>{item.sellerOrderId} · {item.weightGrams ?? 0}g · CN {item.cnNumber ?? "—"} · {item.status}</div>
                ))}
              </div>
            </details>
          </div>
        ))}
        {batches.length === 0 ? <div className={card}><p className="text-sm text-[#535766]">No Sundarban batches yet.</p></div> : null}
      </div>
    </div>
  );
}
