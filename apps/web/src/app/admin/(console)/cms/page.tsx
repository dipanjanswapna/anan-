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

type EntityStatus = "DRAFT" | "REVIEW" | "APPROVED" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";

type EntityRow = {
  id: string;
  key: string;
  status: EntityStatus;
  title: string;
  updatedAt: string;
};

type Overview = {
  totals: Record<string, { total: number; published: number; draft: number; archived: number }>;
  recent: EntityRow[];
};

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "The CMS service is unavailable.");
  return payload;
}

function statusLabel(status: EntityStatus) {
  return status.replaceAll("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
}

function statusSwatch(status: EntityStatus) {
  const map: Record<EntityStatus, string> = {
    DRAFT: "bg-gray-200 text-gray-800",
    REVIEW: "bg-amber-100 text-amber-800",
    APPROVED: "bg-sky-100 text-sky-800",
    SCHEDULED: "bg-purple-100 text-purple-800",
    PUBLISHED: "bg-emerald-100 text-emerald-800",
    ARCHIVED: "bg-slate-200 text-slate-700",
  };
  return map[status] ?? "bg-gray-200 text-gray-800";
}

export default function AdminCmsPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [entityFilter, setEntityFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api("/api/cms/admin/overview");
      setOverview(data as Overview);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load CMS overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = (overview?.recent ?? []).filter((row) => {
    if (entityFilter !== "all" && row.key !== entityFilter) return false;
    if (statusFilter !== "all" && row.status !== statusFilter) return false;
    return true;
  });

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
        <h1 className="text-[20px] font-bold text-[#282C3F]">Content management</h1>
        <p className="mt-1 text-[12px] text-[#94969F]">
          Publish and manage the storefront content: hero slides, banners, pages, sections, blog posts and navigation.
        </p>

        {error ? (
          <section className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </section>
        ) : null}

        <section className="mt-6">
          <div className="flex flex-wrap gap-2">
            <select
              value={entityFilter}
              onChange={(event) => setEntityFilter(event.target.value)}
              className="rounded-lg border border-[#EAEAEC] bg-white px-3 py-2 text-[13px] text-[#282C3F] shadow-sm focus:border-[#FF3F6C] focus:outline-none"
            >
              <option value="all">All content types</option>
              {ENTITIES.map((entity) => (
                <option key={entity.key} value={entity.key}>
                  {entity.label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="rounded-lg border border-[#EAEAEC] bg-white px-3 py-2 text-[13px] text-[#282C3F] shadow-sm focus:border-[#FF3F6C] focus:outline-none"
            >
              <option value="all">All statuses</option>
              {(["DRAFT", "REVIEW", "APPROVED", "SCHEDULED", "PUBLISHED", "ARCHIVED"] as const).map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="mt-6 border border-[#EAEAEC] rounded-lg">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-[12px] text-[#94969F]">
              Loading CMS overview…
            </div>
          ) : overview ? (
            <>
              <div className="grid grid-cols-2 gap-4 p-4 border-b border-[#EAEAEC] sm:grid-cols-4">
                {ENTITIES.slice(0, 4).map((entity) => {
                  const totals = overview.totals[entity.key];
                  return (
                    <div key={entity.key} className="rounded-lg border border-[#EAEAEC] p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#94969F]">
                        {entity.label}
                      </div>
                      <div className="mt-1 text-[24px] font-bold text-[#282C3F]">
                        {totals?.total ?? 0}
                      </div>
                      <div className="mt-1 flex gap-2 text-[11px]">
                        <span className="text-emerald-700">{totals?.published ?? 0} live</span>
                        <span className="text-gray-500">·</span>
                        <span className="text-amber-700">{totals?.draft ?? 0} draft</span>
                        <span className="text-gray-500">·</span>
                        <span className="text-slate-600">{totals?.archived ?? 0} archived</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {filtered.length === 0 ? (
                <div className="py-8 text-center text-[12px] text-[#94969F]">
                  No content items match the current filters.
                </div>
              ) : (
                <table className="min-w-full divide-y divide-[#EAEAEC]">
                  <thead className="bg-[#F5F5F6] text-[11px] uppercase tracking-wide text-[#535766]">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold">Type</th>
                      <th className="px-4 py-3 text-left font-semibold">Status</th>
                      <th className="px-4 py-3 text-left font-semibold">Title</th>
                      <th className="px-4 py-3 text-left font-semibold">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAEAEC] text-[13px]">
                    {filtered.map((row) => (
                      <tr key={row.id} className="hover:bg-[#FFF0F4]/40">
                        <td className="px-4 py-3 font-medium text-[#282C3F]">
                          {ENTITIES.find((entity) => entity.key === row.key)?.label ?? row.key}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusSwatch(row.status)}`}>
                            {statusLabel(row.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[#282C3F]">{row.title}</td>
                        <td className="px-4 py-3 text-[#94969F]">
                          {formatDateTime(row.updatedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          ) : null}
        </section>

        <section className="mt-6 border border-dashed border-[#D4D5D9] rounded-lg p-6 text-center text-[12px] text-[#94969F]">
          Connect the ANAN API to manage content items. The CMS admin endpoints live under{" "}
          <code className="rounded bg-[#F5F5F6] px-1 py-0.5 text-[11px] font-mono text-[#282C3F]">/api/cms/admin/*</code>.
        </section>
      </div>
    </main>
  );
}
