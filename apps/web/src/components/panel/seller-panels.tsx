"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { CheckCircle2, Circle, Copy, Download, MessageSquare, RefreshCw } from "lucide-react";
import { DataTable } from "./data-table";
import { panelFetch, prettyStatus, taka } from "./panel-lib";
import { BarChart, DateRangePresets, EmptyState, FieldError, KpiCard, PageHeader, PrintButton, SkeletonRows, StatusPill, fieldClass } from "./panel-ui";
import { confirmAction } from "@/components/confirm-dialog";
import { toast } from "@/components/toast";

type ChecklistItem = { key: string; label: string; done: boolean; href: string };

export function StoreChecklist({ items }: { items: ChecklistItem[] }) {
  const done = items.filter((i) => i.done).length;
  return (
    <section className="compact-card p-3" aria-label="Store setup checklist">
      <div className="flex items-center justify-between">
        <h2 className="compact-section-title">Store setup</h2>
        <span className="compact-badge is-info">{done}/{items.length} done</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#F1F1F3]" role="progressbar"
        aria-valuenow={done} aria-valuemax={items.length} aria-label="Setup progress">
        <div className="h-full bg-[#2F8A5B] transition-all" style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} />
      </div>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
        {items.map((item) => (
          <li key={item.key}>
            <Link href={item.href} className={`flex items-center gap-2 rounded-[4px] px-2 py-1.5 text-[12px] font-semibold hover:bg-[#FAFAFB] ${item.done ? "text-[#5F636E]" : "text-[#282C3F]"}`}>
              {item.done
                ? <CheckCircle2 size={14} className="shrink-0 text-[#2F8A5B]" aria-hidden />
                : <Circle size={14} className="shrink-0 text-[#D4D5D9]" aria-hidden />}
              <span className={item.done ? "line-through" : ""}>{item.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

type SellerDashboardData = {
  days: number; store: { name: string; slug: string };
  kpis: { revenuePaisa: string; revenueTrendPct: number | null; orders: number; ordersTrendPct: number | null;
    availablePaisa: string; upcomingPaisa: string; nextPayoutAt: string | null;
    unreadMessages: number; pendingReturns: number };
  series: Array<{ date: string; orders: number; revenuePaisa: string }>;
  lowStock: Array<{ id: string; nameEn: string; stockOnHand: number; status: string }>;
  checklist: ChecklistItem[];
  recentOrders: Array<{ id: string; status: string; subtotalPaisa: string; createdAt: string;
    items: Array<{ productNameEn: string; quantity: number }>; order: { user: { name: string | null } } }>;
};

export function SellerDashboardPanel() {
  const [days, setDays] = useState(14);
  const [data, setData] = useState<SellerDashboardData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void panelFetch<SellerDashboardData>(`/api/panel/seller/dashboard?days=${days}`)
      .then(setData).catch((e) => setError(e instanceof Error ? e.message : "Could not load your dashboard."));
  }, [days]);
  if (!data) return error
    ? <p role="alert" className="text-[12px] font-semibold text-[#BE123C]">{error}</p>
    : <div className="compact-card"><SkeletonRows rows={6} /></div>;
  return (
    <section className="grid gap-3" aria-label="Your store overview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DateRangePresets days={days} onChange={setDays} />
        <span className="flex gap-1.5">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/seller/export/orders"><Download size={13} aria-hidden /> Orders CSV</a>
          <PrintButton />
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        <KpiCard label={`Sales · ${days}d`} value={taka(data.kpis.revenuePaisa)} trendPct={data.kpis.revenueTrendPct}
          spark={data.series.map((s) => Number(s.revenuePaisa) / 100)} hint="vs previous period" />
        <KpiCard label={`Orders · ${days}d`} value={String(data.kpis.orders)} trendPct={data.kpis.ordersTrendPct}
          spark={data.series.map((s) => s.orders)} hint="vs previous period" href="/seller/orders" />
        <KpiCard label="Available to withdraw" value={taka(data.kpis.availablePaisa)}
          hint={data.kpis.nextPayoutAt ? `next release ${new Date(data.kpis.nextPayoutAt).toLocaleDateString("en-BD")}` : "no held balance"}
          href="/seller/finance" />
        <KpiCard label="Unread messages" value={String(data.kpis.unreadMessages)}
          hint={`${data.kpis.pendingReturns} return(s) waiting`} href="/seller/chat" />
      </div>
      <div className="grid gap-3 xl:grid-cols-3">
        <section className="compact-card p-3 xl:col-span-2">
          <h2 className="compact-section-title">Sales by day</h2>
          <p className="compact-sub">Your orders only, cancelled excluded</p>
          <div className="mt-2">
            <BarChart data={data.series.map((s) => ({ label: s.date.slice(5), value: Number(s.revenuePaisa) / 100 }))}
              format={(v) => taka(v * 100)} />
          </div>
        </section>
        <section className="compact-card p-3">
          <h2 className="compact-section-title">Low stock</h2>
          {data.lowStock.length ? (
            <ul className="mt-2 divide-y divide-[#F1F1F3]">
              {data.lowStock.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-1.5 text-[12px]">
                  <Link href={`/seller/products/${p.id}`} className="min-w-0 truncate font-semibold text-[#282C3F] hover:text-[#C21847]">{p.nameEn}</Link>
                  <span className={`compact-badge shrink-0 ${p.stockOnHand <= 0 ? "is-danger" : "is-warn"}`}>{p.stockOnHand} left</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="Stock looks healthy" sub="Nothing at or below 5 units." />}
        </section>
      </div>
      <StoreChecklist items={data.checklist} />
      <section className="compact-card p-3">
        <h2 className="compact-section-title">Recent orders</h2>
        {data.recentOrders.length ? (
          <ul className="mt-2 divide-y divide-[#F1F1F3]">
            {data.recentOrders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[12px]">
                <span className="min-w-0">
                  <b>#{o.id.slice(-8).toUpperCase()}</b> · {o.order.user.name ?? "Customer"} ·{" "}
                  <span className="text-[#535766]">{o.items.map((i) => `${i.productNameEn} × ${i.quantity}`).join(", ")}</span>
                </span>
                <span className="flex items-center gap-2"><StatusPill status={o.status} /><b>{taka(o.subtotalPaisa)}</b></span>
              </li>
            ))}
          </ul>
        ) : <EmptyState title="No orders yet" sub="Share your store link to get your first sale." />}
      </section>
    </section>
  );
}

type SellerProductRow = { id: string; nameEn: string; productCode: string; status: string; pricePaisa: string;
  stockOnHand: number; lowStockAlert: number; updatedAt: string;
  _count: { images: number; orderItems: number; reviews: number };
  seo: { score: number; missing: string[] } };

export function SellerProductsPanel() {
  const [rows, setRows] = useState<SellerProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pct, setPct] = useState("10");
  const [stock, setStock] = useState("");
  const [bulkError, setBulkError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await panelFetch<{ products: SellerProductRow[] }>("/api/panel/seller/products");
      setRows(data.products);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load products."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function bulk(selected: SellerProductRow[], clear: () => void, mode: "price" | "stock" | "hide" | "show") {
    const body: Record<string, unknown> = { ids: selected.map((s) => s.id) };
    if (mode === "price") {
      const value = Number.parseInt(pct, 10);
      if (!Number.isFinite(value) || value === 0) { setBulkError("Enter a non-zero percent, e.g. 10 or -5."); return; }
      body.priceAdjustPct = value;
    }
    if (mode === "stock") {
      const value = Number.parseInt(stock, 10);
      if (!Number.isFinite(value) || value < 0) { setBulkError("Stock must be 0 or more."); return; }
      body.stockSet = value;
    }
    if (mode === "hide") body.visibility = "HIDDEN";
    if (mode === "show") body.visibility = "PUBLIC";
    setBulkError("");
    try {
      await panelFetch("/api/panel/seller/products/bulk", { method: "POST", body: JSON.stringify(body) });
      toast(`Updated ${selected.length} product(s).`);
      clear(); void load();
    } catch (e) { toast(e instanceof Error ? e.message : "Bulk update failed.", "error"); }
  }
  async function duplicate(row: SellerProductRow) {
    const ok = await confirmAction({
      title: "Duplicate this product?",
      message: "A hidden draft copy is created with zero stock. Photos are not copied — add them on the new draft.",
      confirmLabel: "Duplicate as draft",
    });
    if (!ok) return;
    try {
      await panelFetch(`/api/panel/seller/products/${row.id}/duplicate`, { method: "POST" });
      toast("Draft copy created. Find it in your products list.");
      void load();
    } catch (e) { toast(e instanceof Error ? e.message : "Could not duplicate.", "error"); }
  }

  return (
    <section className="grid gap-3" aria-label="Bulk product tools">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="compact-section-title">Bulk tools & listing quality</h2>
          <p className="compact-sub">Select products to adjust prices or stock together. SEO score uses your real listing fields.</p>
        </div>
        <button type="button" className="compact-btn" onClick={() => void load()}><RefreshCw size={13} aria-hidden /> Refresh</button>
      </div>
      <DataTable storageKey="seller-products-panel" rows={rows} loading={loading} error={error}
        searchText={(r) => `${r.nameEn} ${r.productCode} ${r.status}`}
        emptyTitle="No products yet"
        columns={[
          { key: "name", label: "Product", sortValue: (r) => r.nameEn, csvValue: (r) => r.nameEn,
            render: (r) => <span><Link href={`/seller/products/${r.id}`} className="compact-row-title hover:text-[#C21847]">{r.nameEn}</Link>
              <span className="compact-row-sub block">{r.productCode} · {r._count.images} photo(s) · {r._count.orderItems} order line(s)</span></span> },
          { key: "status", label: "Status", csvValue: (r) => r.status, render: (r) => <StatusPill status={r.status} /> },
          { key: "price", label: "Price", sortValue: (r) => Number(r.pricePaisa), csvValue: (r) => taka(r.pricePaisa),
            render: (r) => <b>{taka(r.pricePaisa)}</b> },
          { key: "stock", label: "Stock", sortValue: (r) => r.stockOnHand, csvValue: (r) => String(r.stockOnHand),
            render: (r) => <span className={r.stockOnHand <= r.lowStockAlert ? "font-extrabold text-[#92400E]" : ""}>{r.stockOnHand}</span> },
          { key: "seo", label: "Listing score", sortValue: (r) => r.seo.score, csvValue: (r) => String(r.seo.score),
            render: (r) => (
              <span title={r.seo.missing.length ? `Missing: ${r.seo.missing.join(", ")}` : "Complete listing"}>
                <span className={`compact-badge ${r.seo.score >= 80 ? "is-ok" : r.seo.score >= 50 ? "is-warn" : "is-danger"}`}>{r.seo.score}/100</span>
                {r.seo.missing[0] ? <span className="compact-row-sub block">Add: {r.seo.missing[0]}</span> : null}
              </span>) },
        ]}
        bulkActions={(selected, clear) => (
          <span className="grid w-full gap-2">
            <span className="flex flex-wrap items-end gap-2">
              <span>
                <label className="compact-label" htmlFor="bulk-pct">Price change %</label>
                <input id="bulk-pct" inputMode="numeric" value={pct}
                  onChange={(e) => { setPct(e.target.value); setBulkError(""); }}
                  className={`${fieldClass(bulkError)} !w-24 !min-h-[32px]`} />
              </span>
              <button type="button" className="compact-btn" onClick={() => void bulk(selected, clear, "price")}>Apply price change</button>
              <span>
                <label className="compact-label" htmlFor="bulk-stock">Set stock</label>
                <input id="bulk-stock" inputMode="numeric" value={stock} placeholder="e.g. 20"
                  onChange={(e) => { setStock(e.target.value); setBulkError(""); }}
                  className={`${fieldClass(bulkError)} !w-24 !min-h-[32px]`} />
              </span>
              <button type="button" className="compact-btn" onClick={() => void bulk(selected, clear, "stock")}>Set stock</button>
              <button type="button" className="compact-btn" onClick={() => void bulk(selected, clear, "hide")}>Hide from store</button>
              <button type="button" className="compact-btn" onClick={() => void bulk(selected, clear, "show")}>Show in store</button>
            </span>
            <FieldError message={bulkError} />
          </span>
        )}
        rowActions={(r) => (
          <span className="flex justify-end gap-1">
            <Link className="compact-btn" href={`/seller/products/${r.id}`}>Edit</Link>
            <button type="button" className="compact-btn" onClick={() => void duplicate(r)}>Duplicate</button>
          </span>
        )} />
    </section>
  );
}

type PayoutCalendar = {
  releases: Array<{ date: string; amountPaisa: string }>;
  payouts: Array<{ id: string; status: string; amountPaisa: string; method: string; requestedAt: string; paidAt: string | null }>;
};

export function SellerFinanceExtras() {
  const [data, setData] = useState<PayoutCalendar | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void panelFetch<PayoutCalendar>("/api/panel/seller/payout-calendar")
      .then(setData).catch((e) => setError(e instanceof Error ? e.message : "Could not load payout calendar."));
  }, []);
  if (!data) return error
    ? <p role="alert" className="text-[12px] font-semibold text-[#BE123C]">{error}</p>
    : <div className="compact-card"><SkeletonRows rows={3} /></div>;
  return (
    <section className="grid gap-3" aria-label="Payout calendar and exports">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="compact-section-title">Payout calendar</h2>
          <p className="compact-sub">Held earnings release on these dates (settlement hold applies).</p>
        </div>
        <span className="flex gap-1.5">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/seller/export/finance"><Download size={13} aria-hidden /> Finance CSV</a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/seller/export/orders"><Download size={13} aria-hidden /> Orders CSV</a>
          <PrintButton />
        </span>
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <section className="compact-card p-3">
          <h3 className="compact-section-title">Upcoming releases</h3>
          {data.releases.length ? (
            <ul className="mt-2 divide-y divide-[#F1F1F3]">
              {data.releases.map((r) => (
                <li key={r.date} className="flex justify-between py-1.5 text-[12px]">
                  <span>{new Date(`${r.date}T00:00:00`).toLocaleDateString("en-BD", { weekday: "short", day: "numeric", month: "short" })}</span>
                  <b>{taka(r.amountPaisa)}</b>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="Nothing on hold" sub="Delivered earnings will show their release dates here." />}
        </section>
        <section className="compact-card p-3">
          <h3 className="compact-section-title">Payout history</h3>
          {data.payouts.length ? (
            <ul className="mt-2 divide-y divide-[#F1F1F3]">
              {data.payouts.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2 py-1.5 text-[12px]">
                  <span>{prettyStatus(p.method)} · {new Date(p.requestedAt).toLocaleDateString("en-BD")}</span>
                  <span className="flex items-center gap-2"><StatusPill status={p.status} /><b>{taka(p.amountPaisa)}</b></span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No payouts yet" />}
        </section>
      </div>
    </section>
  );
}

export function SellerStoreShare() {
  const [share, setShare] = useState<{ storeName: string; url: string; shareText: string } | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    void (async () => {
      try {
        const [s, c] = await Promise.all([
          panelFetch<{ storeName: string; url: string; shareText: string }>("/api/panel/seller/store-share"),
          panelFetch<{ items: ChecklistItem[] }>("/api/panel/seller/checklist"),
        ]);
        setShare(s); setChecklist(c.items);
        setQr(await QRCode.toDataURL(s.url, { width: 220, margin: 1 }));
      } catch (e) { setError(e instanceof Error ? e.message : "Could not load store share tools."); }
    })();
  }, []);
  if (error) return <p role="alert" className="text-[12px] font-semibold text-[#BE123C]">{error}</p>;
  if (!share) return <div className="compact-card"><SkeletonRows rows={3} /></div>;
  const wa = `https://wa.me/?text=${encodeURIComponent(share.shareText)}`;
  const fb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(share.url)}`;
  return (
    <section className="grid gap-3" aria-label="Share your store">
      <div className="grid gap-3 xl:grid-cols-2">
        <section className="compact-card flex flex-wrap items-center gap-4 p-3">
          {qr ? (
            <img src={qr} alt={`QR code for ${share.storeName} store page`} width={132} height={132}
              className="rounded-[4px] border border-[#EAEAEC]" />
          ) : null}
          <div className="min-w-[220px] flex-1">
            <h2 className="compact-section-title">Share your store</h2>
            <p className="compact-sub">Print the QR for your shop counter, or share the link anywhere.</p>
            <p className="mt-2 break-all rounded-[4px] bg-[#FAFAFB] p-2 text-[12px] font-semibold text-[#282C3F]">{share.url}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button type="button" className="compact-btn" onClick={() => {
                void navigator.clipboard?.writeText(share.url).then(() => toast("Store link copied."));
              }}><Copy size={13} aria-hidden /> Copy link</button>
              <a className="compact-btn" href={wa} target="_blank" rel="noreferrer">WhatsApp</a>
              <a className="compact-btn" href={fb} target="_blank" rel="noreferrer">Facebook</a>
              {qr ? <a className="compact-btn" href={qr} download="anan-store-qr.png"><Download size={13} aria-hidden /> QR PNG</a> : null}
            </div>
          </div>
        </section>
        <StoreChecklist items={checklist} />
      </div>
    </section>
  );
}

export function SellerCannedReplies() {
  const [replies, setReplies] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const load = useCallback(async () => {
    try {
      const data = await panelFetch<{ replies: string[] }>("/api/panel/seller/canned-replies");
      setReplies(data.replies); setDraft(data.replies.join("\n"));
    } catch { /* chat still works without canned replies */ }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function save() {
    const list = draft.split("\n").map((r) => r.trim()).filter(Boolean);
    if (!list.length) { setError("Write at least one reply, one per line."); return; }
    setError("");
    try {
      await panelFetch("/api/panel/seller/canned-replies", { method: "POST", body: JSON.stringify({ replies: list }) });
      toast("Canned replies saved."); setEditing(false); void load();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save replies."); }
  }
  return (
    <section className="compact-card mb-3 p-3" aria-label="Canned replies">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#282C3F]">
          <MessageSquare size={14} aria-hidden /> Canned replies
        </h2>
        <button type="button" className="compact-btn" onClick={() => setEditing((v) => !v)}>
          {editing ? "Close editor" : "Edit replies"}
        </button>
      </div>
      <p className="compact-sub">Tap a reply to copy it, then paste into the conversation.</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {replies.map((reply) => (
          <button key={reply} type="button" className="compact-btn !h-auto max-w-full whitespace-normal py-1.5 text-left"
            onClick={() => { void navigator.clipboard?.writeText(reply).then(() => toast("Reply copied — paste it in chat.")); }}>
            {reply}
          </button>
        ))}
      </div>
      {editing ? (
        <div className="mt-3 grid gap-2">
          <label className="compact-label" htmlFor="canned-draft">One reply per line</label>
          <textarea id="canned-draft" className={`${fieldClass(error)} !min-h-[120px]`} value={draft}
            onChange={(e) => { setDraft(e.target.value); setError(""); }} aria-invalid={Boolean(error)} />
          <FieldError message={error} />
          <button type="button" className="compact-btn compact-btn-primary justify-self-start" onClick={() => void save()}>
            Save canned replies
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function SellerOrdersToolbar() {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p className="compact-sub">Accept, pack and ship from the list below. Export for your own records any time.</p>
      <span className="flex gap-1.5">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/seller/export/orders"><Download size={13} aria-hidden /> Orders CSV</a>
        <PrintButton label="Print orders" />
      </span>
    </div>
  );
}

export function SellerPageIntro({ eyebrow, title, sub }: { eyebrow: string; title: string; sub: string }) {
  return <PageHeader eyebrow={eyebrow} title={title} sub={sub} />;
}
