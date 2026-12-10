"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, LoaderCircle, RefreshCcw, ShieldCheck } from "lucide-react";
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
type ChangeRequest = {
  id: string; status: string; proposedStartAt: string; proposedEndAt: string | null; reason: string;
  reviewNote: string | null; createdAt: string;
  campaign: { id: string; status: string; startAt: string; endAt: string | null; product: { nameEn: string }; seller: { storeName: string } };
};
type Refund = {
  id: string; amountPaisa: string; status: string; reason: string | null; reference: string | null; createdAt: string;
  gatewayEligible?: boolean;
  customer: { name: string | null; phone: string | null };
  reservation: { reservationCode: string; quantity: number };
  campaign: { product: { nameEn: string }; seller: { storeName: string } };
};
type Totals = { active: number; pending: number; collectedPaisa: string; reservedQuantity: number; refundsPending?: number; changeRequestsPending?: number };

const tone = (status: string) =>
  status === "PAID" ? "bg-emerald-50 text-emerald-700" : status === "REJECTED" ? "bg-rose-50 text-rose-700" : status === "REQUESTED" || status === "PENDING" ? "bg-amber-50 text-amber-800" : "bg-[#F5F5F6] text-[#535766]";

export function AdminPreOrders() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [refundTotals, setRefundTotals] = useState<{ requested: number; requestedPaisa: string; paidPaisa: string } | null>(null);
  const [tab, setTab] = useState<"campaigns" | "dates" | "refunds">("campaigns");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [references, setReferences] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const [campaignResponse, requestResponse, refundResponse] = await Promise.all([
      fetch("/api/admin/preorders", { cache: "no-store" }),
      fetch("/api/admin/preorders/change-requests", { cache: "no-store" }),
      fetch("/api/admin/preorders/refunds", { cache: "no-store" }),
    ]);
    const campaignPayload = await campaignResponse.json().catch(() => ({}));
    if (!campaignResponse.ok) throw new Error(campaignPayload.message || "Unable to load pre-orders.");
    setCampaigns((campaignPayload.campaigns ?? []) as Campaign[]);
    setTotals(campaignPayload.totals ?? null);
    if (requestResponse.ok) {
      const payload = await requestResponse.json().catch(() => ({}));
      setRequests((payload.requests ?? []) as ChangeRequest[]);
    }
    if (refundResponse.ok) {
      const payload = await refundResponse.json().catch(() => ({}));
      setRefunds((payload.refunds ?? []) as Refund[]);
      setRefundTotals(payload.totals ?? null);
    }
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load pre-orders.")).finally(() => setLoading(false));
  }, [load]);

  async function send(path: string, method: "PATCH" | "POST", body: unknown, key: string, success: string) {
    setBusy(key); setError(""); setNotice("");
    try {
      const response = await fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The action failed.");
      setNotice(payload.message || success);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The action failed.");
    } finally {
      setBusy("");
    }
  }

  const review = (id: string, action: "APPROVE" | "SUSPEND" | "REJECT") =>
    send(`/api/admin/preorders/${id}/review`, "PATCH", { action }, `${action}-${id}`, "Campaign updated.");

  const visible = statusFilter === "ALL" ? campaigns : campaigns.filter((row) => row.status === statusFilter);
  const statuses = ["ALL", ...new Set(campaigns.map((row) => row.status))];
  const pendingRequests = requests.filter((row) => row.status === "PENDING");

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
        {([
          ["campaigns", `Campaigns (${campaigns.length})`],
          ["dates", `Date requests (${pendingRequests.length})`],
          ["refunds", `Refunds (${refundTotals?.requested ?? 0})`],
        ] as const).map(([value, text]) => (
          <button key={value} type="button" onClick={() => setTab(value)} className={`rounded-full px-3 py-1.5 text-[11.5px] font-semibold ${tab === value ? "bg-brand-600 text-white" : "bg-[#F6F0FB] text-[#5e526d]"}`}>
            {text}
          </button>
        ))}
      </div>

      {loading && <p className="flex items-center gap-2 text-[12px] text-[#535766]"><LoaderCircle size={14} className="animate-spin" /> Loading…</p>}

      {tab === "campaigns" && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {statuses.map((status) => (
              <button key={status} type="button" onClick={() => setStatusFilter(status)} className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusFilter === status ? "border-[#282C3F] text-[#282C3F]" : "border-[#EAEAEC] text-[#94969F]"}`}>
                {status === "ALL" ? "All" : label(status)}
              </button>
            ))}
          </div>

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
        </>
      )}

      {tab === "dates" && (
        <div className="space-y-2">
          {pendingRequests.length === 0 && <p className="rounded-xl border border-dashed border-[#D4D5D9] bg-white p-6 text-center text-[12px] text-[#535766]">No date change is waiting for review.</p>}
          {requests.map((request) => (
            <section key={request.id} className="rounded-2xl border border-[#EAEAEC] bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[13px] font-extrabold text-[#282C3F]">{request.campaign.product.nameEn}</p>
                  <p className="text-[11px] text-[#535766]">{request.campaign.seller.storeName} · campaign {label(request.campaign.status)} · sent {formatDateTime(request.createdAt)}</p>
                  <p className="mt-1 text-[11.5px] text-[#282C3F]">
                    Current: {formatDateTime(request.campaign.startAt)} → {request.campaign.endAt ? formatDateTime(request.campaign.endAt) : "open"}
                  </p>
                  <p className="text-[11.5px] text-brand-700">
                    Proposed: {formatDateTime(request.proposedStartAt)} → {request.proposedEndAt ? formatDateTime(request.proposedEndAt) : "open"}
                  </p>
                  <p className="mt-1 text-[11.5px] text-[#535766]">Reason: {request.reason}</p>
                  {request.reviewNote ? <p className="text-[11px] text-[#94969F]">Note: {request.reviewNote}</p> : null}
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${tone(request.status)}`}>{label(request.status)}</span>
              </div>
              {request.status === "PENDING" && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input value={notes[request.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Note to the seller (optional)" className="h-8 min-w-[220px] flex-1 rounded-lg border border-[#D4D5D9] px-2 text-[11.5px]" />
                  <button type="button" onClick={() => void send(`/api/admin/preorders/change-requests/${request.id}`, "PATCH", { action: "APPROVE", note: notes[request.id] }, `approve-${request.id}`, "Dates applied.")} disabled={!!busy} className="h-8 rounded-lg bg-emerald-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Approve dates</button>
                  <button type="button" onClick={() => void send(`/api/admin/preorders/change-requests/${request.id}`, "PATCH", { action: "REJECT", note: notes[request.id] }, `reject-${request.id}`, "Date change rejected.")} disabled={!!busy} className="h-8 rounded-lg border border-rose-200 px-3 text-[11.5px] font-bold text-rose-700 disabled:opacity-50">Reject</button>
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {tab === "refunds" && (
        <div className="space-y-2">
          {refundTotals && (
            <div className="grid gap-2 sm:grid-cols-3">
              {[
                ["Waiting", String(refundTotals.requested)],
                ["To refund", formatTaka(refundTotals.requestedPaisa)],
                ["Refunded", formatTaka(refundTotals.paidPaisa)],
              ].map(([title, value]) => (
                <div key={title} className="rounded-xl border border-[#EAEAEC] bg-white p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-[#94969F]">{title}</p>
                  <p className="mt-1 text-[16px] font-extrabold text-[#282C3F]">{value}</p>
                </div>
              ))}
            </div>
          )}
          {refunds.length === 0 && <p className="rounded-xl border border-dashed border-[#D4D5D9] bg-white p-6 text-center text-[12px] text-[#535766]">No advance refund is open.</p>}
          {refunds.map((refund) => (
            <section key={refund.id} className="rounded-2xl border border-[#EAEAEC] bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[13px] font-extrabold text-[#282C3F]">{formatTaka(refund.amountPaisa)} · {refund.campaign.product.nameEn}</p>
                  <p className="text-[11px] text-[#535766]">{refund.campaign.seller.storeName} · {refund.customer.name ?? "ANAN customer"}{refund.customer.phone ? ` · ${refund.customer.phone}` : ""} · {refund.reservation.reservationCode} ({refund.reservation.quantity} units)</p>
                  <p className="text-[11px] text-[#94969F]">{refund.reason ?? "Advance refund"} · opened {formatDateTime(refund.createdAt)}</p>
                  {refund.reference ? <p className="text-[11px] text-[#535766]">Reference: {refund.reference}</p> : null}
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${tone(refund.status)}`}>{label(refund.status)}</span>
              </div>
              {!["PAID", "REJECTED"].includes(refund.status) && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input value={references[refund.id] ?? ""} onChange={(event) => setReferences((current) => ({ ...current, [refund.id]: event.target.value }))} placeholder="bKash / bank reference" className="h-8 min-w-[200px] flex-1 rounded-lg border border-[#D4D5D9] px-2 text-[11.5px]" />
                  {refund.status === "REQUESTED" && (
                    <button type="button" onClick={() => void send(`/api/admin/preorders/refunds/${refund.id}`, "PATCH", { action: "APPROVE" }, `ra-${refund.id}`, "Refund approved.")} disabled={!!busy} className="h-8 rounded-lg border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#535766] disabled:opacity-50">Approve</button>
                  )}
                  {refund.gatewayEligible ? (
                    <button type="button" onClick={() => void send(`/api/admin/preorders/refunds/${refund.id}/gateway-refund`, "POST", {}, `rg-${refund.id}`, "Refund sent to the gateway.")} disabled={!!busy} className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#BFE7D6] bg-[#F5FBF7] px-3 text-[11.5px] font-bold text-[#2E7D5B] disabled:opacity-50">Refund via gateway</button>
                  ) : null}
                  <button type="button" onClick={() => void send(`/api/admin/preorders/refunds/${refund.id}`, "PATCH", { action: "PAID", reference: references[refund.id] }, `rp-${refund.id}`, "Refund marked paid.")} disabled={!!busy} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50"><RefreshCcw size={12} /> Mark paid</button>
                  <button type="button" onClick={() => void send(`/api/admin/preorders/refunds/${refund.id}`, "PATCH", { action: "REJECT" }, `rr-${refund.id}`, "Refund rejected.")} disabled={!!busy} className="h-8 rounded-lg border border-rose-200 px-3 text-[11.5px] font-bold text-rose-700 disabled:opacity-50">Reject</button>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
