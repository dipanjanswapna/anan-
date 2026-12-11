"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/toast";
import {
  BadgeCheck, Ban, Banknote, Check, CircleAlert, LoaderCircle, Search, Wallet,
} from "lucide-react";
import { formatDate, formatDateTime, formatTaka, prettyStatus } from "@/lib/format";

type Payout = {
  id: string; status: string; amountPaisa: string; method: string; accountReference: string;
  note: string | null; rejectionReason: string | null; requestedAt: string; reviewedAt: string | null;
  paidAt: string | null; payoutReference: string | null;
  seller: { id: string; storeName: string; storeSlug: string; commissionRateBps: number; user: { email: string | null; name: string | null } };
  _count: { entries: number };
};
type Payload = {
  payouts: Payout[];
  pagination: { page: number; limit: number; total: number; pages: number };
  summary: Record<string, { count: number; amountPaisa: string }>;
};
type Revenue = {
  totals: {
    grossSalesPaisa: string; commissionPaisa: string; refundsPaisa: string; adjustmentsPaisa: string;
    netSellerEarningsPaisa: string; paidOutPaisa: string; openPayoutsPaisa: string;
  };
  monthly: { month: string; grossPaisa: string; commissionPaisa: string; refundsPaisa: string }[];
  topSellers: { sellerId: string; storeName: string; storeSlug: string; commissionRateBps: number; commissionPaisa: string }[];
};
const STATUSES = ["", "REQUESTED", "APPROVED", "PAID", "REJECTED"] as const;

export function AdminSettlements() {
  const [data, setData] = useState<Payload | null>(null);
  const [revenue, setRevenue] = useState<Revenue | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
    const [note, setNote] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [payoutReference, setPayoutReference] = useState("");

  const selected = data?.payouts.find((row) => row.id === selectedId) ?? null;

  async function load(nextStatus = status) {
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams();
      if (search.trim()) query.set("search", search.trim());
      if (nextStatus) query.set("status", nextStatus);
      const [response, revenueResponse] = await Promise.all([
        fetch(`/api/admin/settlements?${query.toString()}`, { cache: "no-store" }),
        fetch("/api/admin/settlements/revenue", { cache: "no-store" }),
      ]);
      if (response.status === 401) { window.location.assign("/admin/login"); return; }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to load settlements.");
      setData(payload as Payload);
      if (revenueResponse.ok) setRevenue((await revenueResponse.json()) as Revenue);
      if (!selectedId && payload.payouts?.length) setSelectedId(payload.payouts[0].id);
      if (selectedId && !payload.payouts?.some((row: Payout) => row.id === selectedId)) setSelectedId("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load settlements.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function act(action: "APPROVE" | "REJECT" | "PAID") {
    if (!selected) return;
    setBusy(action); setError(""); try {
      const response = await fetch(`/api/admin/settlements/${selected.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, note, ...(action === "REJECT" ? { rejectionReason } : {}), ...(action === "PAID" ? { payoutReference } : {}) }),
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to update the payout.");
      toast(payload.message || "Payout updated.");
      setRejectionReason(""); setPayoutReference("");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update the payout.");
    } finally { setBusy(""); }
  }

  return (
    <div className="space-y-5">
      <section>
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#FF3F6C]">Finance operations</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#282C3F]">Seller settlements</h1>
        <p className="mt-1 text-xs text-[#94969F]">Review payout requests, verify the account, and record external transfers. ANAN does not move money automatically.</p>
      </section>

      {error ? <div className="flex items-start gap-2 rounded-[4px] border border-red-200 bg-red-50 p-3 text-xs text-red-700"><CircleAlert size={15} className="mt-0.5 shrink-0" /> {error}</div> : null}
      

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Platform commission", revenue?.totals.commissionPaisa ?? "0", "Charged on delivered orders"],
          ["Gross merchandise value", revenue?.totals.grossSalesPaisa ?? "0", "Delivered seller subtotal"],
          ["Refund adjustments", revenue?.totals.refundsPaisa ?? "0", "Net seller share reversed"],
          ["Paid out", revenue?.totals.paidOutPaisa ?? "0", `${formatTaka(revenue?.totals.openPayoutsPaisa ?? "0")} open`],
        ].map(([label, value, help]) => (
          <div key={String(label)} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#94969F]">{String(label)}</p>
            <p className="mt-1.5 text-xl font-extrabold text-[#282C3F]">{formatTaka(String(value))}</p>
            <p className="text-[10px] text-[#94969F]">{String(help)}</p>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["REQUESTED", "APPROVED", "PAID", "REJECTED"] as const).map((key) => (
          <div key={key} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#94969F]">{prettyStatus(key)}</p>
            <p className="mt-1.5 text-xl font-extrabold text-[#282C3F]">{formatTaka(data?.summary[key]?.amountPaisa ?? "0")}</p>
            <p className="text-[10px] text-[#94969F]">{data?.summary[key]?.count ?? 0} request(s)</p>
          </div>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-[#EAEAEC] p-3">
            <div className="relative min-w-[180px] flex-1">
              <Search size={14} className="absolute left-2.5 top-2.5 text-[#94969F]" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Store, slug, account or reference" className="w-full rounded-[4px] border border-[#EAEAEC] py-2 pl-8 pr-2 text-xs outline-none focus:border-[#FF3F6C]" />
            </div>
            <select value={status} onChange={(event) => { setStatus(event.target.value); void load(event.target.value); }} className="rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs">
              {STATUSES.map((value) => <option key={value || "ALL"} value={value}>{value ? prettyStatus(value) : "All statuses"}</option>)}
            </select>
            <button type="button" onClick={() => void load()} className="rounded-[4px] bg-[#282C3F] px-3 py-2 text-xs font-bold text-white">Filter</button>
          </div>
          {loading && !data ? <div className="flex items-center gap-2 p-8 text-xs text-[#94969F]"><LoaderCircle size={16} className="animate-spin" /> Loading settlements…</div> : null}
          {!loading && !data?.payouts.length ? <p className="p-8 text-xs text-[#94969F]">No payout requests match this filter.</p> : null}
          <div className="divide-y divide-[#EAEAEC]">
            {data?.payouts.map((row) => (
              <button key={row.id} type="button" onClick={() => { setSelectedId(row.id); setError(""); }} className={`block w-full p-3 text-left transition ${selectedId === row.id ? "bg-[#FFF5F7]" : "hover:bg-[#FAFAFB]"}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#282C3F]">{row.seller.storeName}</p>
                    <p className="mt-0.5 text-[10px] text-[#94969F]">{prettyStatus(row.method)} · {row.accountReference} · {row._count.entries} ledger entries</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-extrabold text-[#282C3F]">{formatTaka(row.amountPaisa)}</p>
                    <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${row.status === "REQUESTED" ? "bg-amber-50 text-amber-700" : row.status === "APPROVED" ? "bg-blue-50 text-blue-700" : row.status === "PAID" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{prettyStatus(row.status)}</span>
                  </div>
                </div>
                <p className="mt-1 text-[10px] text-[#94969F]">Requested {formatDate(row.requestedAt)}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          {!selected ? <p className="text-xs text-[#94969F]">Select a payout request to review it.</p> : (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="grid h-8 w-8 place-items-center rounded-[4px] bg-[#FFF0F4] text-[#FF3F6C]"><Wallet size={15} /></span>
                  <div>
                    <p className="text-sm font-extrabold text-[#282C3F]">{formatTaka(selected.amountPaisa)}</p>
                    <p className="text-[10px] text-[#94969F]">{prettyStatus(selected.status)} payout</p>
                  </div>
                </div>
                <dl className="mt-3 grid gap-1.5 text-xs">
                  <div className="flex justify-between"><dt className="text-[#94969F]">Store</dt><dd className="font-bold text-[#282C3F]">{selected.seller.storeName}</dd></div>
                  <div className="flex justify-between"><dt className="text-[#94969F]">Store commission (current)</dt><dd className="font-bold text-[#282C3F]">{(selected.seller.commissionRateBps / 100).toFixed(2)}%</dd></div>
                  <p className="text-[10px] leading-4 text-[#94969F]">Each delivered order keeps the rate saved when it was placed, so a later change does not rewrite past payouts.</p>
                  <div className="flex justify-between"><dt className="text-[#94969F]">Method</dt><dd className="font-bold text-[#282C3F]">{prettyStatus(selected.method)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-[#94969F]">Account</dt><dd className="text-right font-mono text-[11px] font-bold text-[#282C3F]">{selected.accountReference}</dd></div>
                  <div className="flex justify-between"><dt className="text-[#94969F]">Requested</dt><dd className="text-[#535766]">{formatDateTime(selected.requestedAt)}</dd></div>
                  {selected.payoutReference ? <div className="flex justify-between gap-3"><dt className="text-[#94969F]">Transfer ref</dt><dd className="text-right font-mono text-[11px] text-[#535766]">{selected.payoutReference}</dd></div> : null}
                  {selected.rejectionReason ? <div className="rounded-[4px] bg-red-50 p-2 text-[11px] text-red-700">{selected.rejectionReason}</div> : null}
                </dl>
              </div>

              <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">Internal note
                <input value={note} onChange={(event) => setNote(event.target.value)} className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs font-normal text-[#282C3F]" />
              </label>

              {selected.status === "REQUESTED" ? (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => void act("APPROVE")} disabled={busy !== ""} className="inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-[#282C3F] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Check size={13} /> Approve</button>
                  <button type="button" onClick={() => void act("REJECT")} disabled={busy !== "" || rejectionReason.trim().length < 4} className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50"><Ban size={13} /> Reject</button>
                </div>
              ) : null}

              {selected.status === "REQUESTED" ? (
                <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">Rejection reason (required to reject)
                  <input value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs font-normal text-[#282C3F]" />
                </label>
              ) : null}

              {selected.status === "APPROVED" ? (
                <div className="space-y-2 border-t border-[#EAEAEC] pt-3">
                  <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">External transfer reference
                    <input value={payoutReference} onChange={(event) => setPayoutReference(event.target.value)} placeholder="bKash trxID or bank reference" className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs font-normal text-[#282C3F]" />
                  </label>
                  <button type="button" onClick={() => void act("PAID")} disabled={busy !== "" || payoutReference.trim().length < 4} className="inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Banknote size={13} /> Mark as paid</button>
                  <button type="button" onClick={() => void act("REJECT")} disabled={busy !== "" || rejectionReason.trim().length < 4} className="inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50"><Ban size={13} /> Reject and release hold</button>
                  <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">Rejection reason (required to reject)
                    <input value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs font-normal text-[#282C3F]" />
                  </label>
                </div>
              ) : null}

              {selected.status === "PAID" ? (
                <p className="flex items-center gap-1.5 rounded-[4px] border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-800"><BadgeCheck size={13} /> Transfer recorded. No further action.</p>
              ) : null}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
