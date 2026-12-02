"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateTime, formatTaka } from "@/lib/format";

type Category = {
  id: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  descriptionEn: string | null;
  descriptionBn: string | null;
  imageUrl: string | null;
  bannerUrl: string | null;
  icon: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  isActive: boolean;
  archivedAt: string | null;
  parentId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  _count: { products: number; children: number; attributes: number };
};

type Overview = {
  active: number;
  inactive: number;
  archived: number;
  total: number;
};

type CategoriesApi = {
  categories: Category[];
  overview: Overview;
  pagination: { page: number; limit: number; total: number };
};

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "The category service is unavailable.");
  return payload;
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
  const [categories, setCategories] = useState<Category[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api("/api/admin/categories");
      setCategories((data as CategoriesApi).categories ?? []);
      setOverview((data as CategoriesApi).overview ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load categories.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = search.trim()
    ? categories.filter(
      (category) =>
        category.nameEn.toLowerCase().includes(search.toLowerCase()) ||
        category.slug.toLowerCase().includes(search.toLowerCase())
    )
    : categories;

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
        <h1 className="text-[20px] font-bold text-[#282C3F]">Categories</h1>
        <p className="mt-1 text-[12px] text-[#94969F]">
          Manage the catalogue tree: mother categories, categories and subcategories.
        </p>

        {error ? (
          <section className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </section>
        ) : null}

        <section className="mt-6 border border-[#EAEAEC] rounded-lg">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-[12px] text-[#94969F]">
              Loading categories…
            </div>
          ) : overview ? (
            <>
              <div className="grid grid-cols-2 gap-4 border-b border-[#EAEAEC] p-4 sm:grid-cols-4">
                <div className="rounded-lg border border-[#EAEAEC] p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#94969F]">
                    Total
                  </div>
                  <div className="mt-1 text-[24px] font-bold text-[#282C3F]">
                    {overview.total}
                  </div>
                </div>
                <div className="rounded-lg border border-[#EAEAEC] p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#94969F]">
                    Active
                  </div>
                  <div className="mt-1 text-[24px] font-bold text-emerald-700">
                    {overview.active}
                  </div>
                </div>
                <div className="rounded-lg border border-[#EAEAEC] p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#94969F]">
                    Inactive
                  </div>
                  <div className="mt-1 text-[24px] font-bold text-gray-600">
                    {overview.inactive}
                  </div>
                </div>
                <div className="rounded-lg border border-[#EAEAEC] p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#94969F]">
                    Archived
                  </div>
                  <div className="mt-1 text-[24px] font-bold text-slate-600">
                    {overview.archived}
                  </div>
                </div>
              </div>

              <div className="px-4 py-3">
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search categories by name or slug…"
                  className="mt-2 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 py-2 text-[13px] text-[#282C3F] shadow-sm placeholder:text-[#94969F] focus:border-[#FF3F6C] focus:outline-none"
                />
              </div>

              {filtered.length === 0 ? (
                <div className="py-8 text-center text-[12px] text-[#94969F]">
                  No categories match the current search.
                </div>
              ) : (
                <div className="divide-y divide-[#EAEAEC]">
                  {filtered.map((category) => (
                    <div
                      key={category.id}
                      className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6"
                    >
                      <img
                        src={category.imageUrl ?? undefined}
                        alt={category.nameEn}
                        className="h-12 w-12 rounded-lg object-cover bg-[#F5F5F6]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#282C3F]">{category.nameEn}</span>
                          {category.nameBn ? (
                            <span className="text-[11px] text-[#94969F]">{category.nameBn}</span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-[12px] text-[#94969F]">
                          /categories/{category.slug}
                          {category.parentId ? ` · under ${category.parentId.slice(0, 8)}…` : null}
                        </div>
                        <div className="mt-1 text-[11px] text-[#94969F]">
                          {category._count.products} products ·
                          {category._count.children} subcategories ·
                          {category._count.attributes} attributes
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusSwatch(category.isActive, category.archivedAt)}`}>
                          {statusLabel(category.isActive, category.archivedAt)}
                        </span>
                        <span className="text-[11px] text-[#94969F] whitespace-nowrap">
                          {formatDateTime(category.updatedAt)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </section>

        <section className="mt-6 border border-dashed border-[#D4D5D9] rounded-lg p-6 text-center text-[12px] text-[#94969F]">
          Connect the ANAN API to create, update and archive categories. The admin category endpoints live under{" "}
          <code className="rounded bg-[#F5F5F6] px-1 py-0.5 text-[11px] font-mono text-[#282C3F]">/api/admin/categories</code>.
        </section>
      </div>
    </main>
  );
}
