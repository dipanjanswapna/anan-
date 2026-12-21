"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { useRouter } from "next/navigation";
import { formatDateTime } from "@/lib/format";
import { confirmAction } from "@/components/confirm-dialog";
import { InFormImageUpload } from "@/components/in-form-image-upload";

type Category = {
  id: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  isActive: boolean;
  archivedAt: string | null;
  parentId: string | null;
  sortOrder: number;
  level: number;
  path: { id: string; nameEn: string; slug: string }[];
  ownProductCount: number;
  childCount: number;
  attributeCount: number;
  imageUrl?: string | null;
  updatedAt: string;
};

type Stats = {
  mothers: number;
  categories: number;
  subcategories: number;
  active: number;
  inactive: number;
  archived: number;
  products: number;
};

type CategoriesApi = { categories: Category[]; stats: Stats };

type CategoryVersionRow = {
  id: string;
  version: number;
  action: string;
  changed: Record<string, { from: unknown; to: unknown }> | null;
  createdAt: string;
  actor: { id: string; email: string } | null;
};

type Draft = {
  nameEn: string;
  nameBn: string;
  parentId: string;
  slug: string;
  sortOrder: string;
  isActive: boolean;
  imageUrl: string;
};

const emptyDraft: Draft = { nameEn: "", nameBn: "", parentId: "", slug: "", sortOrder: "", isActive: true, imageUrl: "" };

const inputClass =
  "h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[13px] text-[#282C3F] outline-none focus:border-[#FF3F6C]";
const labelClass = "mb-1 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "The category service is unavailable.");
  return payload as Record<string, unknown>;
}

function statusLabel(isActive: boolean, archivedAt: string | null) {
  if (archivedAt) return "Archived";
  if (!isActive) return "Inactive";
  return "Active";
}

function statusSwatch(isActive: boolean, archivedAt: string | null) {
  if (archivedAt) return "bg-slate-200 text-slate-700";
  if (!isActive) return "bg-gray-200 text-gray-700";
  return "bg-emerald-100 text-emerald-700";
}

export function AdminCategories() {
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterParent, setFilterParent] = useState("");
  const [filterLevel, setFilterLevel] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [sortKey, setSortKey] = useState("default");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [error, setError] = useState("");
    const [busyId, setBusyId] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [editDraft, setEditDraft] = useState<Draft>(emptyDraft);
  const [impactId, setImpactId] = useState("");
  const [impactData, setImpactData] = useState<{ summary: string; impact: { directProducts: number; descendantProducts: number; totalProducts: number; directChildren: number; totalDescendants: number; attributeCount: number; hasProducts: boolean; hasChildren: boolean; canDelete: boolean } } | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [historyId, setHistoryId] = useState("");
  const [historyName, setHistoryName] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyBusy, setHistoryBusy] = useState("");
  const [historyRows, setHistoryRows] = useState<CategoryVersionRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = (await api("/api/admin/categories")) as unknown as CategoriesApi;
      setCategories(data.categories ?? []);
      setStats(data.stats ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load categories.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(id: string, path: string, init: RequestInit, message: string) {
    setBusyId(id);
    setError("");
    try {
      const result = await api(path, init);
      await load();
      // The storefront reads the same tree; refresh so the change shows at once.
      router.refresh();
      toast(typeof result.message === "string" ? result.message : message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The change did not save.");
    } finally {
      setBusyId("");
    }
  }

  async function previewImpact(category: Category) {
    setImpactId(category.id);
    setImpactData(null);
    setImpactLoading(true);
    try {
      const result = (await api(`/api/admin/categories/${encodeURIComponent(category.id)}/impact`)) as { summary: string; impact: { directProducts: number; descendantProducts: number; totalProducts: number; directChildren: number; totalDescendants: number; attributeCount: number; hasProducts: boolean; hasChildren: boolean; canDelete: boolean } };
      setImpactData(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load impact preview.");
      setImpactId("");
    } finally {
      setImpactLoading(false);
    }
  }

  async function openHistory(category: Category) {
    setHistoryId(category.id);
    setHistoryName(category.nameEn);
    setHistoryRows([]);
    setHistoryLoading(true);
    setError("");
    try {
      const result = (await api(`/api/admin/categories/${encodeURIComponent(category.id)}/versions`)) as { versions?: CategoryVersionRow[] };
      setHistoryRows(result.versions ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load version history.");
      setHistoryId("");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function restoreHistory(version: number) {
    if (!historyId) return;
    setHistoryBusy(String(version));
    setError("");
    try {
      const result = await api(`/api/admin/categories/${encodeURIComponent(historyId)}/versions/${version}/restore`, { method: "POST" });
      await load();
      router.refresh();
      toast(typeof result.message === "string" ? result.message : `Restored version V${version}.`);
      const refreshed = (await api(`/api/admin/categories/${encodeURIComponent(historyId)}/versions`)) as { versions?: CategoryVersionRow[] };
      setHistoryRows(refreshed.versions ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The version could not be restored.");
    } finally {
      setHistoryBusy("");
    }
  }

  async function bulkAction(action: "activate" | "deactivate" | "archive") {
    if (selected.size === 0) return;
    setBulkBusy(true);
    setError("");
    try {
      const result = await api("/api/admin/categories/bulk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ids: [...selected] }),
      });
      setSelected(new Set());
      await load();
      router.refresh();
      toast(typeof result.message === "string" ? result.message : `Bulk ${action} complete.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The bulk action did not save.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function bulkReorder() {
    if (selected.size === 0) return;
    const ids = filtered.filter((category) => selected.has(category.id)).map((category) => category.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setError("");
    try {
      const result = await api("/api/admin/categories/reorder", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      setSelected(new Set());
      await load();
      router.refresh();
      toast(typeof result.message === "string" ? result.message : "Reorder complete.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The reorder did not save.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function createCategory() {
    if (draft.nameEn.trim().length < 2) {
      setError("Enter a category name of at least 2 characters.");
      return;
    }
    setCreating(true);
    setError("");
    try {
      const result = await api("/api/admin/categories", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          nameEn: draft.nameEn.trim(),
          ...(draft.nameBn.trim() ? { nameBn: draft.nameBn.trim() } : {}),
          ...(draft.parentId ? { parentId: draft.parentId } : {}),
          ...(draft.slug.trim() ? { slug: draft.slug.trim() } : {}),
          ...(draft.sortOrder.trim() ? { sortOrder: Number(draft.sortOrder) } : {}),
          ...(draft.imageUrl.trim() ? { imageUrl: draft.imageUrl.trim() } : {}),
          isActive: draft.isActive,
        }),
      });
      setDraft(emptyDraft);
      await load();
      router.refresh();
      toast(typeof result.message === "string" ? result.message : "Category created.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The category did not save.");
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit(category: Category) {
    await run(
      category.id,
      `/api/admin/categories/${encodeURIComponent(category.id)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          nameEn: editDraft.nameEn.trim(),
          nameBn: editDraft.nameBn.trim(),
          slug: editDraft.slug.trim(),
          parentId: editDraft.parentId || null,
          ...(editDraft.sortOrder.trim() ? { sortOrder: Number(editDraft.sortOrder) } : {}),
          ...(editDraft.imageUrl.trim() ? { imageUrl: editDraft.imageUrl.trim() } : {}),
          isActive: editDraft.isActive,
        }),
      },
      "Category saved.",
    );
    setEditingId("");
  }

  useEffect(() => {
    setPage(1);
  }, [search, filterParent, filterLevel, filterStatus, sortKey, sortDir]);

  const matchesStatus = (category: Category) => {
    if (filterStatus === "all") return true;
    if (filterStatus === "active") return !category.archivedAt && category.isActive;
    if (filterStatus === "inactive") return !category.archivedAt && !category.isActive;
    return Boolean(category.archivedAt);
  };

  let filtered = categories.filter(
    (category) =>
      (!filterParent || category.parentId === filterParent) &&
      (!filterLevel || String(category.level) === filterLevel) &&
      matchesStatus(category),
  );
  if (search.trim()) {
    const needle = search.trim().toLowerCase();
    filtered = filtered.filter(
      (category) =>
        category.nameEn.toLowerCase().includes(needle) ||
        (category.nameBn ?? "").toLowerCase().includes(needle) ||
        category.slug.toLowerCase().includes(needle),
    );
  }
  if (sortKey !== "default") {
    const sign = sortDir === "asc" ? 1 : -1;
    filtered = [...filtered].sort((a, b) => {
      if (sortKey === "name") return sign * a.nameEn.localeCompare(b.nameEn);
      if (sortKey === "products") return sign * (b.ownProductCount - a.ownProductCount);
      return sign * (a.sortOrder - b.sortOrder) || sign * a.nameEn.localeCompare(b.nameEn);
    });
  }
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const parentOptions = categories.filter((category) => !category.archivedAt && category.level < 3);

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
        <h1 className="text-[20px] font-bold text-[#282C3F]">Categories</h1>
        <p className="mt-1 text-[12px] text-[#5F636E]">
          Changes here go live on the storefront navigation and filters at once.
        </p>

        {error ? (
          <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-[12.5px] text-red-700">{error}</p>
        ) : null}
        

        <section className="mt-5 rounded-lg border border-[#EAEAEC] p-4">
          <h2 className="text-[13px] font-bold uppercase tracking-[.06em] text-[#535766]">Add a category</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className={labelClass} htmlFor="new-name">Name (English)</label>
              <input id="new-name" className={inputClass} value={draft.nameEn} maxLength={80} onChange={(event) => setDraft({ ...draft, nameEn: event.target.value })} placeholder="Men" />
            </div>
            <div>
              <label className={labelClass} htmlFor="new-name-bn">Name (Bangla)</label>
              <input id="new-name-bn" className={inputClass} value={draft.nameBn} maxLength={80} onChange={(event) => setDraft({ ...draft, nameBn: event.target.value })} placeholder="পুরুষ" />
            </div>
            <div>
              <label className={labelClass} htmlFor="new-parent">Under</label>
              <select id="new-parent" className={inputClass} value={draft.parentId} onChange={(event) => setDraft({ ...draft, parentId: event.target.value })}>
                <option value="">Mother category (top level)</option>
                {parentOptions.map((category) => (
                  <option key={category.id} value={category.id}>{`${"— ".repeat(Math.max(0, category.level - 1))}${category.nameEn}`}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="new-slug">URL slug (optional)</label>
              <input id="new-slug" className={inputClass} value={draft.slug} maxLength={80} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} placeholder="men" />
            </div>
            <div>
              <label className={labelClass} htmlFor="new-sort">Sort order (optional)</label>
              <input id="new-sort" className={inputClass} inputMode="numeric" value={draft.sortOrder} onChange={(event) => setDraft({ ...draft, sortOrder: event.target.value.replace(/\D/g, "") })} placeholder="0" />
            </div>
            <div>
              <label className={labelClass} htmlFor="new-active">Visible to shoppers</label>
              <select id="new-active" className={inputClass} value={draft.isActive ? "yes" : "no"} onChange={(event) => setDraft({ ...draft, isActive: event.target.value === "yes" })}>
                <option value="yes">Active</option>
                <option value="no">Inactive</option>
              </select>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className={labelClass}>Category image</label>
              <InFormImageUpload
                value={draft.imageUrl || null}
                altText="Category image"
                onAssetChange={(_id, url) => setDraft((current) => ({ ...current, imageUrl: url ?? "" }))}
                onRemove={() => setDraft((current) => ({ ...current, imageUrl: "" }))}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={createCategory}
            disabled={creating}
            className="mt-4 inline-flex h-10 items-center justify-center rounded-lg bg-[#D61C4E] hover:bg-[#C21847] px-4 text-[12.5px] font-bold text-white disabled:opacity-60"
          >
            {creating ? "Saving…" : "Create category"}
          </button>
        </section>

        {stats ? (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Mother categories", value: stats.mothers },
              { label: "Categories", value: stats.categories },
              { label: "Subcategories", value: stats.subcategories },
              { label: "Active now", value: stats.active },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-[#EAEAEC] p-3">
                <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#5F636E]">{item.label}</div>
                <div className="mt-1 text-[22px] font-bold text-[#282C3F]">{item.value}</div>
              </div>
            ))}
          </div>
        ) : null}

        <section className="mt-5 rounded-lg border border-[#EAEAEC]">
          <div className="border-b border-[#EAEAEC] px-4 py-3">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search categories by name or slug…"
              className="w-full rounded-lg border border-[#EAEAEC] bg-white px-3 py-2 text-[13px] text-[#282C3F] placeholder:text-[#5F636E] focus:border-[#FF3F6C] focus:outline-none"
            />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select value={filterParent} onChange={(event) => setFilterParent(event.target.value)} className="rounded-lg border border-[#EAEAEC] bg-white px-2 py-1.5 text-[12px] text-[#282C3F]">
                <option value="">All parents</option>
                {parentOptions.map((category) => (
                  <option key={category.id} value={category.id}>{category.nameEn}</option>
                ))}
              </select>
              <select value={filterLevel} onChange={(event) => setFilterLevel(event.target.value)} className="rounded-lg border border-[#EAEAEC] bg-white px-2 py-1.5 text-[12px] text-[#282C3F]">
                <option value="">All levels</option>
                <option value="1">Mother Category</option>
                <option value="2">Category</option>
                <option value="3">Subcategory</option>
              </select>
              <select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)} className="rounded-lg border border-[#EAEAEC] bg-white px-2 py-1.5 text-[12px] text-[#282C3F]">
                <option value="all">All status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="archived">Archived</option>
              </select>
              <select value={sortKey} onChange={(event) => setSortKey(event.target.value)} className="rounded-lg border border-[#EAEAEC] bg-white px-2 py-1.5 text-[12px] text-[#282C3F]">
                <option value="default">Default order</option>
                <option value="name">Sort by name</option>
                <option value="products">Sort by product count</option>
                <option value="order">Sort by sort order</option>
              </select>
              <select value={sortDir} onChange={(event) => setSortDir(event.target.value as "asc" | "desc")} className="rounded-lg border border-[#EAEAEC] bg-white px-2 py-1.5 text-[12px] text-[#282C3F]">
                <option value="asc">Asc</option>
                <option value="desc">Desc</option>
              </select>
            </div>
          </div>
          {selected.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-b border-[#EAEAEC] bg-[#FAFAFB] px-4 py-2">
              <span className="text-[11.5px] font-semibold text-[#535766]">{selected.size} selected</span>
              <button type="button" disabled={bulkBusy} onClick={() => void bulkAction("activate")} className="rounded-lg border border-emerald-300 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 disabled:opacity-50">Activate</button>
              <button type="button" disabled={bulkBusy} onClick={() => void bulkAction("deactivate")} className="rounded-lg border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766] disabled:opacity-50">Deactivate</button>
              <button type="button" disabled={bulkBusy} onClick={() => void bulkAction("archive")} className="rounded-lg border border-amber-300 px-2.5 py-1.5 text-[11px] font-bold text-amber-700 disabled:opacity-50">Archive</button>
              <button type="button" disabled={bulkBusy} onClick={() => void bulkReorder()} className="rounded-lg border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766] disabled:opacity-50">Reorder</button>
              <button type="button" onClick={() => setSelected(new Set())} className="ml-auto rounded-lg border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766]">Clear</button>
            </div>
          ) : null}

          {loading ? (
            <div className="py-10 text-center text-[12px] text-[#5F636E]">Loading categories…</div>
          ) : visible.length === 0 ? (
            <div className="py-10 text-center text-[12px] text-[#5F636E]">No categories yet. Add the first one above.</div>
          ) : (
            <div className="divide-y divide-[#EAEAEC]">
              {visible.map((category) => (
                <div key={category.id} className="px-4 py-3 sm:px-6">
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selected.has(category.id)}
                      onChange={(event) => {
                        setSelected((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(category.id);
                          else next.delete(category.id);
                          return next;
                        });
                      }}
                      aria-label={`Select ${category.nameEn}`}
                      className="h-4 w-4 rounded border-[#D4D5D9] text-[#FF3F6C] focus:ring-[#FF3F6C]"
                    />
                    <div className="min-w-0 flex-1" style={{ paddingLeft: `${Math.max(0, category.level - 1) * 16}px` }}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#282C3F]">{category.nameEn}</span>
                        {category.nameBn ? <span className="text-[11px] text-[#5F636E]">{category.nameBn}</span> : null}
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${statusSwatch(category.isActive, category.archivedAt)}`}>
                          {statusLabel(category.isActive, category.archivedAt)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[#5F636E]">
                        /categories/{category.slug} · {category.path.map((node) => node.nameEn).join(" → ")}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#5F636E]">
                        {category.ownProductCount} products · {category.childCount} children · {category.attributeCount} attributes · updated {formatDateTime(category.updatedAt)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(category.id);
                          setEditDraft({
                            nameEn: category.nameEn,
                            nameBn: category.nameBn ?? "",
                            parentId: category.parentId ?? "",
                            slug: category.slug,
                            sortOrder: String(category.sortOrder),
                            isActive: category.isActive,
                            imageUrl: (category as { imageUrl?: string | null }).imageUrl ?? "",
                          });
                        }}
                        className="rounded-lg border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766]"
                      >
                        Edit
                      </button>
                      {category.archivedAt ? (
                        <button
                          type="button"
                          disabled={busyId === category.id}
                          onClick={() => run(category.id, `/api/admin/categories/${encodeURIComponent(category.id)}/restore`, { method: "POST" }, "Category restored.")}
                          className="rounded-lg border border-emerald-300 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 disabled:opacity-50"
                        >
                          Restore
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void previewImpact(category)}
                            className="rounded-lg border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766]"
                          >
                            Impact
                          </button>
                          <button
                            type="button"
                            onClick={() => void openHistory(category)}
                            className="rounded-lg border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766]"
                          >
                            History
                          </button>
                          <button
                            type="button"
                            disabled={busyId === category.id}
                            onClick={() =>
                              run(
                                category.id,
                                `/api/admin/categories/${encodeURIComponent(category.id)}`,
                                { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ isActive: !category.isActive }) },
                                category.isActive ? "Category hidden from shoppers." : "Category is live.",
                              )
                            }
                            className="rounded-lg border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766] disabled:opacity-50"
                          >
                            {category.isActive ? "Deactivate" : "Activate"}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === category.id}
                            onClick={() => run(category.id, `/api/admin/categories/${encodeURIComponent(category.id)}/move`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ direction: "UP" }) }, "Order changed.")}
                            className="rounded-lg border border-[#D4D5D9] px-2 py-1.5 text-[11px] font-bold text-[#535766] disabled:opacity-50"
                            aria-label={`Move ${category.nameEn} up`}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={busyId === category.id}
                            onClick={() => run(category.id, `/api/admin/categories/${encodeURIComponent(category.id)}/move`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ direction: "DOWN" }) }, "Order changed.")}
                            className="rounded-lg border border-[#D4D5D9] px-2 py-1.5 text-[11px] font-bold text-[#535766] disabled:opacity-50"
                            aria-label={`Move ${category.nameEn} down`}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            disabled={busyId === category.id}
                            onClick={() => run(category.id, `/api/admin/categories/${encodeURIComponent(category.id)}/archive`, { method: "POST" }, "Category archived.")}
                            className="rounded-lg border border-amber-300 px-2.5 py-1.5 text-[11px] font-bold text-amber-700 disabled:opacity-50"
                          >
                            Archive
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {editingId === category.id ? (
                    <div className="mt-3 rounded-lg border border-[#EAEAEC] bg-[#FAFAFB] p-3">
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                          <label className={labelClass} htmlFor={`edit-name-${category.id}`}>Name (English)</label>
                          <input id={`edit-name-${category.id}`} className={inputClass} value={editDraft.nameEn} maxLength={80} onChange={(event) => setEditDraft({ ...editDraft, nameEn: event.target.value })} />
                        </div>
                        <div>
                          <label className={labelClass} htmlFor={`edit-name-bn-${category.id}`}>Name (Bangla)</label>
                          <input id={`edit-name-bn-${category.id}`} className={inputClass} value={editDraft.nameBn} maxLength={80} onChange={(event) => setEditDraft({ ...editDraft, nameBn: event.target.value })} />
                        </div>
                        <div>
                          <label className={labelClass} htmlFor={`edit-parent-${category.id}`}>Under</label>
                          <select id={`edit-parent-${category.id}`} className={inputClass} value={editDraft.parentId} onChange={(event) => setEditDraft({ ...editDraft, parentId: event.target.value })}>
                            <option value="">Mother category (top level)</option>
                            {parentOptions
                              .filter((option) => option.id !== category.id)
                              .map((option) => (
                                <option key={option.id} value={option.id}>{`${"— ".repeat(Math.max(0, option.level - 1))}${option.nameEn}`}</option>
                              ))}
                          </select>
                        </div>
                        <div>
                          <label className={labelClass} htmlFor={`edit-slug-${category.id}`}>URL slug</label>
                          <input id={`edit-slug-${category.id}`} className={inputClass} value={editDraft.slug} maxLength={80} onChange={(event) => setEditDraft({ ...editDraft, slug: event.target.value })} />
                        </div>
                        <div>
                          <label className={labelClass} htmlFor={`edit-sort-${category.id}`}>Sort order</label>
                          <input id={`edit-sort-${category.id}`} className={inputClass} inputMode="numeric" value={editDraft.sortOrder} onChange={(event) => setEditDraft({ ...editDraft, sortOrder: event.target.value.replace(/\D/g, "") })} />
                        </div>
                        <div>
                          <label className={labelClass} htmlFor={`edit-active-${category.id}`}>Visible to shoppers</label>
                          <select id={`edit-active-${category.id}`} className={inputClass} value={editDraft.isActive ? "yes" : "no"} onChange={(event) => setEditDraft({ ...editDraft, isActive: event.target.value === "yes" })}>
                            <option value="yes">Active</option>
                            <option value="no">Inactive</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2 lg:col-span-3">
                          <label className={labelClass}>Category image</label>
                          <InFormImageUpload
                            value={editDraft.imageUrl || null}
                            altText="Category image"
                            onAssetChange={(_id, url) => setEditDraft((current) => ({ ...current, imageUrl: url ?? "" }))}
                            onRemove={() => setEditDraft((current) => ({ ...current, imageUrl: "" }))}
                          />
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button type="button" disabled={busyId === category.id} onClick={() => saveEdit(category)} className="h-9 rounded-lg bg-[#282C3F] px-3 text-[11.5px] font-bold text-white disabled:opacity-60">
                          {busyId === category.id ? "Saving…" : "Save changes"}
                        </button>
                        <button type="button" onClick={() => setEditingId("")} className="h-9 rounded-lg border border-[#D4D5D9] px-3 text-[11.5px] font-bold text-[#535766]">
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyId === category.id}
                          onClick={async () => {
                            if (!(await confirmAction({ title: `Delete “${category.nameEn}”?`, message: "Categories with products or children cannot be deleted.", confirmLabel: "Delete category", danger: true }))) return;
                            void run(category.id, `/api/admin/categories/${encodeURIComponent(category.id)}`, { method: "DELETE" }, "Category deleted.").then(() => setEditingId(""));
                          }}
                          className="h-9 rounded-lg border border-red-300 px-3 text-[11.5px] font-bold text-red-700 disabled:opacity-60"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          {filtered.length > pageSize ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAEAEC] px-4 py-3 text-[11.5px] text-[#5F636E]">
                <span>
                  {visible.length} of {filtered.length} shown
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage(safePage - 1)}
                    className="rounded-lg border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766] disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <span>
                    Page {safePage} of {pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= pageCount}
                    onClick={() => setPage(safePage + 1)}
                    className="rounded-lg border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766] disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
          ) : null}
        </section>
      </div>

      {impactId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => { setImpactId(""); setImpactData(null); }}>
          <div className="w-full max-w-md rounded-lg border border-[#EAEAEC] bg-white p-5 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <h2 className="text-[15px] font-bold text-[#282C3F]">Impact preview</h2>
            {impactLoading ? (
              <p className="mt-3 text-[12px] text-[#5F636E]">Loading impact data…</p>
            ) : impactData ? (
              <div className="mt-3 space-y-3">
                <p className="text-[12.5px] leading-5 text-[#535766]">{impactData.summary}</p>
                <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                  <div className="rounded-lg border border-[#EAEAEC] p-2.5">
                    <div className="font-semibold text-[#5F636E]">Products (direct)</div>
                    <div className="mt-0.5 text-[18px] font-bold text-[#282C3F]">{impactData.impact.directProducts}</div>
                  </div>
                  <div className="rounded-lg border border-[#EAEAEC] p-2.5">
                    <div className="font-semibold text-[#5F636E]">Products (descendants)</div>
                    <div className="mt-0.5 text-[18px] font-bold text-[#282C3F]">{impactData.impact.descendantProducts}</div>
                  </div>
                  <div className="rounded-lg border border-[#EAEAEC] p-2.5">
                    <div className="font-semibold text-[#5F636E]">Child categories</div>
                    <div className="mt-0.5 text-[18px] font-bold text-[#282C3F]">{impactData.impact.totalDescendants}</div>
                  </div>
                  <div className="rounded-lg border border-[#EAEAEC] p-2.5">
                    <div className="font-semibold text-[#5F636E]">Attributes</div>
                    <div className="mt-0.5 text-[18px] font-bold text-[#282C3F]">{impactData.impact.attributeCount}</div>
                  </div>
                </div>
                <div className={`rounded-lg p-2.5 text-[11.5px] font-semibold ${impactData.impact.canDelete ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                  {impactData.impact.canDelete ? "Safe to delete." : "Cannot delete until products and children are moved."}
                </div>
              </div>
            ) : null}
            <div className="mt-4 flex justify-end">
              <button type="button" onClick={() => { setImpactId(""); setImpactData(null); }} className="h-9 rounded-lg border border-[#D4D5D9] px-3 text-[11.5px] font-bold text-[#535766]">
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {historyId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setHistoryId("")}>
          <div className="max-h-[85vh] w-full max-w-lg overflow-auto rounded-lg border border-[#EAEAEC] bg-white p-5 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <h2 className="text-[15px] font-bold text-[#282C3F]">Version history — {historyName}</h2>
            {historyLoading ? (
              <p className="mt-3 text-[12px] text-[#5F636E]">Loading versions…</p>
            ) : historyRows.length === 0 ? (
              <p className="mt-3 text-[12px] text-[#5F636E]">No versions recorded yet.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {historyRows.map((row) => (
                  <div key={row.id} className="rounded-lg border border-[#EAEAEC] p-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="font-bold text-[#282C3F]">V{row.version}</span>
                      <span className="rounded-full bg-[#F4F4F5] px-2 py-0.5 text-[10.5px] font-semibold text-[#535766]">{row.action}</span>
                      <span className="text-[11px] text-[#5F636E]">{formatDateTime(row.createdAt)}</span>
                      {row.actor ? <span className="text-[11px] text-[#5F636E]">by {row.actor.email}</span> : null}
                      <button
                        type="button"
                        disabled={historyBusy === String(row.version)}
                        onClick={() => void restoreHistory(row.version)}
                        className="ml-auto rounded-lg border border-[#D4D5D9] px-2 py-1 text-[10.5px] font-bold text-[#535766] disabled:opacity-50"
                      >
                        Restore
                      </button>
                    </div>
                    {row.changed && Object.keys(row.changed).length > 0 ? (
                      <div className="mt-1.5 space-y-0.5 text-[11px] text-[#5F636E]">
                        {Object.entries(row.changed).slice(0, 6).map(([field, delta]) => (
                          <div key={field}>{field}: {String(delta.from ?? "—")} → {String(delta.to ?? "—")}</div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 flex justify-end">
              <button type="button" onClick={() => setHistoryId("")} className="h-9 rounded-lg border border-[#D4D5D9] px-3 text-[11.5px] font-bold text-[#535766]">
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
