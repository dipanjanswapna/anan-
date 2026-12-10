"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, LoaderCircle, ShieldCheck } from "lucide-react";
import { formatTaka, formatDateTime } from "@/lib/format";

const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

type Campaign = {
  id: string; status: string; startAt: string; endAt: string | null; expectedStockArrival: string | null;
  advanceType: string; advancePercent: number | null; advancePaisa: string | null; targetQuantity: number | null;
  allocationPolicy: string; cancellationPolicy: string; stockArrivedQty: number | null;
  product: { id: string; nameEn: string; slug: string; status: string; stockOnHand: number };
  seller: { storeName: string; verified: boolean };
  stats: { reservations: number; reservedQuantity: number; paidCount: number; partialCount: number; unpaidCount: number; noPaymentCount: number; advanceCollectedPaisa: string; remainingPaisa: string; cancelled: number };
};

export function AdminPreOrders() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [totals, setTotals] = useState<{ active: number; pending: number; collectedPaisa: string; reservedQuantity: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/preorders", { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load pre-orders.");
    setCampaigns((payload.campaigns ?? []) as Campaign[]);
    setTotals(payload.totals ?? null);
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load pre-orders.")).finally(() => setLoading(false));
  }, [load]);

  async function review(id: string, action: "APPROVE" | "SUSPEND" | "REJECT") {
    setBusy(`${action}-${id}`); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/admin/preorders/${id}/review`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Review failed.");
      setNotice(payload.message || "Campaign updated.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Review failed.");
    } finally {
      setBusy("");
    }
  }

  const visible = statusFilter === "ALL" ? campaigns : campaigns.filter((row) => row.status === statusFilter);
  const statuses = ["ALL", ...new Set(campaigns.map((row) => row.status))];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-[20px] font-extrabold text-[#282C3F]"><CalendarClock size={20} className="text-brand-600" /> Pre-order control</h1>
        <p className="mt-1 text-[12px] text-[#535766]">Every seller campaign, its demand and advance money. Admin approves, suspends or reviews rules — the seller alone sets the advance amount.</p>
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12px] text-emerald-800">{notice}</p>}

      {totals && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Active campaigns", String(totals.active)],
            ["Waiting approval", String(totals.pending)],
            ["Reserved units", String(totals.reservedQuantity)],
            ["Advance collected", formatTaka(totals.collectedPaisa)],
          ].map(([title, value]) => (
            <div key={title} className="rounded-xl border border-[#EAEAEC] bg-white p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#94969F]">{title}</p>
              <p className="mt-1 text-[16px] font-extrabold text-[#282C3F]">{value}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {statuses.map((status) => (
          <button key={status} type="button" onClick={() => setStatusFilter(status)} className={`rounded-full px-3 py-1.5 text-[11.5px] font-semibold ${statusFilter === status ? "bg-brand-600 text-white" : "bg-[#F6F0FB] text-[#5e526d]"}`}>
            {status === "ALL" ? "All" : label(status)}
          </button>
        ))}
      </div>

      {loading && <p className="flex items-center gap-2 text-[12px] text-[#535766]"><LoaderCircle size={14} className="animate-spin" /> Loading campaigns…</p>}

      <div className="space-y-2">
        {visible.map((campaign) => (
          <section key={campaign.id} className="rounded-2xl border border-[#EAEAEC] bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-[13px] font-extrabold text-[#282C3F]">{campaign.product.nameEn}</p>
                <p className="text-[11px] text-[#535766]">
                  {campaign.seller.storeName}{campaign.seller.verified ? " · verified" : " · not verified"} · {label(campaign.status)} ·{" "}
                  {campaign.advanceType === "NONE" ? "No advance" : campaign.advanceType === "PERCENT" ? `${campaign.advancePercent}% advance` : `${formatTaka(campaign.advancePaisa ?? "0")} advance`}
                </p>
                <p className="text-[11px] text-[#94969F]">
                  Starts {formatDateTime(campaign.startAt)}{campaign.endAt ? ` · ends ${formatDateTime(campaign.endAt)}` : ""}{campaign.expectedStockArrival ? ` · stock ${formatDateTime(campaign.expectedStockArrival)}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {campaign.status === "PENDING_APPROVAL" && (
                  <>
                    <button type="button" onClick={() => void review(campaign.id, "APPROVE")} disabled={!!busy} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50"><ShieldCheck size={12} /> Approve</button>
                    <button type="button" onClick={() => void review(campaign.id, "REJECT")} disabled={!!busy} className="h-8 rounded-lg border border-rose-200 px-3 text-[11.5px] font-bold text-rose-700 disabled:opacity-50">Reject</button>
                  </>
                )}
                {!["SUSPENDED", "COMPLETED", "REJECTED"].includes(campaign.status) && (
                  <button type="button" onClick={() => void review(campaign.id, "SUSPEND")} disabled={!!busy} className="h-8 rounded-lg border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#535766] disabled:opacity-50">Suspend</button>
                )}
              </div>
            </div>

            <div className="mt-3 grid gap-2 rounded-xl bg-[#FAFAFB] p-3 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
              <p><span className="block text-[10px] uppercase text-[#94969F]">Reservations</span><b>{campaign.stats.reservations}</b> · {campaign.stats.reservedQuantity} units</p>
              <p><span className="block text-[10px] uppercase text-[#94969F]">Advance collected</span><b>{formatTaka(campaign.stats.advanceCollectedPaisa)}</b></p>
              <p><span className="block text-[10px] uppercase text-[#94969F]">Remaining value</span><b>{formatTaka(campaign.stats.remainingPaisa)}</b></p>
              <p><span className="block text-[10px] uppercase text-[#94969F]">Cancelled</span><b>{campaign.stats.cancelled}</b></p>
            </div>

            <details className="mt-2 text-[11.5px] text-[#535766]">
              <summary className="cursor-pointer font-bold text-brand-700">Campaign policy</summary>
              <p className="mt-1"><b>Allocation:</b> {campaign.allocationPolicy}</p>
              <p><b>Cancellation:</b> {campaign.cancellationPolicy}</p>
              <p className="text-[#94969F]">A change to the advance needs the seller&apos;s consent and new terms for new customers only.</p>
            </details>
          </section>
        ))}
        {!loading && !visible.length && <p className="rounded-xl border border-dashed border-[#D4D5D9] bg-white p-6 text-center text-[12px] text-[#535766]">No campaign in this filter.</p>}
      </div>
    </div>
  );
}
