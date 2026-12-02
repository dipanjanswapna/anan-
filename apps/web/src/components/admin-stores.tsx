"use client";

/* intentionally: next/image rule suppressed */

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck, Ban, Check, CircleAlert, ExternalLink, LoaderCircle, RotateCcw, Search,
  ShieldCheck, Star, Store, Users, X,
} from "lucide-react";
import { formatDate, formatTaka, prettyStatus } from "@/lib/format";

type AdminStore = {
  id: string; storeName: string; storeSlug: string; status: string; tagline: string | null;
  logoUrl: string | null; businessCategory: string | null; city: string | null; featured: boolean;
  verifiedAt: string | null; isPublished: boolean; commissionRateBps: number; verificationNotes: string | null;
  createdAt: string;
  user: { id: string; name: string | null; email: string | null; phone: string | null; isActive: boolean };
  _count: { products: number; digitalProducts: number; followers: number; orders: number; collections: number };
  verifications: { id: string; status: string; submittedAt: string; businessName: string }[];
};
type ListPayload = {
  stores: AdminStore[];
  pagination: { page: number; limit: number; total: number; pages: number };
  summary: { total: number; byStatus: Record<string, number>; pendingVerifications: number };
};
type Detail = {
  store: AdminStore;
  verification: { id: string; status: string; businessName: string; businessType: string; documentUrl: string | null; note: string | null; decisionNote: string | null; submittedAt: string; reviewedAt: string | null } | null;
  verificationHistory: { id: string; status: string; submittedAt: string; decisionNote: string | null }[];
  policies: { id: string; type: string; content: string; isActive: boolean }[];
  stats: { deliveredOrders: number; deliveredRevenuePaisa: string; rating: { average: number; count: number } };
  followers: number;
  collections: number;
  announcements: number;
};

export function AdminStores() {
  const [list, setList] = useState<ListPayload | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [verification, setVerification] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [note, setNote] = useState("");
  const [commission, setCommission] = useState("");

  async function load() {
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams();
      if (search.trim()) query.set("search", search.trim());
      if (status) query.set("status", status);
      if (verification) query.set("verification", verification);
      const response = await fetch(`/api/admin/stores?${query.toString()}`, { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/admin/login"); return; }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to load stores.");
      setList(payload as ListPayload);
      if (!selected && payload.stores?.length) void openStore(payload.stores[0].id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load stores.");
    } finally { setLoading(false); }
  }

  async function openStore(id: string) {
    setSelected(id); setBusy("detail"); setError(""); setNotice(""); setNote("");
    try {
      const response = await fetch(`/api/admin/stores/${id}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to load the store.");
      setDetail(payload as Detail);
      setCommission(String(payload.store.commissionRateBps));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load the store.");
    } finally { setBusy(""); }
  }

  useEffect(() => { void load(); }, []);

  async function act(path: string, method: "POST" | "PATCH", body: unknown, label: string) {
    setBusy(label); setError(""); setNotice("");
    try {
      const response = await fetch(path, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Action failed.");
      setNotice(payload.message || "Store updated.");
      await load();
      if (selected) await openStore(selected);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Action failed.");
    } finally { setBusy(""); }
  }

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-brand-600">People & partners</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#271b3b]">Store management</h1>
          <p className="mt-1 text-xs text-[#8d809d]">Verify, suspend, feature and audit every seller storefront from one place.</p>
        </div>
        <Link href="/stores" target="_blank" className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4dcf0] bg-white px-3 py-2 text-xs font-bold text-[#5b4675]">Public directory <ExternalLink size={13} /></Link>
      </section>

      {list ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Stores", list.summary.total],
            ["Verified", Object.entries(list.summary.byStatus).length ? "" : ""],
            ["Pending verification", list.summary.pendingVerifications],
            ["Suspended / restricted", (list.summary.byStatus.SUSPENDED ?? 0) + (list.summary.byStatus.RESTRICTED ?? 0)],
          ].map(([label, value], index) => (
            <div key={String(label)} className="rounded-2xl border border-[#eeeaf3] bg-white p-4">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#9c90a8]">{label}</p>
              <p className="mt-1 text-lg font-extrabold text-[#2d2140]">{index === 1 ? (list.stores.filter((store) => store.verifiedAt).length) : value}</p>
            </div>
          ))}
        </div>
      ) : null}

      <section className="flex flex-wrap gap-2 rounded-2xl border border-[#eeeaf3] bg-white p-3">
        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-[#e5dff0] px-3 py-2">
          <Search size={14} className="text-[#a89bb5]" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void load(); }} placeholder="Store, owner, email, phone, city" className="w-full text-xs outline-none" />
        </label>
        <select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-xl border border-[#e5dff0] bg-white px-3 py-2 text-xs">
          <option value="">All statuses</option>
          {["APPROVED", "PENDING", "UNDER_REVIEW", "REJECTED", "SUSPENDED", "RESTRICTED", "CLOSED"].map((value) => <option key={value} value={value}>{prettyStatus(value)}</option>)}
        </select>
        <select value={verification} onChange={(event) => setVerification(event.target.value)} className="rounded-xl border border-[#e5dff0] bg-white px-3 py-2 text-xs">
          <option value="">All verification</option>
          <option value="verified">Verified</option>
          <option value="pending">Pending</option>
          <option value="rejected">Rejected</option>
        </select>
        <button type="button" onClick={() => void load()} className="rounded-xl bg-[#2d2140] px-4 py-2 text-xs font-bold text-white">Apply</button>
      </section>

      {error ? <div className="flex items-center gap-2 rounded-xl border border-[#f3d2dc] bg-[#fff7f9] px-4 py-3 text-xs text-[#a32849]"><CircleAlert size={14} /> {error}</div> : null}
      {notice ? <div className="rounded-xl border border-[#ccefe2] bg-[#f1fbf7] px-4 py-3 text-xs font-semibold text-[#08765a]">{notice}</div> : null}

      <div className="grid gap-4 xl:grid-cols-[1.05fr_.95fr]">
        <section className="space-y-2">
          {loading ? <div className="grid min-h-40 place-items-center rounded-2xl border border-[#eeeaf3] bg-white text-sm text-[#93879f]"><LoaderCircle className="animate-spin" /></div> : null}
          {!loading && list?.stores.length === 0 ? <div className="rounded-2xl border border-dashed border-[#e2d9ee] bg-white p-10 text-center text-xs text-[#93879f]">No stores match these filters.</div> : null}
          {list?.stores.map((store) => (
            <button key={store.id} type="button" onClick={() => void openStore(store.id)} className={`flex w-full items-center gap-3 rounded-2xl border bg-white p-4 text-left transition ${selected === store.id ? "border-brand-300 ring-2 ring-brand-100" : "border-[#eeeaf3] hover:border-[#d9cdea]"}`}>
              <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#f5f0fb] text-sm font-black text-brand-700">
                {store.logoUrl ? <img src={store.logoUrl} alt="" className="h-full w-full object-cover" /> : store.storeName.slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-extrabold text-[#2d2140]">{store.storeName}</span>
                  {store.verifiedAt ? <BadgeCheck size={13} className="text-[#078461]" /> : null}
                  {store.featured ? <Star size={12} className="fill-[#f5a623] text-[#f5a623]" /> : null}
                  {!store.isPublished ? <span className="rounded-full bg-[#fff0f4] px-1.5 py-0.5 text-[9px] font-bold text-[#c21e45]">Hidden</span> : null}
                </span>
                <span className="mt-0.5 block truncate text-[10px] text-[#9c90a8]">/{store.storeSlug} · {store.user.email || store.user.phone || "no contact"} · {store._count.products} products</span>
              </span>
              <span className="shrink-0 text-right">
                <span className={`block rounded-full px-2 py-0.5 text-[9px] font-bold ${store.status === "APPROVED" ? "bg-[#e9f8f1] text-[#067a55]" : ["SUSPENDED", "RESTRICTED", "CLOSED"].includes(store.status) ? "bg-[#fff0f4] text-[#c21e45]" : "bg-[#fff8e7] text-[#946200]"}`}>{prettyStatus(store.status)}</span>
                <span className="mt-1 block text-[9px] text-[#a89bb5]">{store.verifications[0] ? `Verif. ${prettyStatus(store.verifications[0].status)}` : "Not submitted"}</span>
              </span>
            </button>
          ))}
        </section>

        <section className="rounded-2xl border border-[#eeeaf3] bg-white">
          {busy === "detail" ? <div className="grid min-h-60 place-items-center text-sm text-[#93879f]"><LoaderCircle className="animate-spin" /></div> : null}
          {!detail && busy !== "detail" ? <div className="grid min-h-60 place-items-center p-8 text-center text-xs text-[#93879f]"><span><Store className="mx-auto mb-2 text-[#c5b8d4]" size={28} /> Select a store to review it.</span></div> : null}
          {detail && busy !== "detail" ? (
            <div className="max-h-[1150px] overflow-y-auto p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-[#2d2140]">{detail.store.storeName}</h2>
                  <p className="text-[10px] text-[#9c90a8]">/{detail.store.storeSlug} · joined {formatDate(detail.store.createdAt)}</p>
                </div>
                <Link href={`/stores/${encodeURIComponent(detail.store.storeSlug)}`} target="_blank" className="rounded-lg border border-[#e9e2f1] p-1.5 text-[#5d4f6e]"><ExternalLink size={13} /></Link>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[
                  [detail.store._count.followers, "Followers"],
                  [detail.stats.deliveredOrders, "Delivered"],
                  [formatTaka(detail.stats.deliveredRevenuePaisa), "Revenue"],
                ].map(([value, label]) => <div key={String(label)} className="rounded-xl bg-[#faf8fd] px-2 py-2"><p className="text-sm font-extrabold text-[#2d2140]">{value}</p><p className="text-[9px] text-[#93879f]">{label}</p></div>)}
              </div>
              <p className="mt-2 flex items-center justify-center gap-1 text-[10px] text-[#7b7089]"><Star size={11} className="fill-[#f5a623] text-[#f5a623]" /> {detail.stats.rating.average || "—"} ({detail.stats.rating.count} reviews) · {detail.followers} followers · {detail.collections} collections</p>

              <div className="mt-4 rounded-xl border border-[#f0ebf6] p-3 text-[11px] text-[#6f617f]">
                <p className="font-bold text-[#4f3c66]">Owner</p>
                <p className="mt-1">{detail.store.user.name || "Unnamed"} · {detail.store.user.email || detail.store.user.phone || "no contact"}</p>
                <p className="mt-0.5 text-[10px] text-[#9c90a8]">{detail.store.user.isActive ? "Account active" : "Account disabled"} · commission {(detail.store.commissionRateBps / 100).toFixed(2)}% · {detail.store.isPublished ? "Published" : "Hidden"}</p>
                {detail.store.verificationNotes ? <p className="mt-2 rounded-lg bg-[#fff7f9] px-2 py-1.5 text-[#a32849]">Internal note: {detail.store.verificationNotes}</p> : null}
              </div>

              <div className="mt-4">
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#9c90a8]">Verification</p>
                {detail.verification ? (
                  <div className="mt-2 rounded-xl border border-[#f0ebf6] p-3">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-[#4f3c66]"><ShieldCheck size={13} /> {prettyStatus(detail.verification.status)} · {detail.verification.businessName}</p>
                    <p className="mt-1 text-[10px] text-[#9c90a8]">{detail.verification.businessType} · submitted {formatDate(detail.verification.submittedAt)}</p>
                    {detail.verification.documentUrl ? <a href={detail.verification.documentUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] font-bold text-brand-700">Open document</a> : null}
                    {detail.verification.note ? <p className="mt-1 text-[10px] text-[#7b7089]">{detail.verification.note}</p> : null}
                    {detail.verification.status === "PENDING" ? (
                      <div className="mt-2 flex gap-1.5">
                        <button type="button" onClick={() => void act(`/api/admin/stores/${detail.store.id}/verification`, "POST", { decision: "APPROVED", note: note.trim() || undefined }, "verify")} disabled={busy === "verify"} className="inline-flex items-center gap-1 rounded-lg bg-[#067a55] px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-60"><Check size={11} /> Approve</button>
                        <button type="button" onClick={() => void act(`/api/admin/stores/${detail.store.id}/verification`, "POST", { decision: "REJECTED", note: note.trim() || undefined }, "verify")} disabled={busy === "verify"} className="inline-flex items-center gap-1 rounded-lg bg-[#c21e45] px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-60"><X size={11} /> Reject</button>
                      </div>
                    ) : null}
                  </div>
                ) : <p className="mt-2 rounded-xl bg-[#faf8fd] px-3 py-2 text-[10px] text-[#93879f]">No verification request submitted yet.</p>}
                <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Decision / moderation note (seller-visible on rejection)" className="mt-2 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-[10px] outline-none" />
              </div>

              <div className="mt-4">
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#9c90a8]">Store status</p>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {(["APPROVED", "SUSPENDED", "RESTRICTED", "CLOSED"] as const).map((value) => (
                    <button key={value} type="button" onClick={() => void act(`/api/admin/stores/${detail.store.id}/status`, "PATCH", { status: value, note: note.trim() || undefined }, `status-${value}`)} disabled={busy === `status-${value}` || detail.store.status === value} className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#e9e2f1] px-2 py-1.5 text-[10px] font-bold text-[#5d4f6e] disabled:opacity-40">
                      {value === "APPROVED" ? <RotateCcw size={11} /> : value === "SUSPENDED" ? <Ban size={11} /> : null} {prettyStatus(value)}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[9px] text-[#a89bb5]">Suspension, restriction and closure hide the public storefront immediately.</p>
              </div>

              <div className="mt-4 flex flex-wrap items-end gap-2">
                <label className="text-[10px] font-bold text-[#5f5071]">Commission %<input value={commission} onChange={(event) => setCommission(event.target.value)} type="number" min={0} max={50} step={0.1} className="mt-1 w-24 rounded-lg border border-[#e5dff0] px-2 py-1.5 text-xs font-normal" /></label>
                <button type="button" onClick={() => void act(`/api/admin/stores/${detail.store.id}/commission`, "PATCH", { commissionRateBps: Math.round(Number(commission) * 100) }, "commission")} disabled={busy === "commission"} className="rounded-lg bg-[#2d2140] px-3 py-1.5 text-[10px] font-bold text-white disabled:opacity-60">Save commission</button>
                <button type="button" onClick={() => void act(`/api/admin/stores/${detail.store.id}/feature`, "POST", { featured: !detail.store.featured }, "feature")} disabled={busy === "feature"} className="inline-flex items-center gap-1 rounded-lg border border-[#e9e2f1] px-3 py-1.5 text-[10px] font-bold text-[#5d4f6e]"><Star size={11} className={detail.store.featured ? "fill-[#f5a623] text-[#f5a623]" : ""} /> {detail.store.featured ? "Unfeature" : "Feature"}</button>
              </div>

              <div className="mt-4">
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#9c90a8]">Policies ({detail.policies.length})</p>
                <div className="mt-2 space-y-1">
                  {detail.policies.length ? detail.policies.map((policy) => (
                    <details key={policy.id} className="rounded-lg border border-[#f0ebf6] px-2.5 py-2 text-[10px]">
                      <summary className="cursor-pointer font-bold text-[#5d4f6e]">{prettyStatus(policy.type)} {policy.isActive ? "" : "(hidden)"}</summary>
                      <p className="mt-1 whitespace-pre-line text-[#7b7089]">{policy.content}</p>
                    </details>
                  )) : <p className="text-[10px] text-[#9c90a8]">No policies written.</p>}
                </div>
              </div>

              <div className="mt-4">
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#9c90a8]">Verification history</p>
                <ul className="mt-1 divide-y divide-[#f2edf7] text-[10px]">
                  {detail.verificationHistory.map((row) => <li key={row.id} className="flex justify-between py-1.5"><span className="text-[#6f617f]">{formatDate(row.submittedAt)}</span><span className="font-bold text-[#5d4f6e]">{prettyStatus(row.status)}</span></li>)}
                  {detail.verificationHistory.length === 0 ? <li className="py-1.5 text-[#9c90a8]">No history.</li> : null}
                </ul>
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
