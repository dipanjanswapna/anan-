"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight, BadgeCheck, Banknote, CircleAlert, Clock3, LoaderCircle, Wallet,
} from "lucide-react";
import { formatDate, formatDateTime, formatTaka, prettyStatus } from "@/lib/format";
import { toast } from "@/components/toast";
import { capabilityCopy, PAYOUT_MANUAL_NOTICE, type CapabilityOverviewLike } from "@/lib/capability-copy";

type Entry = {
  id: string; kind: string; amountPaisa: string; description: string; availableAt: string;
  createdAt: string; payout: { id: string; status: string } | null;
  sellerOrder: { id: string; orderId: string; createdAt: string } | null;
};
type Payout = {
  id: string; status: string; amountPaisa: string; method: string; accountReference: string;
  note: string | null; rejectionReason: string | null; requestedAt: string; paidAt: string | null;
  payoutReference: string | null;
};
type SplitRow = {
  sellerOrderId: string; orderId: string; deliveredAt: string;
  customerPaidPaisa: string; sellerBasePaisa: string; commissionPaisa: string; commissionRateBps: number;
  sellerPayoutPaisa: string; sellerNetPaisa?: string; refundsPaisa?: string; adjustmentsPaisa?: string; commissionReversedPaisa?: string;
  ledgerPosted?: boolean;
  proofPosted?: boolean; proofBalanced?: boolean; proofDrifted?: boolean;
  deliveryFeePaisa: string; platformDiscountPaisa: string;
  loyaltyPointsSpent: number; paymentMethod: string;
};
type Payload = {
  seller: { storeName: string; storeSlug: string };
  settlementHoldDays: number;
  summary: {
    commissionRateBps: number;
    grossSalesPaisa: string; commissionPaisa: string; refundsPaisa: string; adjustmentsPaisa: string;
    netEarningsPaisa: string; pendingPaisa: string; availablePaisa: string; inReviewPaisa: string;
    paidPaisa: string; codSettledPaisa?: string; deliveredOrders: number;
  };
  entries: Entry[];
  payouts: Payout[];
  notifications: { id: string; type: string; title: string; message: string; readAt: string | null; createdAt: string }[];
  unreadNotifications: number;
  monthly: { month: string; grossPaisa: string; commissionPaisa: string; refundsPaisa: string }[];
};

const METHODS = [
  ["BKASH", "bKash"],
  ["NAGAD", "Nagad"],
  ["ROCKET", "Rocket"],
  ["BANK_TRANSFER", "Bank transfer"],
] as const;

const KIND_LABEL: Record<string, string> = {
  SALE: "Order earning",
  COMMISSION: "Platform commission",
  REFUND: "Refund adjustment",
  ADJUSTMENT: "Adjustment",
};

export function SellerFinance() {
  const [data, setData] = useState<Payload | null>(null);
  const [splits, setSplits] = useState<SplitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [platform, setPlatform] = useState<CapabilityOverviewLike>(null);
  const [method, setMethod] = useState("BKASH");
  const [accountReference, setAccountReference] = useState("");
  const [note, setNote] = useState("");

  async function load() {
    setLoading(true); setError("");
    try {
      const [response, splitResponse] = await Promise.all([
        fetch("/api/seller/finance", { cache: "no-store" }),
        fetch("/api/seller/finance/splits", { cache: "no-store" }),
      ]);
      if (response.status === 401) { window.location.assign("/seller/login"); return; }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to load your earnings.");
      setData(payload as Payload);
      if (splitResponse.ok) {
        const splitPayload = await splitResponse.json();
        setSplits((splitPayload.rows ?? []) as SplitRow[]);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load your earnings.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    void fetch("/api/platform", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => { if (payload) setPlatform(payload as CapabilityOverviewLike); })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => { if (!busy) void load(); }, 60000);
    const onVisibility = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [busy]);

  async function markNotificationsRead() {
    try {
      await fetch("/api/seller/finance/notifications/read", { method: "POST", cache: "no-store" });
      await load();
    } catch { /* the next load retries */ }
  }

  async function requestPayout() {
    setBusy("request"); setError("");
try {
      const response = await fetch("/api/seller/finance/payouts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ method, accountReference, note }),
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to request a payout.");
      toast(payload.message || "Payout requested");
      setNote("");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to request a payout.");
    } finally { setBusy(""); }
  }

  if (loading && !data) {
    return <div className="flex items-center gap-2 p-10 text-sm text-[#8d809d]"><LoaderCircle size={18} className="animate-spin" /> Loading earnings…</div>;
  }

  const summary = data?.summary;
  const openPayout = data?.payouts.find((row) => ["REQUESTED", "APPROVED"].includes(row.status));
  const available = BigInt(summary?.availablePaisa ?? "0");

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-brand-600">Money & settlement</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#271b3b]">Finance</h1>
          <p className="mt-1 text-xs text-[#8d809d]">
            Delivered orders earn your net share after commission. Funds become available after {data?.settlementHoldDays ?? 7} days.{" "}
            {capabilityCopy(platform, "seller.earnings_release", "Earnings release is tracked in this finance page.")}
          </p>
          <p className="mt-1 text-xs font-semibold text-[#8d809d]">{PAYOUT_MANUAL_NOTICE}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EAEAEC] bg-white px-3 py-1.5 text-[11px] font-bold text-[#535766]">
          <BadgeCheck size={13} /> {data?.seller.storeName}
        </span>
      </section>

      {error ? <div className="flex items-start justify-between gap-2 rounded-[10px] border border-red-200 bg-red-50 p-3 text-xs text-red-700"><span className="flex items-start gap-2"><CircleAlert size={15} className="mt-0.5 shrink-0" /> {error}</span><button type="button" onClick={() => void load()} className="shrink-0 rounded-[4px] border border-red-200 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-[.04em] text-red-700 hover:bg-red-100">Retry</button></div> : null}

      {data?.notifications?.length ? (
        <section className="rounded-[12px] border border-[#e9e2f3] bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-[#271b3b]">Commission updates</h2>
              <p className="mt-0.5 text-[11px] text-[#8d809d]">
                {data.unreadNotifications ? `${data.unreadNotifications} unread notice${data.unreadNotifications === 1 ? "" : "s"}.` : "All notices are read."}
              </p>
            </div>
            {data.unreadNotifications ? (
              <button type="button" onClick={() => void markNotificationsRead()} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[10px] font-bold text-[#535766] hover:border-[#271b3b]">
                Mark all read
              </button>
            ) : null}
          </div>
          <ul className="mt-3 space-y-2 text-xs">
            {data.notifications.map((notice) => (
              <li key={notice.id} className={`rounded-[8px] border p-3 ${notice.readAt ? "border-[#F4F2F6] bg-white" : "border-[#FFD9E4] bg-[#FFF5F8]"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-[#271b3b]">{notice.title}</p>
                  <span className="text-[10px] text-[#a294b4]">{formatDate(notice.createdAt)}</span>
                </div>
                <p className="mt-0.5 text-[#8d809d]">{notice.message}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {splits.length ? (
        <section className="rounded-[12px] border border-[#e9e2f3] bg-white p-4">
          <h2 className="text-sm font-extrabold text-[#271b3b]">Delivered order split</h2>
          <p className="mt-0.5 text-[11px] text-[#8d809d]">Your share, ANAN commission and the delivery fee on each delivered order. These figures come from your earnings ledger. Times are Dhaka.</p>
          <div className="mt-3 overflow-x-auto soft-scrollbar">
            <table className="w-full min-w-[620px] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-[#a294b4]">
                <tr>
                  <th className="py-2 pr-3 font-bold">Order</th>
                  <th className="py-2 pr-3 font-bold">Customer paid</th>
                  <th className="py-2 pr-3 font-bold">Your share</th>
                  <th className="py-2 pr-3 font-bold">ANAN commission</th>
                  <th className="py-2 font-bold">Delivery fee</th>
                </tr>
              </thead>
              <tbody>
                {splits.map((row) => (
                  <tr key={row.sellerOrderId} className="border-t border-[#F4F2F6]">
                    <td className="py-2 pr-3">
                      <p className="font-bold text-[#271b3b]">#{row.orderId.slice(-8)}</p>
                      <p className="text-[10px] text-[#a294b4]">{formatDateTime(row.deliveredAt)}</p>
                      {row.proofDrifted ? (
                        <p className="text-[10px] font-bold text-rose-700">Proof differs — under review</p>
                      ) : row.proofPosted && row.proofBalanced ? (
                        <p className="text-[10px] text-[#03A685]">Proof checked</p>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-[#535766]">{formatTaka(row.customerPaidPaisa)}</td>
                    <td className="py-2 pr-3">
                      <p className="font-bold text-[#271b3b]">{formatTaka(row.sellerNetPaisa ?? row.sellerPayoutPaisa)}</p>
                      {row.refundsPaisa && row.refundsPaisa !== "0" ? (
                        <p className="text-[10px] text-[#a294b4]">after refund {formatTaka(row.refundsPaisa)}</p>
                      ) : null}
                      {row.commissionReversedPaisa && row.commissionReversedPaisa !== "0" ? (
                        <p className="text-[10px] text-[#03A685]">commission returned {formatTaka(row.commissionReversedPaisa)}</p>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-[#535766]">{formatTaka(row.commissionPaisa)} <span className="text-[10px] text-[#a294b4]">({(row.commissionRateBps / 100).toFixed(2)}%)</span></td>
                    <td className="py-2 text-[#535766]">{formatTaka(row.deliveryFeePaisa)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Gross sales", summary?.grossSalesPaisa ?? "0", "Delivered order value", Wallet],
          ["Platform commission", summary?.commissionPaisa ?? "0", `${((summary?.commissionRateBps ?? 0) / 100).toFixed(2)}% rate, deducted at delivery`, Banknote],
          ["Net earnings", summary?.netEarningsPaisa ?? "0", "After commission & refunds", ArrowUpRight],
          ["Available to request", summary?.availablePaisa ?? "0", "Past the hold period", Clock3],
        ].map(([label, value, help, Icon]) => (
          <div key={String(label)} className="rounded-[12px] border border-[#e9e2f3] bg-white p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#8d809d]">{String(label)}</p>
              <Icon size={15} className="text-[#b9a8d0]" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-[#271b3b]">{formatTaka(String(value))}</p>
            <p className="mt-1 text-[10px] text-[#a294b4]">{String(help)}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="rounded-[12px] border border-[#e9e2f3] bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-[#271b3b]">Balance breakdown</h2>
              <p className="mt-0.5 text-[11px] text-[#8d809d]">A payout reserves available entries until an administrator settles it.</p>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-[.12em] text-[#8d809d]">{summary?.deliveredOrders ?? 0} delivered</span>
          </div>
          <dl className="mt-4 grid gap-2 text-xs">
            {[
              ["Pending (within hold)", summary?.pendingPaisa ?? "0"],
              ["Available", summary?.availablePaisa ?? "0"],
              ["Held in payout review", summary?.inReviewPaisa ?? "0"],
              ["Already paid", summary?.paidPaisa ?? "0"],
              ["COD settled (recorded)", summary?.codSettledPaisa ?? "0"],
              ["Refund adjustments", summary?.refundsPaisa ?? "0"],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between border-b border-dashed border-[#efe9f6] py-1.5 last:border-0">
                <dt className="text-[#535766]">{label}</dt>
                <dd className="font-bold text-[#271b3b]">{formatTaka(value)}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="rounded-[12px] border border-[#e9e2f3] bg-[#faf7ff] p-4">
          <h2 className="text-sm font-extrabold text-[#271b3b]">Request a payout</h2>
          {openPayout ? (
            <div className="mt-3 rounded-[10px] border border-[#EAEAEC] bg-white p-3 text-xs text-[#535766]">
              <p className="font-bold">{prettyStatus(openPayout.status)} · {formatTaka(openPayout.amountPaisa)}</p>
              <p className="mt-1">Requested {formatDate(openPayout.requestedAt)} to {openPayout.method} {openPayout.accountReference}.</p>
              <p className="mt-1 text-[#8d809d]">You can request again after this payout is settled. {PAYOUT_MANUAL_NOTICE}</p>
            </div>
          ) : available <= 0n ? (
            <p className="mt-3 rounded-[10px] border border-dashed border-[#EAEAEC] bg-white p-3 text-xs text-[#8d809d]">
              No available balance yet. Delivered orders appear here after the settlement hold.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#8d809d]">Payout method
                <select value={method} onChange={(event) => setMethod(event.target.value)} className="mt-1 block w-full rounded-[8px] border border-[#EAEAEC] bg-white px-2.5 py-2 text-xs font-normal text-[#271b3b]">
                  {METHODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#8d809d]">Account number / reference
                <input value={accountReference} onChange={(event) => setAccountReference(event.target.value)} placeholder="01XXXXXXXXX or bank account" className="mt-1 block w-full rounded-[8px] border border-[#EAEAEC] bg-white px-2.5 py-2 text-xs font-normal text-[#271b3b]" />
              </label>
              <label className="block text-[10px] font-bold uppercase tracking-[.1em] text-[#8d809d]">Note (optional)
                <input value={note} onChange={(event) => setNote(event.target.value)} className="mt-1 block w-full rounded-[8px] border border-[#EAEAEC] bg-white px-2.5 py-2 text-xs font-normal text-[#271b3b]" />
              </label>
              <button type="button" onClick={() => void requestPayout()} disabled={busy === "request" || accountReference.trim().length < 4} className="inline-flex w-full items-center justify-center gap-2 rounded-[8px] bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                {busy === "request" ? <LoaderCircle size={14} className="animate-spin" /> : <Banknote size={14} />}
                Request {formatTaka(summary?.availablePaisa ?? "0")}
              </button>
              <p className="text-[10px] leading-relaxed text-[#a294b4]">{PAYOUT_MANUAL_NOTICE}</p>
            </div>
          )}
        </div>
      </section>

      <section className="rounded-[12px] border border-[#e9e2f3] bg-white p-4">
        <h2 className="text-sm font-extrabold text-[#271b3b]">Payout history</h2>
        {!data?.payouts.length ? <p className="mt-2 text-xs text-[#8d809d]">No payouts yet.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="text-[9px] uppercase tracking-[.12em] text-[#a294b4]"><tr><th className="pb-2">Requested</th><th className="pb-2">Amount</th><th className="pb-2">Method</th><th className="pb-2">Status</th><th className="pb-2">Reference</th></tr></thead>
              <tbody>
                {data.payouts.map((row) => (
                  <tr key={row.id} className="border-t border-[#f2edf8]">
                    <td className="py-2 text-[#535766]">{formatDate(row.requestedAt)}</td>
                    <td className="py-2 font-bold text-[#271b3b]">{formatTaka(row.amountPaisa)}</td>
                    <td className="py-2 text-[#535766]">{prettyStatus(row.method)} · {row.accountReference}</td>
                    <td className="py-2"><span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-bold text-[#535766]">{prettyStatus(row.status)}</span></td>
                    <td className="py-2 text-[#8d809d]">{row.payoutReference ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-[12px] border border-[#e9e2f3] bg-white p-4">
        <h2 className="text-sm font-extrabold text-[#271b3b]">Earnings ledger</h2>
        {!data?.entries.length ? <p className="mt-2 text-xs text-[#8d809d]">Your ledger starts when an order is delivered.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="text-[9px] uppercase tracking-[.12em] text-[#a294b4]"><tr><th className="pb-2">Date</th><th className="pb-2">Entry</th><th className="pb-2">Order</th><th className="pb-2">Amount</th><th className="pb-2">Available</th></tr></thead>
              <tbody>
                {data.entries.map((row) => (
                  <tr key={row.id} className="border-t border-[#f2edf8]">
                    <td className="py-2 text-[#535766]">{formatDateTime(row.createdAt)}</td>
                    <td className="py-2"><span className="font-bold text-[#271b3b]">{KIND_LABEL[row.kind] ?? prettyStatus(row.kind)}</span><span className="mt-0.5 block text-[10px] text-[#a294b4]">{row.description}</span></td>
                    <td className="py-2 font-mono text-[10px] text-[#8d809d]">{row.sellerOrder?.orderId.slice(-8) ?? "—"}</td>
                    <td className={`py-2 font-bold ${BigInt(row.amountPaisa) < 0n ? "text-red-600" : "text-emerald-700"}`}>{BigInt(row.amountPaisa) > 0n ? "+" : ""}{formatTaka(row.amountPaisa)}</td>
                    <td className="py-2 text-[#535766]">{formatDate(row.availableAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
