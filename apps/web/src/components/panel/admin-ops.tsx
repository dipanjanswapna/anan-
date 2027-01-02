"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, FileText, RefreshCw } from "lucide-react";
import { DataTable } from "./data-table";
import { panelFetch, prettyStatus, taka } from "./panel-lib";
import { BarChart, DateRangePresets, EmptyState, FieldError, KpiCard, ModalForm, PageHeader, PrintButton, SkeletonRows, StatusPill, fieldClass } from "./panel-ui";
import { DetailsDrawer } from "@/components/ui/details-drawer";
import { toast } from "@/components/toast";

type AdminOrder = { id: string; status: string; paymentMethod: string; paymentStatus: string;
  totalPaisa: string; createdAt: string; priority: string; tags: string[]; assignee: string | null;
  user: { id: string; name: string | null; phone: string | null };
  sellerOrders: Array<{ id: string; status: string; seller: { storeName: string } }>;
  _count: { items: number } };
type OrderDetail = {
  order: Omit<AdminOrder, "sellerOrders"> & { subtotalPaisa: string; deliveryFeePaisa: string; discountPaisa: string;
    addressSnapshot: Record<string, unknown>;
    items: Array<{ id: string; productNameEn: string; quantity: number; lineTotalPaisa: string }>;
    sellerOrders: Array<{ id: string; status: string; subtotalPaisa: string;
      seller: { storeName: string }; shipment: { courierName: string; trackingNumber: string; status: string } | null }>;
    events: Array<{ id: string; eventType: string; note: string | null; actorRole: string; createdAt: string }> };
  notes: Array<{ id: string; metadata: { note?: string; tags?: string[]; priority?: string; assignee?: string };
    createdAt: string; actor: string }>;
};

const ORDER_FILTERS = ["ALL", "PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"];
const PAYMENTS = ["ALL", "CASH_ON_DELIVERY", "SSLCOMMERZ", "BKASH", "BKASH_MERCHANT", "NAGAD", "ROCKET", "UPAY"];

export function AdminOrdersPanel() {
  const [rows, setRows] = useState<AdminOrder[]>([]);
  const [counts, setCounts] = useState<Array<{ status: string; count: number }>>([]);
  const [status, setStatus] = useState("ALL");
  const [payment, setPayment] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [note, setNote] = useState("");
  const [tags, setTags] = useState("");
  const [priority, setPriority] = useState("NORMAL");
  const [assignee, setAssignee] = useState("");
  const [metaError, setMetaError] = useState("");

  const load = useCallback(async (s: string, p: string) => {
    setLoading(true); setError("");
    try {
      const data = await panelFetch<{ orders: AdminOrder[]; counts: typeof counts }>(
        `/api/panel/admin/orders?status=${s}&payment=${p}`);
      setRows(data.orders); setCounts(data.counts);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load orders."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(status, payment); }, [status, payment, load]);

  async function open(row: AdminOrder) {
    try {
      const data = await panelFetch<OrderDetail>(`/api/panel/admin/orders/${row.id}`);
      setDetail(data); setTags(data.order.tags.join(", ")); setPriority(data.order.priority);
      setAssignee(data.order.assignee ?? ""); setNote(""); setMetaError("");
    } catch (e) { toast(e instanceof Error ? e.message : "Could not open order.", "error"); }
  }
  async function saveMeta(ids: string[]) {
    if (!note.trim() && !tags.trim() && !assignee.trim() && priority === "NORMAL") {
      setMetaError("Add a note, tag, assignee or a non-normal priority."); return;
    }
    try {
      await panelFetch("/api/panel/admin/orders/meta", { method: "POST",
        body: JSON.stringify({ ids, note, tags: tags.split(",").map((t) => t.trim()).filter(Boolean), priority, assignee }) });
      toast(`Saved for ${ids.length} order(s).`);
      setNote(""); void load(status, payment);
      if (detail && ids.includes(detail.order.id)) void open(detail.order);
    } catch (e) { setMetaError(e instanceof Error ? e.message : "Could not save."); }
  }

  const metaForm = (ids: string[]) => (
    <span className="grid w-full gap-2">
      <span className="flex flex-wrap items-end gap-2">
        <span className="min-w-[200px] flex-1">
          <label className="compact-label" htmlFor="order-note">Internal note</label>
          <input id="order-note" className={fieldClass(metaError)} value={note}
            onChange={(e) => { setNote(e.target.value); setMetaError(""); }} placeholder="e.g. Customer asked for evening delivery" />
        </span>
        <span>
          <label className="compact-label" htmlFor="order-tags">Tags</label>
          <input id="order-tags" className="compact-input !w-36" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="vip, cod" />
        </span>
        <span>
          <label className="compact-label" htmlFor="order-priority">Priority</label>
          <select id="order-priority" className="compact-input !w-32" value={priority} onChange={(e) => setPriority(e.target.value)}>
            {["LOW", "NORMAL", "HIGH", "URGENT"].map((p) => <option key={p} value={p}>{prettyStatus(p)}</option>)}
          </select>
        </span>
        <span>
          <label className="compact-label" htmlFor="order-assignee">Assign to</label>
          <input id="order-assignee" className="compact-input !w-36" value={assignee}
            onChange={(e) => setAssignee(e.target.value)} placeholder="Staff name" />
        </span>
        <button type="button" className="compact-btn compact-btn-primary" onClick={() => void saveMeta(ids)}>Save</button>
      </span>
      <FieldError message={metaError} />
    </span>
  );

  return (
    <div className="compact-page grid gap-3">
      <PageHeader eyebrow="Marketplace" title="Orders"
        sub="Search, filter, prioritise and annotate every order. Sellers still accept and ship their own orders."
        actions={<>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/admin/export/orders"><Download size={13} aria-hidden /> Export CSV</a>
          <PrintButton />
          <button type="button" className="compact-btn" onClick={() => void load(status, payment)}><RefreshCw size={13} aria-hidden /> Refresh</button>
        </>} />
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {ORDER_FILTERS.slice(1).map((s) => (
          <button key={s} type="button" onClick={() => setStatus(s)}
            className={`compact-card p-2.5 text-left ${status === s ? "!border-[#D61C4E]" : ""}`} aria-pressed={status === s}>
            <p className="compact-label">{prettyStatus(s)}</p>
            <p className="text-[18px] font-extrabold text-[#282C3F]">{counts.find((c) => c.status === s)?.count ?? 0}</p>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="compact-tabs" role="tablist" aria-label="Order status">
          {ORDER_FILTERS.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={status === s} className="compact-tab" onClick={() => setStatus(s)}>
              {s === "ALL" ? "All orders" : prettyStatus(s)}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#535766]">
          Payment
          <select className="compact-input !w-40 !min-h-[32px]" value={payment} onChange={(e) => setPayment(e.target.value)}>
            {PAYMENTS.map((p) => <option key={p} value={p}>{p === "ALL" ? "All methods" : prettyStatus(p)}</option>)}
          </select>
        </label>
      </div>
      <DataTable storageKey="admin-orders" rows={rows} loading={loading} error={error}
        searchText={(r) => `${r.id} ${r.user.name ?? ""} ${r.user.phone ?? ""} ${r.tags.join(" ")} ${r.assignee ?? ""}`}
        onRowClick={(r) => void open(r)} emptyTitle="No orders in this view"
        columns={[
          { key: "order", label: "Order", sortValue: (r) => r.createdAt, csvValue: (r) => r.id,
            render: (r) => <span><span className="compact-row-title">#{r.id.slice(-8).toUpperCase()}</span>
              <span className="compact-row-sub block">{new Date(r.createdAt).toLocaleString("en-BD")} · {r._count.items} item(s)</span></span> },
          { key: "customer", label: "Customer", sortValue: (r) => r.user.name ?? "", csvValue: (r) => r.user.name ?? "",
            render: (r) => <span>{r.user.name ?? "Customer"}<span className="compact-row-sub block">{r.user.phone ?? ""}</span></span> },
          { key: "stores", label: "Stores", csvValue: (r) => r.sellerOrders.map((s) => s.seller.storeName).join("; "),
            render: (r) => r.sellerOrders.map((s) => s.seller.storeName).join(", ") },
          { key: "total", label: "Total", sortValue: (r) => Number(r.totalPaisa), csvValue: (r) => taka(r.totalPaisa),
            render: (r) => <b>{taka(r.totalPaisa)}</b> },
          { key: "payment", label: "Payment", csvValue: (r) => r.paymentMethod,
            render: (r) => <span>{prettyStatus(r.paymentMethod)}<span className="compact-row-sub block">{prettyStatus(r.paymentStatus)}</span></span> },
          { key: "status", label: "Status", csvValue: (r) => r.status, render: (r) => <StatusPill status={r.status} /> },
          { key: "priority", label: "Priority", sortValue: (r) => r.priority, csvValue: (r) => r.priority,
            render: (r) => <span className={`compact-badge ${r.priority === "URGENT" ? "is-danger" : r.priority === "HIGH" ? "is-warn" : ""}`}>{prettyStatus(r.priority)}</span> },
          { key: "tags", label: "Tags / assignee", hideable: true,
            render: (r) => <span>{r.tags.map((t) => <span key={t} className="compact-badge mr-1">{t}</span>)}
              {r.assignee ? <span className="compact-row-sub block">→ {r.assignee}</span> : null}</span> },
        ]}
        bulkActions={(selected) => metaForm(selected.map((s) => s.id))}
        rowActions={(r) => (
          <span className="flex justify-end gap-1">
            <Link className="compact-btn" href={`/admin/orders/${encodeURIComponent(r.id)}/invoice`}>
              <FileText size={12} aria-hidden /> Invoice
            </Link>
            <button type="button" className="compact-btn" onClick={() => void open(r)}>Details</button>
          </span>
        )} />
      <DetailsDrawer open={Boolean(detail)} onClose={() => setDetail(null)}
        title={detail ? `Order #${detail.order.id.slice(-8).toUpperCase()}` : "Order"}
        subtitle={detail ? `${detail.order.user.name ?? "Customer"} · ${detail.order.user.phone ?? ""}` : undefined}
        badge={detail ? <StatusPill status={detail.order.status} /> : undefined}
        footer={detail ? <Link className="compact-btn" href={`/admin/orders/${encodeURIComponent(detail.order.id)}/invoice`}>Open invoice</Link> : undefined}>
        {detail ? (
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-2 text-[12px]">
              <p>Subtotal<br /><b>{taka(detail.order.subtotalPaisa)}</b></p>
              <p>Delivery<br /><b>{taka(detail.order.deliveryFeePaisa)}</b></p>
              <p>Discount<br /><b>{taka(detail.order.discountPaisa)}</b></p>
              <p>Total<br /><b>{taka(detail.order.totalPaisa)}</b></p>
            </div>
            <section>
              <h3 className="compact-section-title">Items</h3>
              {detail.order.items.map((i) => (
                <p key={i.id} className="flex justify-between border-b border-[#F1F1F3] py-1.5 text-[12px]">
                  <span>{i.productNameEn} × {i.quantity}</span><b>{taka(i.lineTotalPaisa)}</b>
                </p>
              ))}
            </section>
            <section>
              <h3 className="compact-section-title">Seller fulfilment</h3>
              {detail.order.sellerOrders.map((s) => (
                <p key={s.id} className="py-1 text-[12px] text-[#535766]">
                  <b className="text-[#282C3F]">{s.seller.storeName}</b> · {prettyStatus(s.status)} · {taka(s.subtotalPaisa)}
                  {s.shipment ? <span className="block">{s.shipment.courierName} · {s.shipment.trackingNumber} · {prettyStatus(s.shipment.status)}</span> : null}
                </p>
              ))}
            </section>
            <section>
              <h3 className="compact-section-title">Timeline</h3>
              {detail.order.events.length ? detail.order.events.map((e) => (
                <p key={e.id} className="py-1 text-[11.5px] text-[#535766]">
                  <b className="text-[#282C3F]">{prettyStatus(e.eventType)}</b> · {e.actorRole} · {new Date(e.createdAt).toLocaleString("en-BD")}
                  {e.note ? <span className="block">{e.note}</span> : null}
                </p>
              )) : <p className="compact-sub">No events recorded.</p>}
            </section>
            <section className="grid gap-2">
              <h3 className="compact-section-title">Internal note, tags & assignment</h3>
              {metaForm([detail.order.id])}
              {detail.notes.map((n) => (
                <p key={n.id} className="rounded-[4px] bg-[#FAFAFB] p-2 text-[11.5px] text-[#535766]">
                  <b className="text-[#282C3F]">{n.actor}</b> · {new Date(n.createdAt).toLocaleString("en-BD")}<br />
                  {n.metadata.note ?? [n.metadata.priority, n.metadata.assignee, n.metadata.tags?.join(", ")].filter(Boolean).join(" · ")}
                </p>
              ))}
            </section>
          </div>
        ) : null}
      </DetailsDrawer>
    </div>
  );
}

type AuditRow = { id: string; action: string; targetType: string; targetId: string;
  metadata: unknown; createdAt: string; actor: { name: string | null; email: string | null; role: string } | null };

export function AdminAuditPanel() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [actions, setActions] = useState<Array<{ action: string; count: number }>>([]);
  const [action, setAction] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async (a: string) => {
    setLoading(true); setError("");
    try {
      const data = await panelFetch<{ items: AuditRow[]; actions: typeof actions }>(
        `/api/panel/admin/audit${a ? `?action=${encodeURIComponent(a)}` : ""}`);
      setRows(data.items); setActions(data.actions);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load the audit log."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(action); }, [action, load]);
  return (
    <div className="compact-page grid gap-3">
      <PageHeader eyebrow="Platform" title="Server audit log"
        sub="Real append-only entries written by the API. Search by actor, action or target."
        actions={<>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/admin/export/audit"><Download size={13} aria-hidden /> Export CSV</a>
          <PrintButton />
        </>} />
      <div className="compact-tabs" role="tablist" aria-label="Audit action filter">
        <button type="button" role="tab" aria-selected={!action} className="compact-tab" onClick={() => setAction("")}>All actions</button>
        {actions.slice(0, 8).map((a) => (
          <button key={a.action} type="button" role="tab" aria-selected={action === a.action} className="compact-tab"
            onClick={() => setAction(a.action)}>{a.action} ({a.count})</button>
        ))}
      </div>
      <DataTable storageKey="admin-audit" rows={rows} loading={loading} error={error} perPage={25}
        searchText={(r) => `${r.action} ${r.targetType} ${r.targetId} ${r.actor?.name ?? ""} ${r.actor?.email ?? ""}`}
        emptyTitle="No audit entries match"
        columns={[
          { key: "when", label: "When", sortValue: (r) => r.createdAt, csvValue: (r) => r.createdAt,
            render: (r) => new Date(r.createdAt).toLocaleString("en-BD") },
          { key: "actor", label: "Actor", csvValue: (r) => r.actor?.email ?? "",
            render: (r) => <span>{r.actor?.name ?? r.actor?.email ?? "System"}
              {r.actor ? <span className="compact-row-sub block">{r.actor.role}</span> : null}</span> },
          { key: "action", label: "Action", sortValue: (r) => r.action, csvValue: (r) => r.action,
            render: (r) => <span className="compact-badge is-info">{r.action}</span> },
          { key: "target", label: "Target", csvValue: (r) => `${r.targetType}:${r.targetId}`,
            render: (r) => <span>{r.targetType}<span className="compact-row-sub block break-all">{r.targetId}</span></span> },
          { key: "meta", label: "Detail", hideable: true,
            render: (r) => <span className="compact-row-sub block max-w-[280px] truncate">
              {r.metadata ? JSON.stringify(r.metadata) : "—"}</span> },
        ]} />
    </div>
  );
}

type Analytics = {
  days: number;
  funnel: { orders: number; delivered: number; cancelled: number; returns: number;
    deliveryRatePct: number; cancelRatePct: number; returnRatePct: number };
  topStores: Array<{ store: string; orders: number; revenuePaisa: string }>;
  topProducts: Array<{ productId: string; name: string; quantity: number; revenuePaisa: string }>;
  topCustomers: Array<{ customer: string; orders: number; spendPaisa: string }>;
  deliveryPerformance: Array<{ courier: string; total: number; delivered: number; failed: number; successRatePct: number }>;
  reviewRatings: Array<{ rating: number; count: number }>;
};

export function AdminAnalyticsPanel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void panelFetch<Analytics>(`/api/panel/admin/analytics?days=${days}`)
      .then(setData).catch((e) => setError(e instanceof Error ? e.message : "Could not load analytics."));
  }, [days]);
  if (!data) return error
    ? <p role="alert" className="text-[12px] font-semibold text-[#BE123C]">{error}</p>
    : <div className="compact-card"><SkeletonRows rows={4} /></div>;
  const board = (title: string, rows: Array<[string, string]>) => (
    <section className="compact-card p-3">
      <h3 className="compact-section-title">{title}</h3>
      {rows.length ? (
        <ol className="mt-2 grid gap-1.5">
          {rows.map(([name, value], i) => (
            <li key={`${name}-${i}`} className="flex items-center justify-between gap-2 text-[12px]">
              <span className="min-w-0 truncate"><b className="text-[#C21847]">{i + 1}.</b> {name}</span>
              <b className="shrink-0">{value}</b>
            </li>
          ))}
        </ol>
      ) : <EmptyState title="No data in this period" />}
    </section>
  );
  return (
    <section className="grid gap-3" aria-label="Marketplace analytics">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DateRangePresets days={days} onChange={setDays} />
        <span className="flex gap-1.5">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/admin/export/settlements"><Download size={13} aria-hidden /> Settlements CSV</a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/admin/export/cod"><Download size={13} aria-hidden /> COD CSV</a>
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        <KpiCard label="Orders" value={String(data.funnel.orders)} hint={`${data.funnel.delivered} delivered`} />
        <KpiCard label="Delivery rate" value={`${data.funnel.deliveryRatePct}%`} hint="of orders in period" />
        <KpiCard label="Cancel rate" value={`${data.funnel.cancelRatePct}%`} hint={`${data.funnel.cancelled} cancelled`} />
        <KpiCard label="Return rate" value={`${data.funnel.returnRatePct}%`} hint={`${data.funnel.returns} returns vs delivered`} />
      </div>
      <div className="grid gap-3 xl:grid-cols-3">
        {board("Top stores", data.topStores.map((s) => [s.store, `${taka(s.revenuePaisa)} · ${s.orders}`]))}
        {board("Top products", data.topProducts.map((p) => [p.name, `${taka(p.revenuePaisa)} · ${p.quantity}`]))}
        {board("Top customers", data.topCustomers.map((c) => [c.customer, `${taka(c.spendPaisa)} · ${c.orders}`]))}
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <section className="compact-card p-3">
          <h3 className="compact-section-title">Delivery performance by courier</h3>
          {data.deliveryPerformance.length ? (
            <ul className="mt-2 divide-y divide-[#F1F1F3]">
              {data.deliveryPerformance.map((d) => (
                <li key={d.courier} className="flex flex-wrap justify-between gap-2 py-1.5 text-[12px]">
                  <b>{d.courier}</b>
                  <span className="text-[#535766]">{d.delivered}/{d.total} delivered · {d.failed} failed · <b className="text-[#282C3F]">{d.successRatePct}%</b></span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No shipments in this period" />}
        </section>
        <section className="compact-card p-3">
          <h3 className="compact-section-title">Review ratings</h3>
          {data.reviewRatings.length ? (
            <BarChart data={[5, 4, 3, 2, 1].map((rating) => ({
              label: `${rating}★`, value: data.reviewRatings.find((r) => r.rating === rating)?.count ?? 0 }))} />
          ) : <EmptyState title="No reviews in this period" />}
        </section>
      </div>
    </section>
  );
}

export function AdminBroadcastPanel() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [audience, setAudience] = useState("sellers");
  const [errors, setErrors] = useState<{ title?: string; message?: string }>({});
  const [busy, setBusy] = useState(false);

  async function send() {
    const next: typeof errors = {};
    if (!title.trim()) next.title = "Give the announcement a title.";
    if (!message.trim()) next.message = "Write the message sellers will read.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const data = await panelFetch<{ sent: number }>("/api/panel/admin/notifications/broadcast",
        { method: "POST", body: JSON.stringify({ title, message, audience }) });
      toast(`Announcement sent to ${data.sent} ${audience === "sellers" ? "approved seller(s)" : "admin inbox"}.`);
      setOpen(false); setTitle(""); setMessage("");
    } catch (e) { toast(e instanceof Error ? e.message : "Could not send.", "error"); }
    finally { setBusy(false); }
  }
  async function markAll() {
    try {
      const data = await panelFetch<{ marked: number }>("/api/panel/admin/notifications/mark-all", { method: "POST" });
      toast(data.marked ? `${data.marked} notification(s) marked read.` : "Everything was already read.");
      window.location.reload();
    } catch (e) { toast(e instanceof Error ? e.message : "Could not mark all read.", "error"); }
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      <button type="button" className="compact-btn" onClick={() => void markAll()}>Mark all read</button>
      <button type="button" className="compact-btn compact-btn-primary" onClick={() => setOpen(true)}>Broadcast announcement</button>
      {open ? (
        <ModalForm title="Broadcast announcement" onClose={() => setOpen(false)} footer={<>
          <button type="button" className="compact-btn" onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" className="compact-btn compact-btn-primary" disabled={busy} onClick={() => void send()}>
            {busy ? "Sending…" : "Send announcement"}
          </button>
        </>}>
          <div>
            <label className="compact-label" htmlFor="bc-audience">Audience</label>
            <select id="bc-audience" className="compact-input" value={audience} onChange={(e) => setAudience(e.target.value)}>
              <option value="sellers">All approved sellers (in-app)</option>
              <option value="admin">Admin inbox only</option>
            </select>
          </div>
          <div>
            <label className="compact-label" htmlFor="bc-title">Title</label>
            <input id="bc-title" className={fieldClass(errors.title)} value={title}
              onChange={(e) => { setTitle(e.target.value); setErrors((p) => ({ ...p, title: undefined })); }}
              placeholder="e.g. Eid delivery cut-off" aria-invalid={Boolean(errors.title)} />
            <FieldError message={errors.title} />
          </div>
          <div>
            <label className="compact-label" htmlFor="bc-message">Message</label>
            <textarea id="bc-message" className={fieldClass(errors.message)} value={message}
              onChange={(e) => { setMessage(e.target.value); setErrors((p) => ({ ...p, message: undefined })); }}
              placeholder="What should sellers do, and by when?" aria-invalid={Boolean(errors.message)} />
            <FieldError message={errors.message} />
          </div>
          <p className="text-[11px] text-[#5F636E]">In-app only — this does not send email or SMS.</p>
        </ModalForm>
      ) : null}
    </span>
  );
}

type ReviewRow = { id: string; rating: number; title: string | null; body: string | null;
  status: string; createdAt: string; adminNote: string | null;
  user: { name: string | null; phone: string | null };
  product: { id: string; nameEn: string; seller?: { storeName: string } | null } };

export function AdminReviewsPanel() {
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [stats, setStats] = useState<{ total: number; average: number | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [list, s] = await Promise.all([
        panelFetch<{ reviews: ReviewRow[] }>("/api/admin/reviews"),
        panelFetch<{ total: number; average: number | null }>("/api/panel/admin/reviews/stats"),
      ]);
      setRows(list.reviews ?? []); setStats(s);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load reviews."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function bulk(selected: ReviewRow[], clear: () => void, action: "publish" | "hide") {
    try {
      await panelFetch("/api/panel/admin/reviews/bulk", { method: "POST",
        body: JSON.stringify({ ids: selected.map((s) => s.id), action }) });
      toast(`${selected.length} review(s) ${action === "hide" ? "hidden" : "published"}.`);
      clear(); void load();
    } catch (e) { toast(e instanceof Error ? e.message : "Bulk moderation failed.", "error"); }
  }
  return (
    <div className="compact-page grid gap-3">
      <PageHeader eyebrow="Marketplace" title="Review moderation"
        sub={stats ? `${stats.total} reviews · average ${stats.average ?? "—"}★. Select rows to publish or hide in bulk.` : "Publish or hide buyer reviews."}
        actions={<button type="button" className="compact-btn" onClick={() => void load()}><RefreshCw size={13} aria-hidden /> Refresh</button>} />
      <DataTable storageKey="admin-reviews" rows={rows} loading={loading} error={error}
        searchText={(r) => `${r.product.nameEn} ${r.user.name ?? ""} ${r.title ?? ""} ${r.body ?? ""}`}
        emptyTitle="No reviews yet"
        columns={[
          { key: "rating", label: "Rating", sortValue: (r) => r.rating, csvValue: (r) => String(r.rating),
            render: (r) => <span className="font-extrabold text-[#B45309]">{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span> },
          { key: "review", label: "Review", csvValue: (r) => r.body ?? "",
            render: (r) => <span><span className="compact-row-title">{r.title ?? "No title"}</span>
              <span className="compact-row-sub block max-w-[420px]">{r.body ?? ""}</span>
              {r.adminNote ? <span className="compact-row-sub block">Admin note: {r.adminNote}</span> : null}</span> },
          { key: "product", label: "Product / store", csvValue: (r) => r.product.nameEn,
            render: (r) => <span>{r.product.nameEn}<span className="compact-row-sub block">{r.product.seller?.storeName ?? ""}</span></span> },
          { key: "customer", label: "Customer", render: (r) => r.user.name ?? r.user.phone ?? "Customer" },
          { key: "status", label: "Status", csvValue: (r) => r.status, render: (r) => <StatusPill status={r.status} /> },
          { key: "when", label: "When", sortValue: (r) => r.createdAt,
            render: (r) => new Date(r.createdAt).toLocaleDateString("en-BD") },
        ]}
        bulkActions={(selected, clear) => (
          <span className="flex gap-1.5">
            <button type="button" className="compact-btn" onClick={() => void bulk(selected, clear, "publish")}>Publish selected</button>
            <button type="button" className="compact-btn compact-btn-danger" onClick={() => void bulk(selected, clear, "hide")}>Hide selected</button>
          </span>
        )}
        rowActions={(r) => (
          <button type="button" className="compact-btn"
            onClick={() => void bulk([r], () => undefined, r.status === "HIDDEN" ? "publish" : "hide")}>
            {r.status === "HIDDEN" ? "Publish" : "Hide"}
          </button>
        )} />
    </div>
  );
}
