"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Download, Rows3, Search } from "lucide-react";
import { downloadCsv, paginate, parseSavedViews, sortRows, type SavedView, type SortDir } from "./panel-lib";
import { EmptyState, SkeletonRows } from "./panel-ui";

export type Column<T> = {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  sortValue?: (row: T) => string | number;
  csvValue?: (row: T) => string;
  hideable?: boolean;
};

/**
 * The one panel table: sticky header, sorting, column visibility, density,
 * row selection + bulk bar, search, pagination, saved views (localStorage),
 * CSV export, skeleton/empty/error states. Selection is controlled by the
 * caller so bulk actions stay page-owned.
 */
export function DataTable<T extends { id: string }>({
  storageKey, columns, rows, loading, error, searchText, bulkActions, rowActions, onRowClick,
  emptyTitle = "Nothing here yet", perPage = 15,
}: {
  storageKey: string;
  columns: Column<T>[];
  rows: T[];
  loading?: boolean;
  error?: string;
  searchText?: (row: T) => string;
  bulkActions?: (selected: T[], clear: () => void) => ReactNode;
  rowActions?: (row: T) => ReactNode;
  onRowClick?: (row: T) => void;
  emptyTitle?: string;
  perPage?: number;
}) {
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(1);
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [hidden, setHidden] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [views, setViews] = useState<SavedView[]>([]);
  const [showColumns, setShowColumns] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`anan-panel-table-${storageKey}`);
      if (raw) {
        const saved = JSON.parse(raw) as { density?: "comfortable" | "compact"; hidden?: string[] };
        if (saved.density) setDensity(saved.density);
        if (Array.isArray(saved.hidden)) setHidden(saved.hidden);
      }
      setViews(parseSavedViews(localStorage.getItem(`anan-panel-views-${storageKey}`)));
    } catch { /* private mode */ }
  }, [storageKey]);

  useEffect(() => {
    try { localStorage.setItem(`anan-panel-table-${storageKey}`, JSON.stringify({ density, hidden })); } catch { /* ignore */ }
  }, [storageKey, density, hidden]);

  const visibleColumns = columns.filter((c) => !hidden.includes(c.key));
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const base = term && searchText ? rows.filter((r) => searchText(r).toLowerCase().includes(term)) : rows;
    const column = columns.find((c) => c.key === sortKey);
    return sortRows(base, column?.sortValue ?? null, sortDir);
  }, [rows, query, searchText, columns, sortKey, sortDir]);
  const { pageRows, totalPages, page: safePage } = paginate(filtered, page, perPage);
  const selectedRows = rows.filter((r) => selected.has(r.id));
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));

  function toggleSort(column: Column<T>) {
    if (!column.sortValue) return;
    if (sortKey === column.key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(column.key); setSortDir("asc"); }
  }
  function toggleRow(id: string) {
    setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  function saveView() {
    const name = window.prompt("Name this view");
    if (!name?.trim()) return;
    const next = [...views.filter((v) => v.name !== name.trim()),
      { name: name.trim(), query, filters: { sortKey: sortKey ?? "", sortDir } }].slice(0, 12);
    setViews(next);
    try { localStorage.setItem(`anan-panel-views-${storageKey}`, JSON.stringify(next)); } catch { /* ignore */ }
  }
  function exportCsv() {
    downloadCsv(`${storageKey}.csv`, [
      visibleColumns.map((c) => c.label),
      ...filtered.map((row) => visibleColumns.map((c) => c.csvValue ? c.csvValue(row) : "")),
    ]);
  }

  return (
    <section className="compact-card overflow-hidden">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#EAEAEC] px-3 py-2 panel-no-print">
        <label className="relative min-w-[180px] flex-1 sm:max-w-[280px]">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#5F636E]" aria-hidden />
          <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }}
            placeholder="Search this table…" aria-label="Search this table"
            className="compact-input !min-h-[32px] !pl-8 !text-[12px]" />
        </label>
        {views.map((view) => (
          <button key={view.name} type="button" className="compact-btn"
            onClick={() => { setQuery(view.query); setSortKey(view.filters.sortKey || null); setPage(1); }}>
            {view.name}
          </button>
        ))}
        <button type="button" className="compact-btn" onClick={saveView}>Save view</button>
        <span className="ml-auto flex items-center gap-1.5">
          <button type="button" className="compact-btn" aria-label="Toggle density"
            onClick={() => setDensity((d) => (d === "compact" ? "comfortable" : "compact"))}>
            <Rows3 size={13} aria-hidden /> {density === "compact" ? "Comfortable" : "Compact"}
          </button>
          <span className="relative">
            <button type="button" className="compact-btn" aria-expanded={showColumns}
              onClick={() => setShowColumns((v) => !v)}><Columns3 size={13} aria-hidden /> Columns</button>
            {showColumns ? (
              <span className="absolute right-0 z-20 mt-1 grid w-44 gap-1 rounded-[4px] border border-[#EAEAEC] bg-white p-2 shadow-lg panel-surface">
                {columns.filter((c) => c.hideable !== false).map((c) => (
                  <label key={c.key} className="flex items-center gap-2 text-[12px] font-semibold text-[#282C3F]">
                    <input type="checkbox" checked={!hidden.includes(c.key)}
                      onChange={() => setHidden((prev) => prev.includes(c.key) ? prev.filter((k) => k !== c.key) : [...prev, c.key])} />
                    {c.label}
                  </label>
                ))}
              </span>
            ) : null}
          </span>
          <button type="button" className="compact-btn" onClick={exportCsv}>
            <Download size={13} aria-hidden /> CSV
          </button>
        </span>
      </div>

      {selectedRows.length && bulkActions ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 panel-no-print" role="region" aria-label="Bulk actions">
          <span className="text-[12px] font-extrabold text-[#9F1239]">{selectedRows.length} selected</span>
          {bulkActions(selectedRows, () => setSelected(new Set()))}
          <button type="button" className="compact-btn ml-auto" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      ) : null}

      {error ? <p role="alert" className="px-3 py-2 text-[12px] font-semibold text-[#BE123C]">{error}</p> : null}
      {loading ? <SkeletonRows /> : !filtered.length ? (
        <EmptyState title={emptyTitle} sub={query ? "No rows match your search." : undefined} />
      ) : (
        <div className="compact-table-wrap max-h-[70vh] overflow-y-auto">
          <table className={`compact-table panel-table ${density === "compact" ? "panel-table-compact" : ""}`}>
            <thead className="sticky top-0 z-10">
              <tr>
                {bulkActions ? (
                  <th className="w-9"><input type="checkbox" aria-label="Select all on this page" checked={allOnPage}
                    onChange={() => setSelected((prev) => {
                      const next = new Set(prev);
                      pageRows.forEach((r) => allOnPage ? next.delete(r.id) : next.add(r.id));
                      return next;
                    })} /></th>
                ) : null}
                {visibleColumns.map((column) => (
                  <th key={column.key} aria-sort={sortKey === column.key ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                    {column.sortValue ? (
                      <button type="button" className="inline-flex items-center gap-1 uppercase tracking-[.08em]"
                        onClick={() => toggleSort(column)}>
                        {column.label}
                        {sortKey === column.key ? (sortDir === "asc" ? <ArrowUp size={11} aria-hidden /> : <ArrowDown size={11} aria-hidden />) : null}
                      </button>
                    ) : column.label}
                  </th>
                ))}
                {rowActions ? <th className="text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <tr key={row.id} data-clickable={onRowClick ? true : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={selected.has(row.id) ? "bg-[#FFF7F9]" : undefined}>
                  {bulkActions ? (
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label="Select row" checked={selected.has(row.id)}
                        onChange={() => toggleRow(row.id)} />
                    </td>
                  ) : null}
                  {visibleColumns.map((column) => <td key={column.key}>{column.render(row)}</td>)}
                  {rowActions ? <td className="text-right" onClick={(e) => e.stopPropagation()}>{rowActions(row)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAEAEC] px-3 py-2 text-[11.5px] text-[#535766] panel-no-print">
        <span>{filtered.length} row{filtered.length === 1 ? "" : "s"}{query ? ` matching “${query}”` : ""}</span>
        <span className="flex items-center gap-1.5">
          <button type="button" className="compact-btn" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>
            <ChevronLeft size={13} aria-hidden /> Prev
          </button>
          <span>Page {safePage} of {totalPages}</span>
          <button type="button" className="compact-btn" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)}>
            Next <ChevronRight size={13} aria-hidden />
          </button>
        </span>
      </div>
    </section>
  );
}
