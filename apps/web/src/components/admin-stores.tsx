"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck, Ban, Check, CircleAlert, ExternalLink, LoaderCircle, RotateCcw, Search, ShieldCheck, Star, Store, X,
} from "lucide-react";
import { toast } from "@/components/toast";
import { DetailsDrawer } from "@/components/ui/details-drawer";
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

const STATUSES = ["APPROVED", "PENDING", "UNDER_REVIEW", "REJECTED", "SUSPENDED", "RESTRICTED", "CLOSED"];

function statusClass(status: string) {
  if (status === "APPROVED") return "compact-badge is-ok";
  if (["SUSPENDED", "RESTRICTED", "CLOSED", "REJECTED"].includes(status)) return "compact-badge is-danger";
  if (status === "UNDER_REVIEW") return "compact-badge is-info";
  return "compact-badge is-warn";
}

export function AdminStores() {
  const [list, setList] = useState<ListPayload | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [verification, setVerification] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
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
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load stores.");
    } finally { setLoading(false); }
  }

  async function openStore(id: string) {
    setSelected(id); setDetail(null); setDetailLoading(true); setError(""); setNote("");
    try {
      const response = await fetch(`/api/admin/stores/${id}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to load the store.");
      setDetail(payload as Detail);
      setCommission(String(payload.store.commissionRateBps));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load the store.");
    } finally { setDetailLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function act(path: string, method: "POST" | "PATCH", body: unknown, label: string) {
    setBusy(label); setError("");
    try {
      const response = await fetch(path, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Action failed.");
      toast(payload.message || "Store updated.");
      await load();
      if (selected) await openStore(selected);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Action failed.");
    } finally { setBusy(""); }
  }

  const verifiedCount = list?.stores.filter((store) => store.verifiedAt).length ?? 0;
  const suspendedCount = (list?.summary.byStatus.SUSPENDED ?? 0) + (list?.summary.byStatus.RESTRICTED ?? 0);

  return (
    <div className="compact-page">
      <header className="compact-header">
        <div>
          <span className="compact-eyebrow">People &amp; partners</span>
          <h1 className="compact-title">Store management</h1>
          <p className="compact-sub">Verify, suspend, feature and audit every seller storefront from one place.</p>
        </div>
        <Link href="/stores" target="_blank" className="compact-btn">
          Public directory <ExternalLink size={12} aria-hidden />
        </Link>
      </header>

      {list ? (
        <div className="compact-toolbar mt-3">
          <span className="compact-badge">Stores {list.summary.total}</span>
          <span className="compact-badge is-ok">Verified {verifiedCount}</span>
          <span className="compact-badge is-warn">Pending verification {list.summary.pendingVerifications}</span>
          <span className="compact-badge is-danger">Suspended / restricted {suspendedCount}</span>
        </div>
      ) : null}

      <section className="compact-card mt-3">
        <form
          className="flex flex-wrap items-center gap-2 p-2.5"
          onSubmit={(event) => { event.preventDefault(); void load(); }}
        >
          <label className="flex h-9 min-w-[180px] flex-1 items-center gap-2 rounded-[4px] border border-[#EAEAEC] px-2.5">
            <Search size={13} className="text-[#94969F]" aria-hidden />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Store, owner, email, phone, city" className="w-full bg-transparent text-[12px] outline-none" />
          </label>
          <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Status filter" className="compact-input h-9 w-auto min-h-0 py-1 text-[12px]">
            <option value="">All statuses</option>
            {STATUSES.map((value) => <option key={value} value={value}>{prettyStatus(value)}</option>)}
          </select>
          <select value={verification} onChange={(event) => setVerification(event.target.value)} aria-label="Verification filter" className="compact-input h-9 w-auto min-h-0 py-1 text-[12px]">
            <option value="">All verification</option>
            <option value="verified">Verified</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
          </select>
          <button type="submit" className="compact-btn compact-btn-primary">Apply</button>
        </form>
      </section>

      {error ? (
        <p role="alert" className="mt-3 flex items-center gap-2 rounded-[4px] bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
          <CircleAlert size={14} aria-hidden /> {error}
        </p>
      ) : null}

      <section className="compact-card mt-3 overflow-hidden">
        {loading && !list ? (
          <p className="compact-empty"><LoaderCircle className="mx-auto animate-spin" size={18} aria-hidden /></p>
        ) : !list?.stores.length ? (
          <p className="compact-empty">No stores match these filters.</p>
        ) : (
          <>
            <div className="compact-table-wrap hidden md:block">
              <table className="compact-table">
                <thead>
                  <tr>
                    <th>Store</th>
                    <th>Owner</th>
                    <th>Status</th>
                    <th>Products</th>
                    <th>Revenue</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {list.stores.map((store) => (
                    <tr key={store.id} data-clickable onClick={() => void openStore(store.id)}>
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-[4px] bg-[#F5F5F6] text-[12px] font-black text-[#C21847]">
                            {store.logoUrl ? <img src={store.logoUrl} alt="" className="h-full w-full object-cover" /> : store.storeName.slice(0, 1).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="compact-row-title flex items-center gap-1 truncate">
                              {store.storeName}
                              {store.verifiedAt ? <BadgeCheck size={12} className="shrink-0 text-[#078461]" aria-label="Verified" /> : null}
                              {store.featured ? <Star size={11} className="shrink-0 fill-[#f5a623] text-[#f5a623]" aria-label="Featured" /> : null}
                            </p>
                            <p className="compact-row-sub truncate">/{store.storeSlug}{store.isPublished ? "" : " · Hidden"}</p>
                          </div>
                        </div>
                      </td>
                      <td className="max-w-[190px] truncate text-[12px] text-[#535766]">{store.user.email || store.user.phone || "No contact"}</td>
                      <td>
                        <div className="flex flex-col items-start gap-1">
                          <span className={statusClass(store.status)}>{prettyStatus(store.status)}</span>
                          {store.verifications[0] ? <span className="text-[10px] text-[#5F636E]">Verif. {prettyStatus(store.verifications[0].status)}</span> : null}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">{store._count.products}</td>
                      <td className="whitespace-nowrap">{store._count.orders} orders</td>
                      <td className="text-right">
                        <button type="button" className="compact-btn" onClick={(event) => { event.stopPropagation(); void openStore(store.id); }}>
                          View details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="compact-mobile-list md:hidden">
              {list.stores.map((store) => (
                <button key={store.id} type="button" className="compact-mobile-row" onClick={() => void openStore(store.id)}>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-[4px] bg-[#F5F5F6] text-[12px] font-black text-[#C21847]">
                      {store.logoUrl ? <img src={store.logoUrl} alt="" className="h-full w-full object-cover" /> : store.storeName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-bold text-[#282C3F]">{store.storeName}</span>
                      <span className="block truncate text-[11.5px] text-[#535766]">{store.user.email || store.user.phone || "No contact"}</span>
                      <span className="block text-[11px] text-[#5F636E]">{store._count.products} products · /{store.storeSlug}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className={statusClass(store.status)}>{prettyStatus(store.status)}</span>
                    <span className="text-[11px] font-bold text-[#C21847]">View details</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      <DetailsDrawer
        open={!!selected}
        onClose={() => { setSelected(""); setDetail(null); }}
        title={detail?.store.storeName ?? "Store details"}
        subtitle={detail ? `/${detail.store.storeSlug} · joined ${formatDate(detail.store.createdAt)}` : undefined}
        badge={detail ? <span className={statusClass(detail.store.status)}>{prettyStatus(detail.store.status)}</span> : undefined}
        footer={detail ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <Link href={`/stores/${encodeURIComponent(detail.store.storeSlug)}`} target="_blank" className="compact-btn">
              Public store <ExternalLink size={12} aria-hidden />
            </Link>
            <button
              type="button"
              onClick={() => void act(`/api/admin/stores/${detail.store.id}/feature`, "POST", { featured: !detail.store.featured }, "feature")}
              disabled={busy === "feature"}
              className="compact-btn"
            >
              <Star size={12} className={detail.store.featured ? "fill-[#f5a623] text-[#f5a623]" : ""} aria-hidden /> {detail.store.featured ? "Unfeature" : "Feature"}
            </button>
          </div>
        ) : undefined}
      >
        {detailLoading && !detail ? (
          <p className="grid min-h-40 place-items-center text-[12.5px] text-[#5F636E]"><LoaderCircle className="animate-spin" size={18} aria-hidden /></p>
        ) : null}
        {detail ? (
          <>
            {error ? (
              <p role="alert" className="flex items-center gap-2 rounded-[4px] bg-red-50 px-3 py-2 text-[12px] text-red-700">
                <CircleAlert size={14} aria-hidden /> {error}
              </p>
            ) : null}

            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                [detail.followers, "Followers"],
                [detail.stats.deliveredOrders, "Delivered"],
                [formatTaka(detail.stats.deliveredRevenuePaisa), "Revenue"],
              ].map(([value, label]) => (
                <div key={String(label)} className="rounded-[4px] bg-[#FAFAFB] px-2 py-2">
                  <p className="truncate text-[13px] font-extrabold text-[#282C3F]">{value}</p>
                  <p className="text-[10px] text-[#5F636E]">{label}</p>
                </div>
              ))}
            </div>
            <p className="flex flex-wrap items-center gap-1 text-[11.5px] text-[#535766]">
              <Star size={11} className="fill-[#f5a623] text-[#f5a623]" aria-hidden />
              {detail.stats.rating.average || "—"} ({detail.stats.rating.count} reviews) · {detail.collections} collections · {detail.announcements} announcements
            </p>

            <section className="border-t border-[#EAEAEC] pt-3">
              <h3 className="compact-section-title">Store &amp; owner</h3>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
                <div><dt className="compact-label">Owner</dt><dd className="compact-value">{detail.store.user.name || "Unnamed"}</dd></div>
                <div><dt className="compact-label">Contact</dt><dd className="compact-value">{detail.store.user.email || detail.store.user.phone || "No contact"}</dd></div>
                <div><dt className="compact-label">Account</dt><dd className="compact-value">{detail.store.user.isActive ? "Active" : "Disabled"}</dd></div>
                <div><dt className="compact-label">Visibility</dt><dd className="compact-value">{detail.store.isPublished ? "Published" : "Hidden"}</dd></div>
                <div><dt className="compact-label">Category</dt><dd className="compact-value">{detail.store.businessCategory || "—"}</dd></div>
                <div><dt className="compact-label">City</dt><dd className="compact-value">{detail.store.city || "—"}</dd></div>
                {detail.store.tagline ? <div className="col-span-2"><dt className="compact-label">Tagline</dt><dd className="compact-value">{detail.store.tagline}</dd></div> : null}
              </dl>
              {detail.store.verificationNotes ? (
                <p className="mt-2 rounded-[4px] bg-[#FFF7F9] px-2.5 py-2 text-[12px] text-[#A32849]">Internal note: {detail.store.verificationNotes}</p>
              ) : null}
            </section>

            <section className="border-t border-[#EAEAEC] pt-3">
              <h3 className="compact-section-title">Verification</h3>
              {detail.verification ? (
                <div className="mt-2 rounded-[4px] border border-[#EAEAEC] p-2.5">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-[#282C3F]">
                    <ShieldCheck size={13} aria-hidden /> {prettyStatus(detail.verification.status)} · {detail.verification.businessName}
                  </p>
                  <p className="mt-1 text-[11.5px] text-[#5F636E]">{detail.verification.businessType} · submitted {formatDate(detail.verification.submittedAt)}</p>
                  {detail.verification.documentUrl ? <a href={detail.verification.documentUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[11.5px] font-bold text-[#C21847] underline">Open document</a> : null}
                  {detail.verification.note ? <p className="mt-1 text-[11.5px] text-[#535766]">{detail.verification.note}</p> : null}
                  {detail.verification.decisionNote ? <p className="mt-1 text-[11.5px] text-[#535766]">Decision note: {detail.verification.decisionNote}</p> : null}
                  {detail.verification.status === "PENDING" ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => void act(`/api/admin/stores/${detail.store.id}/verification`, "POST", { decision: "APPROVED", note: note.trim() || undefined }, "verify-approve")} disabled={busy === "verify-approve"} className="compact-btn compact-btn-primary">
                        <Check size={12} aria-hidden /> Approve
                      </button>
                      <button type="button" onClick={() => void act(`/api/admin/stores/${detail.store.id}/verification`, "POST", { decision: "REJECTED", note: note.trim() || undefined }, "verify-reject")} disabled={busy === "verify-reject"} className="compact-btn compact-btn-danger">
                        <X size={12} aria-hidden /> Reject
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : <p className="mt-2 rounded-[4px] bg-[#FAFAFB] px-2.5 py-2 text-[11.5px] text-[#5F636E]">No verification request submitted yet.</p>}
              <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Decision / moderation note (seller-visible on rejection)" className="compact-input mt-2 text-[12px]" />
            </section>

            <section className="border-t border-[#EAEAEC] pt-3">
              <h3 className="compact-section-title">Store status</h3>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {(["APPROVED", "SUSPENDED", "RESTRICTED", "CLOSED"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => void act(`/api/admin/stores/${detail.store.id}/status`, "PATCH", { status: value, note: note.trim() || undefined }, `status-${value}`)}
                    disabled={busy === `status-${value}` || detail.store.status === value}
                    className="compact-btn disabled:opacity-40"
                  >
                    {value === "APPROVED" ? <RotateCcw size={12} aria-hidden /> : value === "SUSPENDED" ? <Ban size={12} aria-hidden /> : null} {prettyStatus(value)}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-[#5F636E]">Suspension, restriction and closure hide the public storefront immediately.</p>
            </section>

            <section className="border-t border-[#EAEAEC] pt-3">
              <h3 className="compact-section-title">Commission</h3>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <label className="text-[11px] font-semibold text-[#535766]">
                  Commission %
                  <input value={commission} onChange={(event) => setCommission(event.target.value)} type="number" min={0} max={50} step={0.1} className="compact-input mt-1 w-24 text-[12px]" />
                </label>
                <button type="button" onClick={() => void act(`/api/admin/stores/${detail.store.id}/commission`, "PATCH", { commissionRateBps: Math.round(Number(commission) * 100) }, "commission")} disabled={busy === "commission"} className="compact-btn compact-btn-primary">
                  Save commission
                </button>
                <span className="text-[11px] text-[#5F636E]">Current: {(detail.store.commissionRateBps / 100).toFixed(2)}%</span>
              </div>
            </section>

            <section className="border-t border-[#EAEAEC] pt-3">
              <h3 className="compact-section-title">Policies ({detail.policies.length})</h3>
              <div className="mt-2 space-y-1">
                {detail.policies.length ? detail.policies.map((policy) => (
                  <details key={policy.id} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-2 text-[11.5px]">
                    <summary className="font-bold text-[#282C3F]">{prettyStatus(policy.type)} {policy.isActive ? "" : "(hidden)"}</summary>
                    <p className="mt-1 whitespace-pre-line text-[#535766]">{policy.content}</p>
                  </details>
                )) : <p className="text-[11.5px] text-[#5F636E]">No policies written.</p>}
              </div>
            </section>

            <section className="border-t border-[#EAEAEC] pt-3">
              <h3 className="compact-section-title">Verification history</h3>
              <ul className="mt-1 divide-y divide-[#F1F1F3] text-[11.5px]">
                {detail.verificationHistory.map((row) => (
                  <li key={row.id} className="flex justify-between gap-2 py-1.5">
                    <span className="text-[#535766]">{formatDate(row.submittedAt)}{row.decisionNote ? ` · ${row.decisionNote}` : ""}</span>
                    <span className="shrink-0 font-bold text-[#282C3F]">{prettyStatus(row.status)}</span>
                  </li>
                ))}
                {detail.verificationHistory.length === 0 ? <li className="py-1.5 text-[#5F636E]">No history.</li> : null}
              </ul>
            </section>
          </>
        ) : null}
      </DetailsDrawer>
    </div>
  );
}
