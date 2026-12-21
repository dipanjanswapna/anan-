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
type BusinessAnalytics = {
  range: { from: string; to: string };
  totals: { orders: number; deliveredOrders: number; grossSalesPaisa: string; commissionPaisa: string; refundsPaisa: string; adjustmentsPaisa: string; netSellerEarningsPaisa: string };
  ordersByStatus: Record<string, { count: number; grossPaisa: string }>;
  monthly: { month: string; grossPaisa: string; commissionPaisa: string; refundsPaisa: string }[];
  topSellers: { sellerId: string; storeName: string; storeSlug: string; commissionPaisa: string }[];
};

export function AdminSettlements() {
  const [data, setData] = useState<Payload | null>(null);
  const [revenue, setRevenue] = useState<Revenue | null>(null);
  const [business, setBusiness] = useState<BusinessAnalytics | null>(null);
  const [bizFrom, setBizFrom] = useState(() => new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  const [bizTo, setBizTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [bizBusy, setBizBusy] = useState(false);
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

  async function loadBusiness() {
    setBizBusy(true);
    try {
      const query = new URLSearchParams();
      if (bizFrom) query.set("from", bizFrom);
      if (bizTo) query.set("to", bizTo);
      const response = await fetch(`/api/admin/settlements/business-analytics?${query.toString()}`, { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/admin/login"); return; }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to load the business report.");
      setBusiness(payload as BusinessAnalytics);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load the business report.");
    } finally { setBizBusy(false); }
  }

  useEffect(() => { void loadBusiness(); }, []);

  async function getStepUpToken(): Promise<string | null> {
    const secret = window.prompt("Re-enter your admin password, or a current two-factor / recovery code if you sign in with Google:");
    if (!secret) return null;
    try {
      const response = await fetch("/api/auth/admin/step-up", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: secret, code: secret }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || typeof payload.stepUpToken !== "string") { setError(payload.message || "Step-up authentication failed."); return null; }
      return payload.stepUpToken;
    } catch { setError("Step-up authentication service unavailable."); return null; }
  }
  async function act(action: "APPROVE" | "REJECT" | "PAID") {
    if (!selected) return;
    const stepUpToken = await getStepUpToken();
    if (!stepUpToken) return;
    setBusy(action); setError(""); try {
      const response = await fetch(`/api/admin/settlements/${selected.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-admin-step-up": stepUpToken },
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
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#C21847]">Finance operations</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#282C3F]">Seller settlements</h1>
        <p className="mt-1 text-xs text-[#5F636E]">Review payout requests, verify the account, and record external transfers. ANAN does not move money automatically.</p>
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
            <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#5F636E]">{String(label)}</p>
            <p className="mt-1.5 text-xl font-extrabold text-[#282C3F]">{formatTaka(String(value))}</p>
            <p className="text-[10px] text-[#5F636E]">{String(help)}</p>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["REQUESTED", "APPROVED", "PAID", "REJECTED"] as const).map((key) => (
          <div key={key} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#5F636E]">{prettyStatus(key)}</p>
            <p className="mt-1.5 text-xl font-extrabold text-[#282C3F]">{formatTaka(data?.summary[key]?.amountPaisa ?? "0")}</p>
            <p className="text-[10px] text-[#5F636E]">{data?.summary[key]?.count ?? 0} request(s)</p>
          </div>
        ))}
      </section>

      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-[#282C3F]">Business report</h2>
            <p className="mt-0.5 text-[11px] text-[#5F636E]">Orders, revenue and top sellers for a date range, from the same ledger as the totals above. Maximum range: 12 months.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">From
              <input type="date" value={bizFrom} onChange={(event) => setBizFrom(event.target.value)} className="mt-1 block rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs text-[#282C3F]" />
            </label>
            <label className="text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">To
              <input type="date" value={bizTo} onChange={(event) => setBizTo(event.target.value)} className="mt-1 block rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs text-[#282C3F]" />
            </label>
            <button type="button" onClick={() => void loadBusiness()} disabled={bizBusy} className="rounded-[4px] bg-[#282C3F] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{bizBusy ? "Loading…" : "Run report"}</button>
          </div>
        </div>
        {business ? (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Orders placed in range", String(business.totals.orders)],
                ["Delivered orders", String(business.totals.deliveredOrders)],
                ["Gross sales (ledger)", formatTaka(business.totals.grossSalesPaisa)],
                ["Commission in range", formatTaka(business.totals.commissionPaisa)],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-[4px] bg-[#FAFAFB] p-3">
                  <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#5F636E]">{String(label)}</p>
                  <p className="mt-1 text-lg font-extrabold text-[#282C3F]">{String(value)}</p>
                </div>
              ))}
            </div>
            {business.topSellers.length ? (
              <div>
                <p className="text-[11px] font-bold text-[#282C3F]">Top sellers by commission in range</p>
                <ul className="mt-2 divide-y divide-[#EAEAEC] text-xs">
                  {business.topSellers.map((seller) => (
                    <li key={seller.sellerId} className="flex items-center justify-between py-2">
                      <span className="font-semibold text-[#282C3F]">{seller.storeName} <span className="font-normal text-[#5F636E]">({seller.storeSlug})</span></span>
                      <span className="font-bold text-[#282C3F]">{formatTaka(seller.commissionPaisa)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : <p className="text-[11px] text-[#5F636E]">No commission was charged in this range.</p>}
            {business.monthly.length ? (
              <div>
                <p className="text-[11px] font-bold text-[#282C3F]">Monthly ledger trend</p>
                <ul className="mt-2 divide-y divide-[#EAEAEC] text-xs">
                  {business.monthly.map((row) => (
                    <li key={row.month} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="font-semibold text-[#282C3F]">{row.month}</span>
                      <span className="text-[#535766]">Gross {formatTaka(row.grossPaisa)} · Commission {formatTaka(row.commissionPaisa)} · Refunds {formatTaka(row.refundsPaisa)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : <p className="mt-3 text-[11px] text-[#5F636E]">Run the report to see orders, revenue and top sellers for the chosen dates.</p>}
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-[#EAEAEC] p-3">
            <div className="relative min-w-[180px] flex-1">
              <Search size={14} className="absolute left-2.5 top-2.5 text-[#5F636E]" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Store, slug, account or reference" className="w-full rounded-[4px] border border-[#EAEAEC] py-2 pl-8 pr-2 text-xs outline-none focus:border-[#FF3F6C]" />
            </div>
            <select value={status} onChange={(event) => { setStatus(event.target.value); void load(event.target.value); }} className="rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs">
              {STATUSES.map((value) => <option key={value || "ALL"} value={value}>{value ? prettyStatus(value) : "All statuses"}</option>)}
            </select>
            <button type="button" onClick={() => void load()} className="rounded-[4px] bg-[#282C3F] px-3 py-2 text-xs font-bold text-white">Filter</button>
          </div>
          {loading && !data ? <div className="flex items-center gap-2 p-8 text-xs text-[#5F636E]"><LoaderCircle size={16} className="animate-spin" /> Loading settlements…</div> : null}
          {!loading && !data?.payouts.length ? <p className="p-8 text-xs text-[#5F636E]">No payout requests match this filter.</p> : null}
          <div className="divide-y divide-[#EAEAEC]">
            {data?.payouts.map((row) => (
              <button key={row.id} type="button" onClick={() => { setSelectedId(row.id); setError(""); }} className={`block w-full p-3 text-left transition ${selectedId === row.id ? "bg-[#FFF5F7]" : "hover:bg-[#FAFAFB]"}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#282C3F]">{row.seller.storeName}</p>
                    <p className="mt-0.5 text-[10px] text-[#5F636E]">{prettyStatus(row.method)} · {row.accountReference} · {row._count.entries} ledger entries</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-extrabold text-[#282C3F]">{formatTaka(row.amountPaisa)}</p>
                    <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${row.status === "REQUESTED" ? "bg-amber-50 text-amber-700" : row.status === "APPROVED" ? "bg-blue-50 text-blue-700" : row.status === "PAID" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{prettyStatus(row.status)}</span>
                  </div>
                </div>
                <p className="mt-1 text-[10px] text-[#5F636E]">Requested {formatDate(row.requestedAt)}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          {!selected ? <p className="text-xs text-[#5F636E]">Select a payout request to review it.</p> : (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="grid h-8 w-8 place-items-center rounded-[4px] bg-[#FFF0F4] text-[#C21847]"><Wallet size={15} /></span>
                  <div>
                    <p className="text-sm font-extrabold text-[#282C3F]">{formatTaka(selected.amountPaisa)}</p>
                    <p className="text-[10px] text-[#5F636E]">{prettyStatus(selected.status)} payout</p>
                  </div>
                </div>
                <dl className="mt-3 grid gap-1.5 text-xs">
                  <div className="flex justify-between"><dt className="text-[#5F636E]">Store</dt><dd className="font-bold text-[#282C3F]">{selected.seller.storeName}</dd></div>
                  <div className="flex justify-between"><dt className="text-[#5F636E]">Store commission (current)</dt><dd className="font-bold text-[#282C3F]">{(selected.seller.commissionRateBps / 100).toFixed(2)}%</dd></div>
                  <p className="text-[10px] leading-4 text-[#5F636E]">Each delivered order keeps the rate saved when it was placed, so a later change does not rewrite past payouts.</p>
                  <div className="flex justify-between"><dt className="text-[#5F636E]">Method</dt><dd className="font-bold text-[#282C3F]">{prettyStatus(selected.method)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-[#5F636E]">Account</dt><dd className="text-right font-mono text-[11px] font-bold text-[#282C3F]">{selected.accountReference}</dd></div>
                  <div className="flex justify-between"><dt className="text-[#5F636E]">Requested</dt><dd className="text-[#535766]">{formatDateTime(selected.requestedAt)}</dd></div>
                  {selected.payoutReference ? <div className="flex justify-between gap-3"><dt className="text-[#5F636E]">Transfer ref</dt><dd className="text-right font-mono text-[11px] text-[#535766]">{selected.payoutReference}</dd></div> : null}
                  {selected.rejectionReason ? <div className="rounded-[4px] bg-red-50 p-2 text-[11px] text-red-700">{selected.rejectionReason}</div> : null}
                </dl>
              </div>

              <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Internal note
                <input value={note} onChange={(event) => setNote(event.target.value)} className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs font-normal text-[#282C3F]" />
              </label>

              {selected.status === "REQUESTED" ? (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => void act("APPROVE")} disabled={busy !== ""} className="inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-[#282C3F] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Check size={13} /> Approve</button>
                  <button type="button" onClick={() => void act("REJECT")} disabled={busy !== "" || rejectionReason.trim().length < 4} className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50"><Ban size={13} /> Reject</button>
                </div>
              ) : null}

              {selected.status === "REQUESTED" ? (
                <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Rejection reason (required to reject)
                  <input value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs font-normal text-[#282C3F]" />
                </label>
              ) : null}

              {selected.status === "APPROVED" ? (
                <div className="space-y-2 border-t border-[#EAEAEC] pt-3">
                  <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">External transfer reference
                    <input value={payoutReference} onChange={(event) => setPayoutReference(event.target.value)} placeholder="bKash trxID or bank reference" className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs font-normal text-[#282C3F]" />
                  </label>
                  <button type="button" onClick={() => void act("PAID")} disabled={busy !== "" || payoutReference.trim().length < 4} className="inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Banknote size={13} /> Mark as paid</button>
                  <button type="button" onClick={() => void act("REJECT")} disabled={busy !== "" || rejectionReason.trim().length < 4} className="inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50"><Ban size={13} /> Reject and release hold</button>
                  <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Rejection reason (required to reject)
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
