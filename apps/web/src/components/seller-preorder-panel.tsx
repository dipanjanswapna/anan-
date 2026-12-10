"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, LoaderCircle, PackageCheck, RotateCcw } from "lucide-react";
import { formatTaka, formatDateTime } from "@/lib/format";

const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const inputClass = "mt-1 h-10 w-full rounded-lg border border-[#D4D5D9] px-2.5 text-[12.5px] outline-none focus:border-brand-500";

type Campaign = {
  id: string; status: string; startAt: string; endAt: string | null;
  expectedStockArrival: string | null; expectedDeliveryFrom: string | null; expectedDeliveryTo: string | null;
  minQuantity: number | null; maxQuantity: number | null; targetQuantity: number | null;
  advanceType: "NONE" | "PERCENT" | "FIXED"; advancePercent: number | null; advancePaisa: string | null;
  balanceDueTiming: string; description: string | null; terms: string | null;
  allocationPolicy: string; cancellationPolicy: string; priceSnapshotPaisa: string;
  stockArrivedQty: number | null; closedAt: string | null;
  stats: { reservations: number; reservedQuantity: number; paidCount: number; partialCount: number; unpaidCount: number; noPaymentCount: number; advanceCollectedPaisa: string; remainingPaisa: string; cancelled: number };
  events: { id: string; actorRole: string; action: string; summary: string; createdAt: string }[];
};

type Payload = { product: { id: string; nameEn: string; pricePaisa: string; status: string }; campaign: Campaign | null };

const dateValue = (value: string | null) => (value ? value.slice(0, 10) : "");

export function SellerPreOrderPanel({ productId }: { productId: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const [stockQty, setStockQty] = useState("");

  const load = useCallback(async () => {
    const response = await fetch(`/api/seller/preorders/products/${productId}`, { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load pre-order settings.");
    setData(payload as Payload);
    if (payload.campaign?.stockArrivedQty) setStockQty(String(payload.campaign.stockArrivedQty));
  }, [productId]);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load pre-order settings.")).finally(() => setLoading(false));
  }, [load]);

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key); setError(""); setNotice("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Action failed."); } finally { setBusy(""); }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const advanceType = String(form.get("advanceType") ?? "NONE");
    const body = {
      enabled: form.get("enabled") === "on",
      startAt: form.get("startAt") ? new Date(String(form.get("startAt"))).toISOString() : new Date().toISOString(),
      endAt: form.get("endAt") ? new Date(String(form.get("endAt"))).toISOString() : null,
      expectedStockArrival: form.get("expectedStockArrival") ? new Date(String(form.get("expectedStockArrival"))).toISOString() : null,
      expectedDeliveryFrom: form.get("expectedDeliveryFrom") ? new Date(String(form.get("expectedDeliveryFrom"))).toISOString() : null,
      expectedDeliveryTo: form.get("expectedDeliveryTo") ? new Date(String(form.get("expectedDeliveryTo"))).toISOString() : null,
      minQuantity: form.get("minQuantity") ? Number(form.get("minQuantity")) : null,
      maxQuantity: form.get("maxQuantity") ? Number(form.get("maxQuantity")) : null,
      targetQuantity: form.get("targetQuantity") ? Number(form.get("targetQuantity")) : null,
      advanceType,
      advancePercent: advanceType === "PERCENT" && form.get("advancePercent") ? Number(form.get("advancePercent")) : null,
      advancePaisa: advanceType === "FIXED" && form.get("advanceTaka") ? Math.round(Number(form.get("advanceTaka")) * 100) : null,
      balanceDueTiming: String(form.get("balanceDueTiming") ?? "ON_STOCK_ARRIVAL"),
      description: String(form.get("description") ?? "") || null,
      terms: String(form.get("terms") ?? "") || null,
      allocationPolicy: String(form.get("allocationPolicy") ?? "") || null,
      cancellationPolicy: String(form.get("cancellationPolicy") ?? "") || null,
    };
    await act("save", async () => {
      const response = await fetch(`/api/seller/preorders/products/${productId}`, {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Pre-order settings were not saved.");
      setNotice(payload.message || "Saved.");
      await load();
    });
  }

  async function campaignAction(id: string, action: string, extra?: Record<string, unknown>) {
    await act(action, async () => {
      const response = await fetch(`/api/seller/preorders/${id}/${action}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(extra ?? {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Action failed.");
      setNotice(payload.message || "Updated.");
      await load();
    });
  }

  if (loading) return <section className="rounded-2xl border border-[#EAEAEC] bg-white p-4 text-[12px] text-[#535766]"><LoaderCircle size={14} className="mr-1 inline animate-spin" /> Loading pre-order settings…</section>;
  if (!data) return null;
  const campaign = data.campaign;
  const editable = !campaign || ["PENDING_APPROVAL", "ACTIVE"].includes(campaign.status);

  return (
    <section className="rounded-2xl border border-[#EAEAEC] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#282C3F]"><CalendarClock size={14} className="text-brand-600" /> Pre-order</h2>
          <p className="mt-0.5 text-[11.5px] text-[#535766]">A selling mode on this same listing. You choose the advance; ANAN checks the rules and approval.</p>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${campaign ? (campaign.status === "ACTIVE" ? "bg-emerald-100 text-emerald-700" : campaign.status === "SUSPENDED" || campaign.status === "REJECTED" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800") : "bg-[#F5F5F6] text-[#535766]"}`}>
          {campaign ? label(campaign.status) : "Off"}
        </span>
      </div>

      {error && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">{notice}</p>}

      {campaign && (
        <div className="mt-3 grid gap-2 rounded-xl bg-[#FAFAFB] p-3 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
          <p><span className="block text-[10px] uppercase tracking-wide text-[#94969F]">Reservations</span><b>{campaign.stats.reservations}</b> · {campaign.stats.reservedQuantity} units</p>
          <p><span className="block text-[10px] uppercase tracking-wide text-[#94969F]">Advance collected</span><b>{formatTaka(campaign.stats.advanceCollectedPaisa)}</b></p>
          <p><span className="block text-[10px] uppercase tracking-wide text-[#94969F]">Remaining value</span><b>{formatTaka(campaign.stats.remainingPaisa)}</b></p>
          <p><span className="block text-[10px] uppercase tracking-wide text-[#94969F]">Paid / partial / unpaid</span><b>{campaign.stats.paidCount} / {campaign.stats.partialCount} / {campaign.stats.unpaidCount + campaign.stats.noPaymentCount}</b></p>
        </div>
      )}

      <button type="button" onClick={() => setOpen((value) => !value)} className="mt-3 h-9 rounded-lg border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#535766]">
        {open ? "Hide settings" : campaign ? "Edit settings" : "Enable pre-order"}
      </button>

      {open && editable ? (
        <form onSubmit={save} className="mt-3 grid gap-3 border-t border-[#F5F5F6] pt-3">
          <input type="hidden" name="enabled" value="on" />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-[11px] font-bold text-[#535766]">Pre-order starts<input type="date" name="startAt" defaultValue={dateValue(campaign?.startAt ?? null) || new Date().toISOString().slice(0, 10)} className={inputClass} /></label>
            <label className="text-[11px] font-bold text-[#535766]">Pre-order ends<input type="date" name="endAt" defaultValue={dateValue(campaign?.endAt ?? null)} className={inputClass} /></label>
            <label className="text-[11px] font-bold text-[#535766]">Stock expected<input type="date" name="expectedStockArrival" defaultValue={dateValue(campaign?.expectedStockArrival ?? null)} className={inputClass} /></label>
            <label className="text-[11px] font-bold text-[#535766]">Delivery from<input type="date" name="expectedDeliveryFrom" defaultValue={dateValue(campaign?.expectedDeliveryFrom ?? null)} className={inputClass} /></label>
            <label className="text-[11px] font-bold text-[#535766]">Delivery to<input type="date" name="expectedDeliveryTo" defaultValue={dateValue(campaign?.expectedDeliveryTo ?? null)} className={inputClass} /></label>
            <label className="text-[11px] font-bold text-[#535766]">Target quantity<input name="targetQuantity" inputMode="numeric" defaultValue={campaign?.targetQuantity ?? ""} className={inputClass} /></label>
            <label className="text-[11px] font-bold text-[#535766]">Minimum per order<input name="minQuantity" inputMode="numeric" defaultValue={campaign?.minQuantity ?? ""} className={inputClass} /></label>
            <label className="text-[11px] font-bold text-[#535766]">Maximum per order<input name="maxQuantity" inputMode="numeric" defaultValue={campaign?.maxQuantity ?? ""} className={inputClass} /></label>
            <label className="text-[11px] font-bold text-[#535766]">Balance due
              <select name="balanceDueTiming" defaultValue={campaign?.balanceDueTiming ?? "ON_STOCK_ARRIVAL"} className={inputClass}>
                <option value="ON_STOCK_ARRIVAL">When stock arrives</option>
                <option value="BEFORE_SHIPMENT">Before shipment</option>
                <option value="ON_DELIVERY">On delivery (COD rules apply)</option>
              </select>
            </label>
          </div>

          <fieldset className="rounded-xl border border-[#EAEAEC] p-3">
            <legend className="px-1 text-[11px] font-bold uppercase tracking-wide text-[#94969F]">Advance payment — your decision</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="text-[11px] font-bold text-[#535766]">Advance type
                <select name="advanceType" defaultValue={campaign?.advanceType ?? "NONE"} className={inputClass}>
                  <option value="NONE">No advance (৳0)</option>
                  <option value="PERCENT">Percentage of price</option>
                  <option value="FIXED">Fixed amount per unit</option>
                </select>
              </label>
              <label className="text-[11px] font-bold text-[#535766]">Percent (1–100)<input name="advancePercent" inputMode="numeric" defaultValue={campaign?.advancePercent ?? ""} className={inputClass} /></label>
              <label className="text-[11px] font-bold text-[#535766]">Fixed advance (৳ per unit)<input name="advanceTaka" inputMode="decimal" defaultValue={campaign?.advancePaisa ? String(Number(campaign.advancePaisa) / 100) : ""} className={inputClass} /></label>
            </div>
            <p className="mt-2 text-[10.5px] text-[#94969F]">Example: price {formatTaka(data.product.pricePaisa)} · 50% advance means the customer pays half now and the rest later.</p>
          </fieldset>

          <label className="text-[11px] font-bold text-[#535766]">Pre-order description<textarea name="description" rows={2} defaultValue={campaign?.description ?? ""} className="mt-1 w-full rounded-lg border border-[#D4D5D9] p-2 text-[12.5px]" /></label>
          <label className="text-[11px] font-bold text-[#535766]">Terms &amp; conditions<textarea name="terms" rows={3} defaultValue={campaign?.terms ?? ""} className="mt-1 w-full rounded-lg border border-[#D4D5D9] p-2 text-[12.5px]" /></label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-[11px] font-bold text-[#535766]">Allocation policy<textarea name="allocationPolicy" rows={2} defaultValue={campaign?.allocationPolicy ?? ""} placeholder="First come, first served." className="mt-1 w-full rounded-lg border border-[#D4D5D9] p-2 text-[12.5px]" /></label>
            <label className="text-[11px] font-bold text-[#535766]">Cancellation policy<textarea name="cancellationPolicy" rows={2} defaultValue={campaign?.cancellationPolicy ?? ""} placeholder="Cancel before stock arrives; ANAN Admin handles refunds." className="mt-1 w-full rounded-lg border border-[#D4D5D9] p-2 text-[12.5px]" /></label>
          </div>
          <button type="submit" disabled={busy === "save"} className="inline-flex h-10 w-fit items-center gap-1.5 rounded-lg bg-[#282C3F] px-4 text-[12px] font-bold text-white disabled:opacity-50">
            <PackageCheck size={14} /> {busy === "save" ? "Saving…" : "Save pre-order settings"}
          </button>
        </form>
      ) : null}

      {campaign && !editable ? (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11.5px] text-amber-900">This campaign has moved past planning. Dates and advance are locked for existing customers.</p>
      ) : null}

      {campaign && (
        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#F5F5F6] pt-3">
          {["ACTIVE", "PENDING_APPROVAL"].includes(campaign.status) && (
            <button type="button" onClick={() => void campaignAction(campaign.id, "close")} disabled={!!busy} className="h-9 rounded-lg border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#535766] disabled:opacity-50">Close pre-order</button>
          )}
          {["ACTIVE", "CLOSED"].includes(campaign.status) && (
            <span className="flex items-center gap-1.5">
              <input value={stockQty} onChange={(e) => setStockQty(e.target.value)} inputMode="numeric" placeholder="Units received" className="h-9 w-32 rounded-lg border border-[#D4D5D9] px-2 text-[12px]" />
              <button type="button" onClick={() => void campaignAction(campaign.id, "confirm-stock", { quantity: Number(stockQty) || 0 })} disabled={!!busy || !stockQty} className="h-9 rounded-lg bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Confirm stock</button>
            </span>
          )}
          {campaign.status === "STOCK_ARRIVED" && (
            <button type="button" onClick={() => void campaignAction(campaign.id, "allocate")} disabled={!!busy} className="h-9 rounded-lg bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Allocate stock</button>
          )}
          {campaign.status === "ALLOCATING" && (
            <button type="button" onClick={() => void campaignAction(campaign.id, "start-fulfillment")} disabled={!!busy} className="h-9 rounded-lg bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Start fulfillment</button>
          )}
          <a href="/seller/preorders" className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#535766]"><RotateCcw size={12} /> Manage all pre-orders</a>
        </div>
      )}

      {campaign?.events.length ? (
        <ol className="mt-3 space-y-1 border-t border-[#F5F5F6] pt-3 text-[11px] text-[#535766]">
          {campaign.events.slice(0, 5).map((eventRow) => (
            <li key={eventRow.id}><b>{label(eventRow.action)}</b> · {eventRow.summary} <span className="text-[#94969F]">· {formatDateTime(eventRow.createdAt)}</span></li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
