"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CalendarClock, LoaderCircle, PackageCheck } from "lucide-react";
import { formatTaka, formatDateTime } from "@/lib/format";
import { ContactActions } from "@/components/contact-actions";

const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

type Customer = {
  id: string; reservationCode: string; quantity: number; unitPricePaisa: string; advanceDuePaisa: string; paidPaisa: string;
  outstandingPaisa: string; totalPaisa: string; status: string; paymentStatus: string; createdAt: string;
  refund?: { amountPaisa: string; status: string; reference: string | null } | null;
  customer: { name: string; phone: string | null };
};
type Campaign = {
  id: string; status: string; startAt: string; endAt: string | null; expectedStockArrival: string | null;
  expectedDeliveryFrom: string | null; expectedDeliveryTo: string | null; targetQuantity: number | null;
  advanceType: string; advancePercent: number | null; advancePaisa: string | null;
  stockArrivedQty: number | null; priceSnapshotPaisa: string;
  product: { id: string; nameEn: string; slug: string; status: string };
  stats: { reservations: number; reservedQuantity: number; paidCount: number; partialCount: number; unpaidCount: number; noPaymentCount: number; advanceCollectedPaisa: string; remainingPaisa: string; cancelled: number };
  customers: Customer[];
};

export function SellerPreOrders() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [verified, setVerified] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [stockQty, setStockQty] = useState<Record<string, string>>({});
  const [dateOpen, setDateOpen] = useState("");
  const [dateForm, setDateForm] = useState<{ startAt: string; endAt: string; reason: string }>({ startAt: "", endAt: "", reason: "" });

  const load = useCallback(async () => {
    const response = await fetch("/api/seller/preorders", { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load pre-orders.");
    setCampaigns((payload.campaigns ?? []) as Campaign[]);
    setVerified(payload.sellerVerified !== false);
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load pre-orders.")).finally(() => setLoading(false));
  }, [load]);

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key); setError(""); setNotice("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Action failed."); } finally { setBusy(""); }
  }

  async function campaignAction(id: string, action: string, extra?: Record<string, unknown>) {
    await act(`${action}-${id}`, async () => {
      const response = await fetch(`/api/seller/preorders/${id}/${action}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(extra ?? {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Action failed.");
      setNotice(payload.message || "Updated.");
      await load();
    });
  }

  async function recordPayment(reservationId: string, campaignId: string) {
    const taka = Number(amounts[reservationId] ?? 0);
    if (!taka || taka <= 0) { setError("Enter the amount you received, in taka."); return; }
    await act(`pay-${reservationId}`, async () => {
      const response = await fetch(`/api/seller/preorders/reservations/${reservationId}/payment`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountPaisa: Math.round(taka * 100), method: "MANUAL_MFS" }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Payment was not recorded.");
      setNotice(payload.message || "Advance recorded.");
      setAmounts((current) => ({ ...current, [reservationId]: "" }));
      await load();
      void campaignId;
    });
  }

  async function fulfilReservation(reservationId: string) {
    await act(`fulfil-${reservationId}`, async () => {
      const response = await fetch(`/api/seller/preorders/reservations/${reservationId}/fulfil`, { method: "POST" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Reservation was not updated.");
      setNotice(payload.message || "Reservation fulfilled.");
      await load();
    });
  }

  async function requestDateChange(campaignId: string) {
    if (!dateForm.reason.trim()) { setError("Say why the dates must change."); return; }
    await act(`date-${campaignId}`, async () => {
      const response = await fetch(`/api/seller/preorders/${campaignId}/date-change`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          proposedStartAt: new Date(`${dateForm.startAt}T09:00:00`).toISOString(),
          proposedEndAt: dateForm.endAt ? new Date(`${dateForm.endAt}T23:59:59`).toISOString() : null,
          reason: dateForm.reason,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The date change was not sent.");
      setNotice(payload.message || "Date change sent to Admin.");
      setDateOpen("");
      setDateForm({ startAt: "", endAt: "", reason: "" });
      await load();
    });
  }

  async function cancelReservation(reservationId: string) {
    await act(`cancel-${reservationId}`, async () => {
      const response = await fetch(`/api/seller/preorders/reservations/${reservationId}/cancel`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Cancelled by seller" }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Reservation was not cancelled.");
      setNotice(payload.message || "Reservation cancelled.");
      await load();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-extrabold text-[#282C3F]">Pre-orders</h1>
          <p className="mt-1 text-[12px] text-[#535766]">Every campaign on your listings: reservations, advance money, stock arrival and allocation.</p>
        </div>
        <Link href="/seller/products" className="inline-flex h-9 items-center rounded-lg border border-[#D4D5D9] px-3 text-[11.5px] font-bold text-[#282C3F]">Open products</Link>
      </div>

      {!verified && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-900">
          Your store is not verified yet. A new pre-order waits for ANAN Admin approval before customers can reserve.
        </p>
      )}
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12px] text-emerald-800">{notice}</p>}
      {loading && <p className="flex items-center gap-2 text-[12px] text-[#535766]"><LoaderCircle size={14} className="animate-spin" /> Loading campaigns…</p>}
      {!loading && !campaigns.length && (
        <div className="rounded-2xl border border-dashed border-[#D4D5D9] bg-white p-8 text-center">
          <CalendarClock size={26} className="mx-auto text-[#BFC0C6]" />
          <p className="mt-2 text-[13px] font-bold text-[#282C3F]">No pre-order campaign yet</p>
          <p className="mt-1 text-[12px] text-[#535766]">Open any product, then turn on Pre-order in the product page to set dates and your advance.</p>
        </div>
      )}

      {campaigns.map((campaign) => (
        <section key={campaign.id} className="rounded-2xl border border-[#EAEAEC] bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[13px] font-extrabold text-[#282C3F]">{campaign.product.nameEn}</p>
              <p className="text-[11px] text-[#535766]">
                {label(campaign.status)} · {campaign.advanceType === "NONE" ? "No advance" : campaign.advanceType === "PERCENT" ? `${campaign.advancePercent}% advance` : `${formatTaka(campaign.advancePaisa ?? "0")} advance`}
                {campaign.expectedStockArrival ? ` · stock expected ${formatDateTime(campaign.expectedStockArrival)}` : ""}
              </p>
            </div>
            <Link href={`/seller/products/${campaign.product.id}`} className="text-[11px] font-bold text-brand-700 underline">Edit settings</Link>
          </div>

          <div className="mt-3 grid gap-2 rounded-xl bg-[#FAFAFB] p-3 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
            <p><span className="block text-[10px] uppercase text-[#94969F]">Reservations</span><b>{campaign.stats.reservations}</b> · {campaign.stats.reservedQuantity} units</p>
            <p><span className="block text-[10px] uppercase text-[#94969F]">Advance collected</span><b>{formatTaka(campaign.stats.advanceCollectedPaisa)}</b></p>
            <p><span className="block text-[10px] uppercase text-[#94969F]">Remaining value</span><b>{formatTaka(campaign.stats.remainingPaisa)}</b></p>
            <p><span className="block text-[10px] uppercase text-[#94969F]">Target</span><b>{campaign.stats.reservedQuantity}{campaign.targetQuantity ? ` / ${campaign.targetQuantity}` : ""}</b> units</p>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {["ACTIVE", "PENDING_APPROVAL"].includes(campaign.status) && (
              <button type="button" onClick={() => void campaignAction(campaign.id, "close")} disabled={!!busy} className="h-9 rounded-lg border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#535766] disabled:opacity-50">Close</button>
            )}
            {["ACTIVE", "CLOSED"].includes(campaign.status) && (
              <span className="flex items-center gap-1.5">
                <input value={stockQty[campaign.id] ?? ""} onChange={(e) => setStockQty((current) => ({ ...current, [campaign.id]: e.target.value }))} placeholder="Units received" inputMode="numeric" className="h-9 w-32 rounded-lg border border-[#D4D5D9] px-2 text-[12px]" />
                <button type="button" onClick={() => void campaignAction(campaign.id, "confirm-stock", { quantity: Number(stockQty[campaign.id]) || 0 })} disabled={!!busy} className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50"><PackageCheck size={13} /> Confirm stock</button>
              </span>
            )}
            {campaign.status === "STOCK_ARRIVED" && (
              <button type="button" onClick={() => void campaignAction(campaign.id, "allocate")} disabled={!!busy} className="h-9 rounded-lg bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Allocate {campaign.stockArrivedQty ?? 0} units</button>
            )}
            {campaign.status === "ALLOCATING" && (
              <button type="button" onClick={() => void campaignAction(campaign.id, "start-fulfillment")} disabled={!!busy} className="h-9 rounded-lg bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Start fulfillment</button>
            )}
            {campaign.status === "FULFILLING" && (
              <button type="button" onClick={() => void campaignAction(campaign.id, "complete")} disabled={!!busy} className="h-9 rounded-lg bg-[#03A685] px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Complete &amp; return to regular sale</button>
            )}
            {["CLOSED", "STOCK_ARRIVED"].includes(campaign.status) && (
              <button type="button" onClick={() => setDateOpen(dateOpen === campaign.id ? "" : campaign.id)} className="h-9 rounded-lg border border-[#D4D5D9] px-3 text-[11.5px] font-bold text-[#282C3F]">Request date change</button>
            )}
          </div>

          {dateOpen === campaign.id && (
            <div className="mt-2 grid gap-2 rounded-xl border border-[#EAEAEC] bg-[#FAFAFB] p-3 sm:grid-cols-[auto_auto_1fr_auto]">
              <label className="text-[10px] font-bold uppercase text-[#94969F]">New start
                <input type="date" value={dateForm.startAt} onChange={(e) => setDateForm((c) => ({ ...c, startAt: e.target.value }))} className="mt-1 block h-9 rounded-lg border border-[#D4D5D9] px-2 text-[12px] text-[#282C3F]" />
              </label>
              <label className="text-[10px] font-bold uppercase text-[#94969F]">New end
                <input type="date" value={dateForm.endAt} onChange={(e) => setDateForm((c) => ({ ...c, endAt: e.target.value }))} className="mt-1 block h-9 rounded-lg border border-[#D4D5D9] px-2 text-[12px] text-[#282C3F]" />
              </label>
              <label className="text-[10px] font-bold uppercase text-[#94969F]">Reason for Admin
                <input value={dateForm.reason} onChange={(e) => setDateForm((c) => ({ ...c, reason: e.target.value }))} placeholder="e.g. supplier delayed the shipment" className="mt-1 block h-9 w-full rounded-lg border border-[#D4D5D9] px-2 text-[12px] text-[#282C3F]" />
              </label>
              <button type="button" onClick={() => void requestDateChange(campaign.id)} disabled={!!busy} className="mt-4 h-9 rounded-lg bg-[#282C3F] px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Send request</button>
            </div>
          )}

          {campaign.customers.length ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[12px]">
                <thead><tr className="text-[10px] uppercase text-[#94969F]"><th className="py-1.5 pr-2">Customer</th><th className="pr-2">Qty</th><th className="pr-2">Advance</th><th className="pr-2">Paid</th><th className="pr-2">Outstanding</th><th className="pr-2">Status</th><th>Record advance</th></tr></thead>
                <tbody>
                  {campaign.customers.map((row) => (
                    <tr key={row.id} className="border-t border-[#F5F5F6]">
                      <td className="py-2 pr-2">
                        <b>{row.customer.name}</b>
                        <span className="block text-[10.5px] text-[#94969F]">{row.customer.phone ?? "—"} · {row.reservationCode}</span>
                        <span className="mt-1 block"><ContactActions phone={row.customer.phone} name={row.customer.name} orderRef={row.reservationCode} size="xs" /></span>
                      </td>
                      <td className="pr-2">{row.quantity}</td>
                      <td className="pr-2">{formatTaka(row.advanceDuePaisa)}</td>
                      <td className="pr-2">{formatTaka(row.paidPaisa)}</td>
                      <td className="pr-2">{formatTaka(row.outstandingPaisa)}</td>
                      <td className="pr-2">
                        {label(row.status)} · {label(row.paymentStatus)}
                        {row.refund ? <span className="block text-[10.5px] text-amber-700">Refund {label(row.refund.status)} · {formatTaka(row.refund.amountPaisa)}</span> : null}
                      </td>
                      <td>
                        {!["CANCELLED", "EXPIRED", "FULFILLED"].includes(row.status) ? (
                          <span className="flex items-center gap-1">
                            <input value={amounts[row.id] ?? ""} onChange={(e) => setAmounts((current) => ({ ...current, [row.id]: e.target.value }))} inputMode="decimal" placeholder="৳" className="h-8 w-20 rounded-lg border border-[#D4D5D9] px-2 text-[11.5px]" />
                            <button type="button" onClick={() => void recordPayment(row.id, campaign.id)} disabled={busy === `pay-${row.id}`} className="h-8 rounded-lg bg-[#282C3F] px-2 text-[11px] font-bold text-white disabled:opacity-50">Record</button>
                            <button type="button" onClick={() => void cancelReservation(row.id)} disabled={!!busy} className="h-8 rounded-lg border border-rose-200 px-2 text-[11px] font-bold text-rose-700 disabled:opacity-50">Cancel</button>
                          </span>
                        ) : row.status === "ALLOCATED" ? (
                          <button type="button" onClick={() => void fulfilReservation(row.id)} disabled={!!busy} className="h-8 rounded-lg bg-[#03A685] px-2 text-[11px] font-bold text-white disabled:opacity-50">Mark fulfilled</button>
                        ) : <span className="text-[#94969F]">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="mt-2 text-[11.5px] text-[#94969F]">No reservations yet.</p>}
        </section>
      ))}
    </div>
  );
}
