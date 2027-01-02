"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, RefreshCw } from "lucide-react";
import { DataTable } from "./data-table";
import { panelFetch, prettyStatus, taka } from "./panel-lib";
import { BarChart, DateRangePresets, EmptyState, FieldError, KpiCard, PageHeader, PrintButton, SkeletonRows, StatusPill, fieldClass } from "./panel-ui";
import { DetailsDrawer } from "@/components/ui/details-drawer";
import { confirmAction } from "@/components/confirm-dialog";
import { toast } from "@/components/toast";

type Dashboard = {
  days: number;
  kpis: { revenuePaisa: string; revenueTrendPct: number | null; orders: number; ordersTrendPct: number | null;
    avgOrderPaisa: string; customers: number; sellers: number; productsLive: number;
    lifetimeOrders: number; lifetimeRevenuePaisa: string };
  series: Array<{ date: string; orders: number; revenuePaisa: string }>;
  queues: Record<string, number>;
  alerts: Array<{ id: string; title: string; message: string; createdAt: string }>;
  recentOrders: Array<{ id: string; status: string; paymentMethod: string; totalPaisa: string; createdAt: string;
    user: { name: string | null; phone: string | null } }>;
  topProducts: Array<{ productId: string; name: string; quantity: number; revenuePaisa: string }>;
};

const QUEUE_LABELS: Record<string, string> = {
  "/admin/products": "Listings to review", "/admin/seller-applications": "Seller applications",
  "/admin/returns": "Returns waiting", "/admin/notifications": "Unread alerts",
  "/admin/orders": "Orders waiting", "/admin/inventory": "Low-stock live products",
  "/admin/settlements": "Payouts requested",
};

export function AdminDashboardPanel() {
  const [days, setDays] = useState(14);
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async (d: number) => {
    setError("");
    try { setData(await panelFetch<Dashboard>(`/api/panel/admin/dashboard?days=${d}`)); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load the dashboard."); }
  }, []);
  useEffect(() => { void load(days); }, [days, load]);
  if (!data) return error
    ? <p role="alert" className="text-[12px] font-semibold text-[#BE123C]">{error}</p>
    : <div className="compact-card"><SkeletonRows rows={6} /></div>;
  const spark = data.series.map((s) => Number(s.revenuePaisa) / 100);
  return (
    <section className="grid gap-3" aria-label="Marketplace overview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DateRangePresets days={days} onChange={setDays} />
        <span className="flex gap-1.5">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/admin/export/orders"><Download size={13} aria-hidden /> Orders CSV</a>
          <PrintButton />
        </span>
      </div>
      {error ? <p role="alert" className="text-[12px] font-semibold text-[#BE123C]">{error}</p> : null}
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        <KpiCard label={`Revenue · ${days}d`} value={taka(data.kpis.revenuePaisa)} trendPct={data.kpis.revenueTrendPct}
          spark={spark} hint="vs previous period" />
        <KpiCard label={`Orders · ${days}d`} value={String(data.kpis.orders)} trendPct={data.kpis.ordersTrendPct}
          spark={data.series.map((s) => s.orders)} hint="vs previous period" href="/admin/orders" />
        <KpiCard label="Average order" value={taka(data.kpis.avgOrderPaisa)} hint={`lifetime ${taka(data.kpis.lifetimeRevenuePaisa)}`} />
        <KpiCard label="Customers" value={String(data.kpis.customers)} hint={`${data.kpis.sellers} approved sellers`} href="/admin/customers" />
      </div>
      <div className="grid gap-3 xl:grid-cols-3">
        <section className="compact-card p-3 xl:col-span-2">
          <h2 className="compact-section-title">Revenue by day</h2>
          <p className="compact-sub">Real orders, cancelled excluded · Asia/Dhaka days</p>
          <div className="mt-2">
            <BarChart data={data.series.map((s) => ({ label: s.date.slice(5), value: Number(s.revenuePaisa) / 100 }))}
              format={(v) => taka(v * 100)} />
          </div>
        </section>
        <section className="compact-card p-3">
          <h2 className="compact-section-title">Needs attention</h2>
          <ul className="mt-2 grid gap-1">
            {Object.entries(QUEUE_LABELS).map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="flex items-center justify-between rounded-[4px] px-2 py-1.5 text-[12px] font-semibold text-[#282C3F] hover:bg-[#FAFAFB]">
                  {label}
                  <span className={`compact-badge ${(data.queues[href] ?? 0) > 0 ? "is-warn" : "is-ok"}`}>{data.queues[href] ?? 0}</span>
                </Link>
              </li>
            ))}
          </ul>
          {data.alerts.length ? (
            <>
              <h3 className="mt-3 text-[11px] font-extrabold uppercase tracking-[.08em] text-[#5F636E]">Latest alerts</h3>
              <ul className="mt-1 grid gap-1.5">
                {data.alerts.slice(0, 4).map((a) => (
                  <li key={a.id} className="text-[11.5px] leading-4 text-[#535766]">
                    <span className="font-bold text-[#282C3F]">{a.title}</span> — {a.message}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <section className="compact-card p-3">
          <h2 className="compact-section-title">Recent orders</h2>
          {data.recentOrders.length ? (
            <ul className="mt-2 divide-y divide-[#F1F1F3]">
              {data.recentOrders.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-2 py-1.5 text-[12px]">
                  <span className="min-w-0">
                    <span className="font-bold text-[#282C3F]">#{o.id.slice(-8).toUpperCase()}</span>{" "}
                    <span className="text-[#535766]">{o.user.name ?? o.user.phone ?? "Customer"}</span>
                  </span>
                  <span className="flex items-center gap-2"><StatusPill status={o.status} /><b>{taka(o.totalPaisa)}</b></span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No orders yet" sub="Orders will appear here as shoppers buy." />}
        </section>
        <section className="compact-card p-3">
          <h2 className="compact-section-title">Top products · {days}d</h2>
          {data.topProducts.length ? (
            <ul className="mt-2 divide-y divide-[#F1F1F3]">
              {data.topProducts.map((p) => (
                <li key={p.productId} className="flex items-center justify-between gap-2 py-1.5 text-[12px]">
                  <span className="min-w-0 truncate font-semibold text-[#282C3F]">{p.name}</span>
                  <span className="shrink-0 text-[#535766]">{p.quantity} sold · <b className="text-[#282C3F]">{taka(p.revenuePaisa)}</b></span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No sales in this period" />}
        </section>
      </div>
    </section>
  );
}

type Customer = { id: string; name: string | null; email: string | null; phone: string | null; isActive: boolean;
  createdAt: string; spendPaisa: string; tags: string[];
  _count: { orders: number; returnRequests: number; productReviews: number } };
type CustomerDetail = {
  customer: Customer & { addresses: Array<{ id: string; label: string; recipientName: string; phone: string; addressLine: string; district: string }> };
  orders: Array<{ id: string; status: string; totalPaisa: string; createdAt: string }>;
  returnCount: number;
  notes: Array<{ id: string; action: string; metadata: { note?: string; tags?: string[]; reason?: string }; createdAt: string; actor: string }>;
};

export function AdminCustomers() {
  const [rows, setRows] = useState<Customer[]>([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [note, setNote] = useState("");
  const [tags, setTags] = useState("");
  const [noteError, setNoteError] = useState("");

  const load = useCallback(async (f: string) => {
    setLoading(true); setError("");
    try {
      const data = await panelFetch<{ customers: Customer[] }>(`/api/panel/admin/customers?filter=${f}`);
      setRows(data.customers);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load customers."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(filter); }, [filter, load]);

  async function open(row: Customer) {
    try {
      const data = await panelFetch<CustomerDetail>(`/api/panel/admin/customers/${row.id}`);
      setDetail(data); setTags(data.customer.tags.join(", ")); setNote(""); setNoteError("");
    } catch (e) { toast(e instanceof Error ? e.message : "Could not open customer.", "error"); }
  }
  async function saveMeta() {
    if (!detail) return;
    if (!note.trim() && !tags.trim()) { setNoteError("Write a note or add at least one tag."); return; }
    try {
      await panelFetch(`/api/panel/admin/customers/${detail.customer.id}/meta`, {
        method: "POST", body: JSON.stringify({ note, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) }),
      });
      toast("Customer note saved.");
      await open(detail.customer); void load(filter);
    } catch (e) { setNoteError(e instanceof Error ? e.message : "Could not save."); }
  }
  async function toggleBlock(row: Customer) {
    const blocked = row.isActive;
    const ok = await confirmAction({
      title: blocked ? "Block this customer?" : "Unblock this customer?",
      message: blocked ? "They will be signed out everywhere and cannot sign in until unblocked." : "They will be able to sign in again.",
      confirmLabel: blocked ? "Block customer" : "Unblock", danger: blocked,
      ...(blocked ? { typeToConfirm: "BLOCK" } : {}),
    });
    if (!ok) return;
    try {
      await panelFetch(`/api/panel/admin/customers/${row.id}/block`, {
        method: "POST", body: JSON.stringify({ blocked }),
      });
      toast(blocked ? "Customer blocked." : "Customer unblocked.", "success",
        { label: "Undo", onAction: () => { void panelFetch(`/api/panel/admin/customers/${row.id}/block`,
          { method: "POST", body: JSON.stringify({ blocked: !blocked }) }).then(() => load(filter)); } });
      void load(filter); setDetail(null);
    } catch (e) { toast(e instanceof Error ? e.message : "Could not update customer.", "error"); }
  }

  return (
    <div className="compact-page grid gap-3">
      <PageHeader eyebrow="People" title="Customers" sub="Real customer accounts with spend, orders, tags and moderation."
        actions={<>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/admin/export/customers"><Download size={13} aria-hidden /> Export CSV</a>
          <button type="button" className="compact-btn" onClick={() => void load(filter)}><RefreshCw size={13} aria-hidden /> Refresh</button>
        </>} />
      <div className="compact-tabs" role="tablist" aria-label="Customer filter">
        {[["all", "All"], ["active", "Active"], ["blocked", "Blocked"]].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={filter === value} className="compact-tab"
            onClick={() => setFilter(value)}>{label}</button>
        ))}
      </div>
      <DataTable storageKey="admin-customers" rows={rows} loading={loading} error={error}
        searchText={(r) => `${r.name ?? ""} ${r.email ?? ""} ${r.phone ?? ""} ${r.tags.join(" ")}`}
        onRowClick={(r) => void open(r)} emptyTitle="No customers in this view"
        columns={[
          { key: "name", label: "Customer", sortValue: (r) => r.name ?? "", csvValue: (r) => r.name ?? "",
            render: (r) => <span><span className="compact-row-title">{r.name ?? "Unnamed"}</span>
              <span className="compact-row-sub block">{r.phone ?? r.email ?? "No contact"}</span></span> },
          { key: "orders", label: "Orders", sortValue: (r) => r._count.orders, csvValue: (r) => String(r._count.orders),
            render: (r) => r._count.orders },
          { key: "spend", label: "Spend", sortValue: (r) => Number(r.spendPaisa), csvValue: (r) => taka(r.spendPaisa),
            render: (r) => <b>{taka(r.spendPaisa)}</b> },
          { key: "tags", label: "Tags", csvValue: (r) => r.tags.join("; "),
            render: (r) => r.tags.length ? r.tags.map((t) => <span key={t} className="compact-badge mr-1">{t}</span>) : "—" },
          { key: "status", label: "Status", csvValue: (r) => (r.isActive ? "ACTIVE" : "BLOCKED"),
            render: (r) => <StatusPill status={r.isActive ? "ACTIVE" : "SUSPENDED"} /> },
          { key: "joined", label: "Joined", sortValue: (r) => r.createdAt, csvValue: (r) => r.createdAt,
            render: (r) => new Date(r.createdAt).toLocaleDateString("en-BD") },
        ]}
        rowActions={(r) => (
          <span className="flex justify-end gap-1">
            <button type="button" className="compact-btn" onClick={() => void open(r)}>Details</button>
            <button type="button" className={`compact-btn ${r.isActive ? "compact-btn-danger" : ""}`}
              onClick={() => void toggleBlock(r)}>{r.isActive ? "Block" : "Unblock"}</button>
          </span>
        )} />
      <DetailsDrawer open={Boolean(detail)} onClose={() => setDetail(null)}
        title={detail?.customer.name ?? "Customer"}
        subtitle={detail ? `${detail.customer.phone ?? ""} ${detail.customer.email ?? ""}` : undefined}
        badge={detail ? <StatusPill status={detail.customer.isActive ? "ACTIVE" : "SUSPENDED"} /> : undefined}>
        {detail ? (
          <div className="grid gap-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="compact-card p-2"><p className="compact-label">Orders</p><b>{detail.orders.length}+</b></div>
              <div className="compact-card p-2"><p className="compact-label">Returns</p><b>{detail.returnCount}</b></div>
              <div className="compact-card p-2"><p className="compact-label">Joined</p><b>{new Date(detail.customer.createdAt).toLocaleDateString("en-BD")}</b></div>
            </div>
            <section>
              <h3 className="compact-section-title">Recent orders</h3>
              {detail.orders.length ? detail.orders.map((o) => (
                <p key={o.id} className="flex justify-between border-b border-[#F1F1F3] py-1.5 text-[12px]">
                  <span>#{o.id.slice(-8).toUpperCase()} · {new Date(o.createdAt).toLocaleDateString("en-BD")}</span>
                  <span className="flex gap-2"><StatusPill status={o.status} /><b>{taka(o.totalPaisa)}</b></span>
                </p>
              )) : <p className="compact-sub">No orders yet.</p>}
            </section>
            {detail.customer.addresses.length ? (
              <section>
                <h3 className="compact-section-title">Addresses</h3>
                {detail.customer.addresses.map((a) => (
                  <p key={a.id} className="py-1 text-[12px] text-[#535766]">
                    <b className="text-[#282C3F]">{a.label}</b> · {a.recipientName}, {a.addressLine}, {a.district} · {a.phone}
                  </p>
                ))}
              </section>
            ) : null}
            <section className="grid gap-2">
              <h3 className="compact-section-title">Internal note & tags</h3>
              <div>
                <label className="compact-label" htmlFor="customer-note">Note</label>
                <textarea id="customer-note" className={fieldClass(noteError)} value={note}
                  onChange={(e) => { setNote(e.target.value); setNoteError(""); }}
                  placeholder="e.g. Called about COD confirmation, prefers evening delivery" />
                <FieldError message={noteError} />
              </div>
              <div>
                <label className="compact-label" htmlFor="customer-tags">Tags (comma separated)</label>
                <input id="customer-tags" className="compact-input" value={tags} onChange={(e) => setTags(e.target.value)}
                  placeholder="vip, dhaka, cod" />
              </div>
              <button type="button" className="compact-btn compact-btn-primary" onClick={() => void saveMeta()}>Save note & tags</button>
              {detail.notes.map((n) => (
                <p key={n.id} className="rounded-[4px] bg-[#FAFAFB] p-2 text-[11.5px] text-[#535766]">
                  <b className="text-[#282C3F]">{n.actor}</b> · {new Date(n.createdAt).toLocaleString("en-BD")}<br />
                  {n.metadata.note ?? (n.metadata.tags ? `Tags: ${n.metadata.tags.join(", ")}` : prettyStatus(n.action))}
                </p>
              ))}
            </section>
          </div>
        ) : null}
      </DetailsDrawer>
    </div>
  );
}

type StaffRow = { id: string; name: string | null; email: string | null; role: string; isSuperAdmin: boolean;
  isActive: boolean; mfaEnabled: boolean; permissions: string[] };

export function AdminStaff() {
  const [rows, setRows] = useState<StaffRow[]>([]);
  const [allPermissions, setAllPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<StaffRow | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await panelFetch<{ staff: StaffRow[]; permissions: string[] }>("/api/panel/admin/staff");
      setRows(data.staff); setAllPermissions(data.permissions);
    } catch (e) { setError(e instanceof Error ? e.message : "Staff list needs the staff:manage permission."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function savePermissions() {
    if (!editing) return;
    try {
      await panelFetch(`/api/panel/admin/staff/${editing.id}/permissions`,
        { method: "POST", body: JSON.stringify({ permissions: picked }) });
      toast("Permissions saved."); setEditing(null); void load();
    } catch (e) { toast(e instanceof Error ? e.message : "Could not save permissions.", "error"); }
  }
  async function toggleActive(row: StaffRow) {
    const ok = await confirmAction({
      title: row.isActive ? "Deactivate this staff account?" : "Reactivate this staff account?",
      message: row.isActive ? "Their sessions are revoked immediately." : "They can sign in again with their existing password.",
      confirmLabel: row.isActive ? "Deactivate" : "Reactivate", danger: row.isActive,
      ...(row.isActive ? { typeToConfirm: "DEACTIVATE" } : {}),
    });
    if (!ok) return;
    try {
      await panelFetch(`/api/panel/admin/staff/${row.id}/active`,
        { method: "POST", body: JSON.stringify({ active: !row.isActive }) });
      toast("Staff account updated."); void load();
    } catch (e) { toast(e instanceof Error ? e.message : "Could not update staff account.", "error"); }
  }

  return (
    <div className="compact-page grid gap-3">
      <PageHeader eyebrow="People" title="Staff & permissions"
        sub="ADMIN accounts have full access. STAFF accounts only get the permissions granted here."
        actions={<button type="button" className="compact-btn" onClick={() => void load()}><RefreshCw size={13} aria-hidden /> Refresh</button>} />
      <DataTable storageKey="admin-staff" rows={rows} loading={loading} error={error}
        searchText={(r) => `${r.name ?? ""} ${r.email ?? ""} ${r.role}`}
        emptyTitle="No staff accounts"
        columns={[
          { key: "name", label: "Person", sortValue: (r) => r.name ?? r.email ?? "",
            render: (r) => <span><span className="compact-row-title">{r.name ?? "Unnamed"}</span>
              <span className="compact-row-sub block">{r.email ?? ""}</span></span> },
          { key: "role", label: "Role", render: (r) => <span className="compact-badge is-info">{r.isSuperAdmin ? "SUPER ADMIN" : r.role}</span> },
          { key: "perms", label: "Permissions", render: (r) => r.role === "ADMIN" || r.isSuperAdmin
            ? <span className="compact-badge is-ok">Full access</span>
            : r.permissions.length ? r.permissions.map((p) => <span key={p} className="compact-badge mr-1">{p}</span>) : "None granted" },
          { key: "mfa", label: "2FA", render: (r) => r.mfaEnabled ? "On" : "Off" },
          { key: "status", label: "Status", render: (r) => <StatusPill status={r.isActive ? "ACTIVE" : "SUSPENDED"} /> },
        ]}
        rowActions={(r) => (
          <span className="flex justify-end gap-1">
            <button type="button" className="compact-btn" onClick={() => { setEditing(r); setPicked(r.permissions); }}>Permissions</button>
            <button type="button" className={`compact-btn ${r.isActive ? "compact-btn-danger" : ""}`}
              onClick={() => void toggleActive(r)}>{r.isActive ? "Deactivate" : "Reactivate"}</button>
          </span>
        )} />
      <DetailsDrawer open={Boolean(editing)} onClose={() => setEditing(null)}
        title={editing ? `Permissions — ${editing.name ?? editing.email}` : "Permissions"}
        subtitle="Only STAFF accounts are limited by these grants. Changes apply on their next request."
        footer={<>
          <button type="button" className="compact-btn" onClick={() => setEditing(null)}>Cancel</button>
          <button type="button" className="compact-btn compact-btn-primary" onClick={() => void savePermissions()}>Save permissions</button>
        </>}>
        <div className="grid gap-2">
          {allPermissions.map((permission) => (
            <label key={permission} className="flex items-center justify-between rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[12.5px] font-semibold text-[#282C3F]">
              {permission}
              <input type="checkbox" checked={picked.includes(permission)}
                onChange={() => setPicked((prev) => prev.includes(permission)
                  ? prev.filter((p) => p !== permission) : [...prev, permission])} />
            </label>
          ))}
        </div>
      </DetailsDrawer>
    </div>
  );
}

type InventoryItem = { id: string; nameEn: string; productCode: string; status: string; stockOnHand: number;
  lowStockAlert: number; pricePaisa: string; health: string; seller: { storeName: string } };
type Movement = { id: string; productId: string; metadata: { name?: string; from?: number; to?: number; reason?: string };
  createdAt: string; actor: string };

export function AdminInventory() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [counts, setCounts] = useState({ low: 0, out: 0, tracked: 0 });
  const [movements, setMovements] = useState<Movement[]>([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [delta, setDelta] = useState("10");
  const [deltaError, setDeltaError] = useState("");

  const load = useCallback(async (f: string) => {
    setLoading(true); setError("");
    try {
      const data = await panelFetch<{ items: InventoryItem[]; counts: typeof counts; movements: Movement[] }>(
        `/api/panel/admin/inventory?filter=${f}`);
      setItems(data.items); setCounts(data.counts); setMovements(data.movements);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load inventory."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(filter); }, [filter, load]);

  async function adjust(selected: InventoryItem[], clear: () => void, mode: "add" | "set") {
    const amount = Number.parseInt(delta, 10);
    if (!Number.isFinite(amount) || (mode === "set" && amount < 0)) {
      setDeltaError(mode === "set" ? "Stock cannot be negative." : "Enter a whole number, e.g. 10 or -5.");
      return;
    }
    setDeltaError("");
    try {
      await panelFetch("/api/panel/admin/inventory/adjust", { method: "POST",
        body: JSON.stringify({ items: selected.map((s) => mode === "set"
          ? { productId: s.id, setTo: amount, reason: "Bulk set from inventory panel" }
          : { productId: s.id, delta: amount, reason: "Bulk adjust from inventory panel" }) }) });
      toast(`Stock updated for ${selected.length} product(s).`);
      clear(); void load(filter);
    } catch (e) { toast(e instanceof Error ? e.message : "Could not adjust stock.", "error"); }
  }

  return (
    <div className="compact-page grid gap-3">
      <PageHeader eyebrow="Catalogue" title="Inventory"
        sub={`${counts.tracked} tracked products · ${counts.low} low · ${counts.out} out of stock. Every adjustment is audit-logged.`}
        actions={<>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download endpoint */}
          <a className="compact-btn" href="/api/panel/admin/export/products"><Download size={13} aria-hidden /> Products CSV</a>
          <PrintButton />
        </>} />
      <div className="compact-tabs" role="tablist" aria-label="Inventory filter">
        {[["all", "All tracked"], ["low", "Low stock"], ["out", "Out of stock"], ["live", "Live only"]].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={filter === value} className="compact-tab"
            onClick={() => setFilter(value)}>{label}</button>
        ))}
      </div>
      <DataTable storageKey="admin-inventory" rows={items} loading={loading} error={error}
        searchText={(r) => `${r.nameEn} ${r.productCode} ${r.seller.storeName}`}
        emptyTitle="No products in this view"
        columns={[
          { key: "name", label: "Product", sortValue: (r) => r.nameEn, csvValue: (r) => r.nameEn,
            render: (r) => <span><span className="compact-row-title">{r.nameEn}</span>
              <span className="compact-row-sub block">{r.productCode} · {r.seller.storeName}</span></span> },
          { key: "status", label: "Status", csvValue: (r) => r.status, render: (r) => <StatusPill status={r.status} /> },
          { key: "stock", label: "Stock", sortValue: (r) => r.stockOnHand, csvValue: (r) => String(r.stockOnHand),
            render: (r) => <b className={r.health === "out" ? "text-[#BE123C]" : r.health === "low" ? "text-[#92400E]" : ""}>{r.stockOnHand}</b> },
          { key: "alert", label: "Alert at", sortValue: (r) => r.lowStockAlert, render: (r) => r.lowStockAlert },
          { key: "health", label: "Health", csvValue: (r) => r.health,
            render: (r) => <span className={`compact-badge ${r.health === "out" ? "is-danger" : r.health === "low" ? "is-warn" : "is-ok"}`}>
              {r.health === "out" ? "Out of stock" : r.health === "low" ? "Low" : "OK"}</span> },
          { key: "price", label: "Price", sortValue: (r) => Number(r.pricePaisa), csvValue: (r) => taka(r.pricePaisa),
            render: (r) => taka(r.pricePaisa) },
        ]}
        bulkActions={(selected, clear) => (
          <span className="flex flex-wrap items-end gap-2">
            <span>
              <label className="compact-label" htmlFor="inv-delta">Amount</label>
              <input id="inv-delta" inputMode="numeric" value={delta}
                onChange={(e) => { setDelta(e.target.value); setDeltaError(""); }}
                className={`${fieldClass(deltaError)} !w-24 !min-h-[32px]`} aria-invalid={Boolean(deltaError)} />
              <FieldError message={deltaError} />
            </span>
            <button type="button" className="compact-btn" onClick={() => void adjust(selected, clear, "add")}>Add / remove</button>
            <button type="button" className="compact-btn compact-btn-primary" onClick={() => void adjust(selected, clear, "set")}>Set stock to</button>
          </span>
        )} />
      <section className="compact-card p-3">
        <h2 className="compact-section-title">Recent stock movements</h2>
        {movements.length ? (
          <ul className="mt-2 divide-y divide-[#F1F1F3]">
            {movements.map((m) => (
              <li key={m.id} className="flex flex-wrap justify-between gap-2 py-1.5 text-[12px] text-[#535766]">
                <span><b className="text-[#282C3F]">{m.metadata.name ?? m.productId}</b> {m.metadata.from} → {m.metadata.to}
                  {m.metadata.reason ? ` · ${m.metadata.reason}` : ""}</span>
                <span>{m.actor} · {new Date(m.createdAt).toLocaleString("en-BD")}</span>
              </li>
            ))}
          </ul>
        ) : <EmptyState title="No manual adjustments yet" sub="Bulk adjustments from this page will be listed here." />}
      </section>
    </div>
  );
}

type Health = { status: string; database: string; dbLatencyMs: number; checkedAt: string;
  queues: Record<string, number> };

export function AdminHealth() {
  const [data, setData] = useState<Health | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setData(await panelFetch<Health>("/api/panel/admin/health")); }
    catch (e) { setError(e instanceof Error ? e.message : "Health check failed."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const labels: Record<string, string> = {
    unreadNotifications: "Unread admin alerts", failedBookings: "Failed courier bookings (all time)",
    openIncidents: "Open incidents", pendingPayouts: "Payouts requested", outOfStockLive: "Live products out of stock",
  };
  return (
    <div className="compact-page grid gap-3">
      <PageHeader eyebrow="Platform" title="System health" sub="One place for database and operational queues."
        actions={<button type="button" className="compact-btn" onClick={() => void load()}><RefreshCw size={13} aria-hidden /> Re-check</button>} />
      {error ? <p role="alert" className="text-[12px] font-semibold text-[#BE123C]">{error}</p> : null}
      {!data && !error ? <div className="compact-card"><SkeletonRows rows={4} /></div> : data ? (
        <>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
            <KpiCard label="API status" value={prettyStatus(data.status)} hint={new Date(data.checkedAt).toLocaleTimeString("en-BD")} />
            <KpiCard label="Database" value={prettyStatus(data.database)} hint={`${data.dbLatencyMs} ms round trip`} />
            <KpiCard label="Open incidents" value={String(data.queues.openIncidents)} href="/admin/incidents" />
            <KpiCard label="Payouts waiting" value={String(data.queues.pendingPayouts)} href="/admin/settlements" />
          </div>
          <section className="compact-card p-3">
            <h2 className="compact-section-title">Operational queues</h2>
            <ul className="mt-2 divide-y divide-[#F1F1F3]">
              {Object.entries(labels).map(([key, label]) => (
                <li key={key} className="flex items-center justify-between py-2 text-[12.5px]">
                  <span className="font-semibold text-[#282C3F]">{label}</span>
                  <span className={`compact-badge ${(data.queues[key] ?? 0) > 0 ? "is-warn" : "is-ok"}`}>{data.queues[key] ?? 0}</span>
                </li>
              ))}
            </ul>
            <p className="compact-sub mt-2">Worker and recovery detail lives in <Link className="font-bold text-[#C21847]" href="/admin/recovery-jobs">Recovery jobs</Link> and <Link className="font-bold text-[#C21847]" href="/admin/platform">Readiness & policies</Link>.</p>
          </section>
        </>
      ) : null}
    </div>
  );
}
