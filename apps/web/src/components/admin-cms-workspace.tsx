"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format";

const ENTITIES = [
  { key: "hero", label: "Hero slides", icon: "image" },
  { key: "banners", label: "Banners", icon: "tag" },
  { key: "pages", label: "Pages", icon: "file-text" },
  { key: "sections", label: "Sections", icon: "layout" },
  { key: "campaigns", label: "Campaigns", icon: "zap" },
  { key: "blog", label: "Blog posts", icon: "pen-square" },
  { key: "navigation", label: "Navigation", icon: "list" },
  { key: "announcements", label: "Announcements", icon: "bell" },
] as const;

type EntityKey = (typeof ENTITIES)[number]["key"];
type EntityStatus = "DRAFT" | "REVIEW" | "APPROVED" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";

type Overview = {
  counts: Array<{ entity: string; total: number; statuses: Record<string, number> }>;
  media: { assets: number; bytes: number; pendingApproval?: number };
  recentAudit: Array<{ id: string; action: string; entityType: string; entityId: string; createdAt: string }>;
  analytics: { days: number; events: Array<{ entityType: string; event: string; count: number }>; topPages: unknown[]; topPosts: unknown[] };
};

type Row = Record<string, unknown> & { id: string; status?: string; updatedAt?: string };
type MediaAsset = { id: string; fileName: string; kind: string; url: string; altText?: string | null; sizeBytes?: number; createdAt?: string; approvalStatus?: string };

/** Fields each content type needs. Keys match the API sanitize() map. */
const FIELDS: Record<EntityKey, Array<{ key: string; label: string; type?: "text" | "textarea" | "number" | "datetime-local" | "select"; options?: string[]; required?: boolean }>> = {
  hero: [
    { key: "title", label: "Title", required: true },
    { key: "subtitle", label: "Subtitle" },
    { key: "desktopImageUrl", label: "Desktop image URL", required: true },
    { key: "mobileImageUrl", label: "Mobile image URL" },
    { key: "ctaText", label: "Button text" },
    { key: "ctaUrl", label: "Button link" },
    { key: "sortOrder", label: "Sort order", type: "number" },
  ],
  banners: [
    { key: "name", label: "Name", required: true },
    { key: "imageUrl", label: "Image URL", required: true },
    { key: "placement", label: "Placement", type: "select", options: ["HOMEPAGE_HERO", "HOMEPAGE_PROMO", "CATEGORY", "COLLECTION", "FLASH_SALE", "FESTIVAL", "STORE", "DIGITAL", "AI_SUBSCRIPTION", "GAMING", "MOBILE_APP", "FOOTER"] },
    { key: "title", label: "Title" },
    { key: "subtitle", label: "Subtitle" },
    { key: "ctaText", label: "Button text" },
    { key: "ctaUrl", label: "Button link" },
    { key: "sortOrder", label: "Sort order", type: "number" },
  ],
  pages: [
    { key: "titleEn", label: "Title (English)", required: true },
    { key: "slug", label: "Slug (about, terms…)", required: true },
    { key: "heroTitleEn", label: "Hero title" },
    { key: "heroSubtitleEn", label: "Hero subtitle" },
    { key: "contentEn", label: "Body text", type: "textarea" },
    { key: "ctaText", label: "Button text" },
    { key: "ctaUrl", label: "Button link" },
    { key: "seoTitle", label: "SEO title" },
    { key: "seoDescription", label: "SEO description" },
  ],
  sections: [
    { key: "headingEn", label: "Heading" },
    { key: "subtitleEn", label: "Subtitle" },
    { key: "sectionType", label: "Section type", type: "select", required: true, options: ["TOP_CATEGORIES", "PRODUCT_GRID", "PRODUCT_RAIL", "FLASH_SALE", "FEATURED_STORES", "SOCIAL_HIGHLIGHTS", "BANNER", "RICH_TEXT", "NEWSLETTER", "BLOG_HIGHLIGHTS", "CAMPAIGN", "CUSTOM"] },
    { key: "surface", label: "Surface", type: "select", options: ["HOMEPAGE", "PAGE"] },
    { key: "sortOrder", label: "Sort order", type: "number" },
    { key: "content", label: "Content JSON (rich text / campaign)", type: "textarea" },
    { key: "config", label: "Config JSON (limit, sort)", type: "textarea" },
  ],
  campaigns: [
    { key: "name", label: "Name", required: true },
    { key: "slug", label: "Slug", required: true },
    { key: "descriptionEn", label: "Description", type: "textarea" },
    { key: "imageUrl", label: "Image URL" },
    { key: "landingUrl", label: "Landing link" },
    { key: "sortOrder", label: "Sort order", type: "number" },
  ],
  blog: [
    { key: "titleEn", label: "Title (English)", required: true },
    { key: "slug", label: "Slug", required: true },
    { key: "excerptEn", label: "Excerpt", type: "textarea" },
    { key: "contentEn", label: "Body text", type: "textarea" },
    { key: "featuredImageUrl", label: "Featured image URL" },
    { key: "category", label: "Category" },
    { key: "readingMinutes", label: "Reading minutes", type: "number" },
  ],
  navigation: [
    { key: "labelEn", label: "Link label", required: true },
    { key: "href", label: "Link URL", required: true },
    { key: "location", label: "Location", type: "select", options: ["HEADER", "FOOTER", "FOOTER_LEGAL", "MOBILE"] },
    { key: "groupLabel", label: "Footer group" },
    { key: "sortOrder", label: "Sort order", type: "number" },
  ],
  announcements: [
    { key: "title", label: "Title", required: true },
    { key: "message", label: "Message", required: true, type: "textarea" },
    { key: "kind", label: "Kind", type: "select", options: ["BAR", "POPUP", "MODAL", "MAINTENANCE", "COOKIE", "APP_UPDATE", "SHIPPING"] },
    { key: "ctaText", label: "Button text" },
    { key: "ctaUrl", label: "Button link" },
    { key: "sortOrder", label: "Sort order", type: "number" },
  ],
};

const TITLE_KEYS: Record<EntityKey, string[]> = {
  hero: ["title", "subtitle"],
  banners: ["name", "title"],
  pages: ["titleEn", "slug"],
  sections: ["headingEn", "sectionType"],
  campaigns: ["name", "slug"],
  blog: ["titleEn", "slug"],
  navigation: ["labelEn", "href"],
  announcements: ["title", "message"],
};

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "The CMS service is unavailable.");
  return payload;
}

function statusSwatch(status: string) {
  const map: Record<string, string> = {
    DRAFT: "bg-gray-200 text-gray-800",
    REVIEW: "bg-amber-100 text-amber-800",
    APPROVED: "bg-sky-100 text-sky-800",
    SCHEDULED: "bg-purple-100 text-purple-800",
    PUBLISHED: "bg-emerald-100 text-emerald-800",
    ARCHIVED: "bg-slate-200 text-slate-700",
  };
  return map[status] ?? "bg-gray-200 text-gray-800";
}

const inputClass = "w-full rounded-[4px] border border-[#EAEAEC] px-2.5 py-2 text-[13px] text-[#282C3F] outline-none focus:border-[#FF3F6C]";

export function AdminCmsWorkspace() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [entity, setEntity] = useState<EntityKey>("hero");
  const [rows, setRows] = useState<Row[]>([]);
  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [scheduleFor, setScheduleFor] = useState<string | null>(null);
  const [scheduleAt, setScheduleAt] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  const [mediaBusy, setMediaBusy] = useState("");

  const loadOverview = useCallback(async () => {
    const data = (await api("/api/cms/admin/overview")) as Overview;
    setOverview(data);
  }, []);

  const loadRows = useCallback(async () => {
    const query = new URLSearchParams();
    if (statusFilter !== "all") query.set("status", statusFilter);
    if (search.trim()) query.set("q", search.trim());
    const suffix = query.toString() ? `?${query}` : "";
    const data = (await api(`/api/cms/admin/content/${entity}${suffix}`)) as Row[];
    setRows(Array.isArray(data) ? data : []);
  }, [entity, statusFilter, search]);

  const loadMedia = useCallback(async () => {
    const data = (await api("/api/cms/admin/media")) as { assets?: MediaAsset[] };
    setMedia(data.assets ?? []);
  }, []);

  const loadAll = useCallback(async () => {
    setError("");
    try {
      await Promise.all([loadOverview(), loadRows(), loadMedia()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load CMS data.");
    }
  }, [loadOverview, loadRows, loadMedia]);

  useEffect(() => { void loadAll(); }, [loadAll]);

  function startNew() {
    setEditingId(null);
    setForm({});
    setMessage("");
  }

  function startEdit(row: Row) {
    const next: Record<string, string> = {};
    for (const field of FIELDS[entity]) {
      const value = row[field.key];
      next[field.key] = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    }
    setForm(next);
    setEditingId(row.id);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save"); setMessage(""); setError("");
    try {
      const body: Record<string, unknown> = {};
      for (const field of FIELDS[entity]) {
        const value = (form[field.key] ?? "").trim();
        if (!value && !field.required) continue;
        if (field.key === "content" || field.key === "config") {
          body[field.key] = value ? JSON.parse(value) : null;
        } else if (field.type === "number") {
          body[field.key] = value ? Number(value) : undefined;
        } else {
          body[field.key] = value;
        }
      }
      if (entity === "sections" && !body.surface) body.surface = "HOMEPAGE";
      if (editingId) {
        await api(`/api/cms/admin/content/${entity}/${editingId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        setMessage("Changes saved.");
      } else {
        await api(`/api/cms/admin/content/${entity}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        setMessage("Created as draft. Submit, approve, then publish when ready.");
      }
      startNew();
      await loadAll();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Save failed.");
    } finally {
      setBusy("");
    }
  }

  async function act(row: Row, action: string, startAt?: string) {
    setBusy(row.id); setError(""); setMessage("");
    try {
      const body: Record<string, unknown> = {};
      if (action === "schedule") {
        if (!startAt) { setError("Choose the schedule start date and time first."); return; }
        body.startAt = startAt;
      }
      await api(`/api/cms/admin/content/${entity}/${row.id}/${action}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      setMessage(`${action === "publish" ? "Published — now live." : action === "approve" ? "Approved." : action === "submit" ? "Sent for review." : action === "schedule" ? "Scheduled. It goes live automatically at the chosen time." : "Archived."}`);
      setScheduleFor(null);
      await loadAll();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Action failed.");
    } finally {
      setBusy("");
    }
  }

  async function reviewMedia(asset: MediaAsset, decision: "APPROVE" | "REJECT") {
    setMediaBusy(asset.id); setError(""); setMessage("");
    try {
      await api(`/api/cms/admin/media/${asset.id}/${decision.toLowerCase()}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}),
      });
      setMessage(decision === "APPROVE" ? `Media approved: ${asset.fileName} is now served publicly.` : `Media rejected: ${asset.fileName} stays hidden. Replace the file to resubmit.`);
      await Promise.all([loadMedia(), loadOverview()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Media review failed.");
    } finally {
      setMediaBusy("");
    }
  }

  async function remove(row: Row) {
    if (!window.confirm(`Delete or archive this ${entity.slice(0, -1)}? Published items are archived, drafts are deleted.`)) return;
    setBusy(row.id); setError(""); setMessage("");
    try {
      const result = (await api(`/api/cms/admin/content/${entity}/${row.id}`, { method: "DELETE" })) as { archived?: boolean; deleted?: boolean };
      setMessage(result.archived ? "Archived." : "Deleted.");
      await loadAll();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Delete failed.");
    } finally {
      setBusy("");
    }
  }

  function titleOf(row: Row) {
    for (const key of TITLE_KEYS[entity]) {
      const value = row[key];
      if (typeof value === "string" && value.trim()) return value;
    }
    return row.id;
  }

  const totals = new Map((overview?.counts ?? []).map((item) => [item.entity, item]));

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        <h1 className="text-[20px] font-bold text-[#282C3F]">Content management</h1>
        <p className="mt-1 text-[12px] text-[#5F636E]">
          Publish and manage the storefront content: hero slides, banners, pages, sections, blog posts, navigation and announcements.
        </p>

        {error ? <section className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</section> : null}
        {message ? <section className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{message}</section> : null}

        <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {ENTITIES.map((item) => {
            const count = totals.get(item.key);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => { setEntity(item.key); startNew(); }}
                className={`rounded-lg border p-3 text-left transition ${entity === item.key ? "border-[#FF3F6C] bg-[#FFF0F4]" : "border-[#EAEAEC] hover:border-[#FF3F6C]"}`}
              >
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#5F636E]">{item.label}</div>
                <div className="mt-1 text-[22px] font-bold text-[#282C3F]">{count?.total ?? 0}</div>
                <div className="mt-1 flex gap-2 text-[11px]">
                  <span className="text-emerald-700">{count?.statuses.PUBLISHED ?? 0} live</span>
                  <span className="text-gray-500">·</span>
                  <span className="text-amber-700">{count?.statuses.DRAFT ?? 0} draft</span>
                  <span className="text-gray-500">·</span>
                  <span className="text-slate-600">{count?.statuses.ARCHIVED ?? 0} archived</span>
                </div>
              </button>
            );
          })}
        </section>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_380px]">
          <section>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-bold text-[#282C3F]">{ENTITIES.find((item) => item.key === entity)?.label}</h2>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search title or slug"
                className="ml-auto h-9 w-44 rounded-[4px] border border-[#EAEAEC] px-2.5 text-[12px] outline-none focus:border-[#FF3F6C]"
              />
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="h-9 rounded-[4px] border border-[#EAEAEC] px-2 text-[12px] outline-none focus:border-[#FF3F6C]"
              >
                <option value="all">All statuses</option>
                {(["DRAFT", "REVIEW", "APPROVED", "SCHEDULED", "PUBLISHED", "ARCHIVED"] as const).map((status) => (
                  <option key={status} value={status}>{status}</option>
                ))}
              </select>
            </div>

            {rows.length === 0 ? (
              <p className="mt-6 rounded-lg border border-dashed border-[#D4D5D9] p-6 text-center text-[12px] text-[#5F636E]">
                Nothing here yet. Create the first {ENTITIES.find((item) => item.key === entity)?.label.toLowerCase()} on the right.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-[#EAEAEC] rounded-lg border border-[#EAEAEC]">
                {rows.map((row) => (
                  <article key={row.id} className="flex flex-wrap items-center gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-[#282C3F]">{titleOf(row)}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#5F636E]">
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${statusSwatch(String(row.status ?? "DRAFT"))}`}>{String(row.status ?? "DRAFT")}</span>
                        <span>Updated {row.updatedAt ? formatDateTime(row.updatedAt) : "—"}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {row.status === "DRAFT" ? <button type="button" disabled={busy === row.id} onClick={() => void act(row, "submit")} className="rounded-[4px] bg-amber-500 px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">Submit for review</button> : null}
                      {row.status === "REVIEW" ? <button type="button" disabled={busy === row.id} onClick={() => void act(row, "approve")} className="rounded-[4px] bg-sky-600 px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">Approve</button> : null}
                      {(row.status === "APPROVED" || row.status === "REVIEW") ? <button type="button" disabled={busy === row.id} onClick={() => void act(row, "publish")} className="rounded-[4px] bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">Publish</button> : null}
                      {row.status !== "SCHEDULED" && row.status !== "ARCHIVED" ? (
                        scheduleFor === row.id ? (
                          <span className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="datetime-local"
                              value={scheduleAt}
                              min={new Date().toISOString().slice(0, 16)}
                              onChange={(event) => setScheduleAt(event.target.value)}
                              aria-label="Schedule start"
                              className="h-8 rounded-[4px] border border-[#EAEAEC] px-2 text-[11px] outline-none focus:border-[#FF3F6C]"
                            />
                            <button type="button" disabled={busy === row.id} onClick={() => void act(row, "schedule", scheduleAt)} className="rounded-[4px] bg-purple-600 px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">Confirm schedule</button>
                            <button type="button" onClick={() => setScheduleFor(null)} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[11px] font-bold text-[#282C3F]">Cancel</button>
                          </span>
                        ) : (
                          <button type="button" disabled={busy === row.id} onClick={() => { setScheduleFor(row.id); setScheduleAt(new Date(Date.now() + 3600_000).toISOString().slice(0, 16)); }} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[11px] font-bold text-[#282C3F] disabled:opacity-50">Schedule</button>
                        )
                      ) : null}
                      {row.status === "SCHEDULED" ? <span className="text-[11px] text-[#5F636E]">Goes live automatically at its start time.</span> : null}
                      {row.status === "PUBLISHED" ? <button type="button" disabled={busy === row.id} onClick={() => void act(row, "archive")} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[11px] font-bold text-[#282C3F] disabled:opacity-50">Unpublish</button> : null}
                      <button type="button" disabled={busy === row.id} onClick={() => startEdit(row)} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[11px] font-bold text-[#282C3F] disabled:opacity-50">Edit</button>
                      <button type="button" disabled={busy === row.id} onClick={() => void remove(row)} className="rounded-[4px] border border-rose-200 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 disabled:opacity-50">Delete</button>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <section className="mt-8">
              <h3 className="text-[14px] font-bold text-[#282C3F]">Media library</h3>
              <p className="mt-1 text-[11px] text-[#5F636E]">
                {overview?.media.assets ?? 0} files · {Math.round((overview?.media.bytes ?? 0) / 1024)} KB
                {overview?.media.pendingApproval ? ` · ${overview.media.pendingApproval} awaiting approval` : ""}.
                New uploads start as Pending and are not served publicly until approved here.
              </p>
              {media.length ? (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {media.slice(0, 12).map((asset) => {
                    const status = asset.approvalStatus ?? "PENDING";
                    return (
                      <figure key={asset.id} className="overflow-hidden rounded-[4px] border border-[#EAEAEC]">
                        {asset.kind === "IMAGE" ? (
                          <img src={asset.url} alt={asset.altText ?? asset.fileName} className="h-20 w-full object-cover" />
                        ) : (
                          <div className="flex h-20 items-center justify-center bg-[#F5F5F6] text-[10px] font-bold uppercase text-[#5F636E]">{asset.kind}</div>
                        )}
                        <figcaption className="px-2 py-1.5">
                          <span className="block truncate text-[10px] text-[#535766]">{asset.fileName}</span>
                          <span className={`mt-1 inline-block rounded-full px-1.5 py-0.5 text-[9px] font-bold ${status === "APPROVED" ? "bg-emerald-100 text-emerald-800" : status === "REJECTED" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"}`}>{status}</span>
                          {status !== "APPROVED" ? (
                            <span className="mt-1.5 flex gap-1">
                              <button type="button" disabled={mediaBusy === asset.id} onClick={() => void reviewMedia(asset, "APPROVE")} className="rounded-[3px] bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white disabled:opacity-50">Approve</button>
                              <button type="button" disabled={mediaBusy === asset.id} onClick={() => void reviewMedia(asset, "REJECT")} className="rounded-[3px] border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-700 disabled:opacity-50">Reject</button>
                            </span>
                          ) : null}
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
              ) : null}
            </section>

            {overview?.recentAudit.length ? (
              <section className="mt-8">
                <h3 className="text-[14px] font-bold text-[#282C3F]">Recent CMS activity</h3>
                <ul className="mt-2 space-y-1 text-[11px] text-[#535766]">
                  {overview.recentAudit.slice(0, 8).map((entry) => (
                    <li key={entry.id}>
                      <b>{entry.action}</b> · {entry.entityType} · {formatDateTime(entry.createdAt)}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </section>

          <aside>
            <form onSubmit={save} className="rounded-lg border border-[#EAEAEC] p-4">
              <h3 className="text-[15px] font-bold text-[#282C3F]">
                {editingId ? "Edit item" : `New ${ENTITIES.find((item) => item.key === entity)?.label.replace(/s$/, "")}`}
              </h3>
              <div className="mt-4 space-y-3">
                {FIELDS[entity].map((field) => (
                  <label key={field.key} className="block text-[11px] font-semibold text-[#535766]">
                    {field.label}{field.required ? " *" : ""}
                    {field.type === "textarea" ? (
                      <textarea
                        rows={field.key === "content" || field.key === "config" ? 3 : 5}
                        value={form[field.key] ?? ""}
                        required={field.required}
                        onChange={(event) => setForm((old) => ({ ...old, [field.key]: event.target.value }))}
                        className={`${inputClass} mt-1`}
                      />
                    ) : field.type === "select" ? (
                      <select
                        value={form[field.key] ?? (field.options?.[0] ?? "")}
                        required={field.required}
                        onChange={(event) => setForm((old) => ({ ...old, [field.key]: event.target.value }))}
                        className={`${inputClass} mt-1`}
                      >
                        {field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    ) : (
                      <input
                        type={field.type === "number" ? "number" : "text"}
                        value={form[field.key] ?? ""}
                        required={field.required}
                        onChange={(event) => setForm((old) => ({ ...old, [field.key]: event.target.value }))}
                        className={`${inputClass} mt-1`}
                      />
                    )}
                  </label>
                ))}
              </div>
              <div className="mt-4 flex gap-2">
                <button type="submit" disabled={busy === "save"} className="rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-4 py-2 text-[12px] font-bold text-white disabled:opacity-50">
                  {busy === "save" ? "Saving…" : editingId ? "Save changes" : "Create draft"}
                </button>
                {editingId ? (
                  <button type="button" onClick={startNew} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-[12px] font-bold text-[#282C3F]">
                    Cancel edit
                  </button>
                ) : null}
              </div>
              <p className="mt-3 text-[11px] leading-5 text-[#5F636E]">
                New items start as drafts. Submit → approve → publish makes them live. Schedule sets a future start time.
              </p>
            </form>
          </aside>
        </div>
      </div>
    </main>
  );
}
