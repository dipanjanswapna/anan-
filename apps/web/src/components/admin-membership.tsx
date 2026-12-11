"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, RefreshCw, ShieldCheck, Users, Crown, Clock3, UserRoundX } from "lucide-react";
import { toast } from "@/components/toast";

type Customer = {
  membershipId: string;
  customer: { id: string; name: string | null; email: string | null; phone: string | null; isActive: boolean };
  tier: "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";
  pointsBalance: number;
  lifetimeSpendPaisa: string;
  lastLoyaltyActivityAt: string;
  inactiveDays: number;
};
type Payload = {
  segment: string;
  inactivityDays: number;
  summary: { totalMembers: number; atRiskMembers: number; dormantMembers: number; tiers: Record<string, number> };
  customers: Customer[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  notice: string;
};
const filters = [{ value: "ALL", label: "All members" }, { value: "AT_RISK", label: "At risk" }, { value: "DORMANT", label: "Dormant" }];
const tiers = [{ key: "BRONZE", label: "Bronze", tone: "bg-[#f5f1eb] text-[#806b52]" }, { key: "SILVER", label: "Silver", tone: "bg-[#f0f1f4] text-[#657080]" }, { key: "GOLD", label: "Gold", tone: "bg-[#fff5dc] text-[#9b7422]" }, { key: "PLATINUM", label: "Platinum", tone: "bg-[#FFF0F4] text-[#FF3F6C]" }];
const money = (paisa: string) => new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 0 }).format(Number(paisa) / 100);
const date = (value: string) => new Intl.DateTimeFormat("en-BD", { dateStyle: "medium" }).format(new Date(value));

export function AdminMembership() {
  const [segment, setSegment] = useState("ALL");
  const [days, setDays] = useState(30);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [adjustFor, setAdjustFor] = useState<Customer | null>(null);
  const [adjustPoints, setAdjustPoints] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjusting, setAdjusting] = useState(false);

  async function submitAdjustment() {
    if (!adjustFor) return;
    const points = Number(adjustPoints);
    if (!Number.isInteger(points) || points === 0) { setError("Enter a non-zero whole number of points."); return; }
    if (adjustReason.trim().length < 3) { setError("Enter a reason of at least 3 characters."); return; }
    setAdjusting(true); setError("");
    try {
      const response = await fetch(`/api/admin/membership/customers/${encodeURIComponent(adjustFor.customer.id)}/points`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ points, reason: adjustReason.trim() }),
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to adjust points.");
      toast(`Points adjusted. New balance: ${Number(payload.pointsBalance).toLocaleString("en-BD")}`);
      setAdjustFor(null); setAdjustPoints(""); setAdjustReason("");
      await load(segment, days, page);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to adjust points.");
    } finally { setAdjusting(false); }
  }

  const load = useCallback(async (nextSegment: string, nextDays: number, nextPage: number) => {
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams({ segment: nextSegment, days: String(nextDays), page: String(nextPage) });
      const response = await fetch(`/api/admin/membership/segments?${query.toString()}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to load membership segments.");
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load membership segments.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(segment, days, page); }, [segment, days, page, load]);

  return <div><div className="min-w-0">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">Customer retention</p><h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] text-[#282C3F]">Membership insights</h1><p className="mt-1 text-sm text-[#535766]">Understand loyalty tiers and identify members who may need attention.</p></div>
      <button onClick={() => void load(segment, days, page)} disabled={loading} className="inline-flex items-center gap-2 rounded-[4px] bg-brand-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"><RefreshCw size={14} className={loading ? "animate-spin" : ""}/> Refresh</button>
    </header>

    {error && <p role="alert" className="mt-6 flex items-center gap-2 rounded-[4px] bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={16}/>{error}</p>}

    <section aria-label="Membership overview" className="mt-7 grid gap-3 sm:grid-cols-3">
      <article className="rounded-[4px] border border-[#EAEAEC] bg-white p-5"><div className="flex items-center justify-between"><p className="text-xs font-bold text-[#535766]">Total members</p><Users size={18} className="text-brand-600"/></div><p className="mt-3 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] text-[#282C3F]">{data?.summary.totalMembers ?? "—"}</p></article>
      <article className="rounded-[4px] border border-[#EAEAEC] bg-white p-5"><div className="flex items-center justify-between"><p className="text-xs font-bold text-[#535766]">At-risk members</p><Clock3 size={18} className="text-amber-600"/></div><p className="mt-3 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] text-[#282C3F]">{data?.summary.atRiskMembers ?? "—"}</p><p className="mt-1 text-[11px] text-[#94969F]">No loyalty activity for {days}–{days * 2 - 1} days</p></article>
      <article className="rounded-[4px] border border-[#EAEAEC] bg-white p-5"><div className="flex items-center justify-between"><p className="text-xs font-bold text-[#535766]">Dormant members</p><UserRoundX size={18} className="text-rose-600"/></div><p className="mt-3 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] text-[#282C3F]">{data?.summary.dormantMembers ?? "—"}</p><p className="mt-1 text-[11px] text-[#94969F]">No loyalty activity for {days * 2}+ days</p></article>
    </section>

    <section className="mt-6 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
      <div className="flex items-center gap-2"><Crown size={17} className="text-brand-600"/><h2 className="font-extrabold text-[#282C3F]">Membership tier distribution</h2></div>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{tiers.map((tier) => <div key={tier.key} className="rounded-[4px] bg-[#F5F5F6] p-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-extrabold ${tier.tone}`}>{tier.label}</span><p className="mt-3 text-2xl font-extrabold text-[#282C3F]">{data?.summary.tiers?.[tier.key] ?? "—"}</p><p className="text-[10px] text-[#94969F]">members</p></div>)}</div>
    </section>

    <section className="mt-7">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-xl font-extrabold text-[#282C3F]">Member segments</h2><p className="mt-1 text-xs text-[#535766]">Filter by loyalty activity and review individual membership status.</p></div><label className="text-xs font-semibold text-[#535766]">Inactivity threshold<select value={days} onChange={(e) => { setDays(Number(e.target.value)); setPage(1); }} className="ml-2 rounded-lg border border-[#EAEAEC] bg-white px-3 py-2"><option value={14}>14 days</option><option value={30}>30 days</option><option value={45}>45 days</option><option value={60}>60 days</option><option value={90}>90 days</option></select></label></div>
      <nav aria-label="Membership segment filters" className="mt-4 flex flex-wrap gap-2">{filters.map((item) => <button key={item.value} onClick={() => { setSegment(item.value); setPage(1); }} aria-pressed={segment === item.value} className={`rounded-full px-4 py-2 text-xs font-bold ${segment === item.value ? "bg-brand-600 text-white" : "border border-[#EAEAEC] bg-white text-[#535766]"}`}>{item.label}</button>)}</nav>

      <div className="mt-4 overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white">
        {loading ? <p className="p-12 text-center text-sm text-[#535766]">Loading membership records…</p> : !data?.customers.length ? <p className="p-12 text-center text-sm text-[#535766]">No members found in this segment.</p> :
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-[#F5F5F6] text-[10px] uppercase tracking-wide text-[#535766]"><tr><th className="px-5 py-3 font-bold">Customer</th><th className="px-4 py-3 font-bold">Tier</th><th className="px-4 py-3 font-bold">Points</th><th className="px-4 py-3 font-bold">Lifetime spend</th><th className="px-4 py-3 font-bold">Last loyalty activity</th><th className="px-4 py-3 font-bold">Inactive</th><th className="px-4 py-3 font-bold">Points</th></tr></thead><tbody className="divide-y divide-[#EAEAEC]">{data.customers.map((customer) => <tr key={customer.membershipId} className="hover:bg-[#F5F5F6]"><td className="px-5 py-4"><p className="font-bold text-[#282C3F]">{customer.customer.name || "Unnamed customer"}</p><p className="mt-1 text-[10px] text-[#94969F]">{customer.customer.email || customer.customer.phone || customer.customer.id}</p>{!customer.customer.isActive && <span className="mt-1 inline-block text-[9px] font-bold text-rose-600">Inactive account</span>}</td><td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold ${tiers.find((t) => t.key === customer.tier)?.tone}`}>{customer.tier}</span></td><td className="px-4 py-4 font-bold text-[#282C3F]">{customer.pointsBalance.toLocaleString("en-BD")}</td><td className="px-4 py-4 font-semibold text-[#282C3F]">{money(customer.lifetimeSpendPaisa)}</td><td className="px-4 py-4 text-[#535766]">{date(customer.lastLoyaltyActivityAt)}</td><td className="px-4 py-4 font-bold text-[#535766]">{customer.inactiveDays}d</td><td className="px-4 py-4"><button type="button" onClick={() => { setAdjustFor(customer); setAdjustPoints(""); setAdjustReason(""); setError(""); }} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[10px] font-bold text-[#282C3F] hover:border-brand-600 hover:text-brand-700">Adjust</button></td></tr>)}</tbody></table></div>}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-[11px] text-[#535766]">Showing {data?.customers.length ?? 0} of {data?.pagination.total ?? 0} members · Page {data?.pagination.page ?? page} of {data?.pagination.totalPages ?? 1}</p><div className="flex gap-2"><button disabled={page <= 1 || loading} onClick={() => setPage((v) => Math.max(1, v - 1))} className="rounded-lg border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#535766] disabled:opacity-40">Previous</button><button disabled={!data || page >= data.pagination.totalPages || loading} onClick={() => setPage((v) => v + 1)} className="rounded-lg border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#535766] disabled:opacity-40">Next</button></div></div>
    </section>

    {adjustFor ? (
      <section aria-label="Adjust loyalty points" className="mt-6 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
        <h2 className="font-extrabold text-[#282C3F]">Adjust points · {adjustFor.customer.name || "Unnamed customer"}</h2>
        <p className="mt-1 text-[11px] text-[#535766]">Current balance {adjustFor.pointsBalance.toLocaleString("en-BD")}. A positive number credits points; a negative number deducts them. Every adjustment is audited.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">Points
            <input value={adjustPoints} onChange={(event) => setAdjustPoints(event.target.value)} inputMode="numeric" placeholder="e.g. 100 or -50" className="mt-1 block w-32 rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs font-normal text-[#282C3F]" />
          </label>
          <label className="flex-1 text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">Reason
            <input value={adjustReason} onChange={(event) => setAdjustReason(event.target.value)} maxLength={200} placeholder="Goodwill, correction, complaint resolution…" className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs font-normal text-[#282C3F]" />
          </label>
          <button type="button" onClick={() => void submitAdjustment()} disabled={adjusting} className="rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{adjusting ? "Saving…" : "Save adjustment"}</button>
          <button type="button" onClick={() => setAdjustFor(null)} disabled={adjusting} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-[#535766]">Cancel</button>
        </div>
      </section>
    ) : null}

    <p className="mt-7 flex items-start gap-2 rounded-[4px] border border-[#EAEAEC] bg-white p-4 text-[11px] leading-5 text-[#535766]"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-brand-600"/> Reporting only. Inactivity is based on the last loyalty-account update, not a complete last-login or last-order measure. This screen does not send messages or launch campaigns.</p>
  </div></div>;
}
