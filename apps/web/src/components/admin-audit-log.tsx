"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

type AuditEntry = {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata: unknown;
  createdAt: string;
  actor: { id: string; name: string | null; email: string | null; role: string } | null;
};

type AuditPayload = {
  items: AuditEntry[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
};

export function AdminAuditLog() {
  const [data, setData] = useState<AuditPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const load = useCallback(async (p: number) => {
    setError(null);
    try {
      const response = await fetch(`/api/admin/audit?page=${p}&limit=50`, { cache: "no-store" });
      if (!response.ok) {
        setError("Could not load audit log.");
        return;
      }
      const payload = (await response.json()) as AuditPayload;
      setData(payload);
    } catch {
      setError("Audit service unavailable.");
    }
  }, []);

  useEffect(() => { void load(page); }, [load, page]);

  return (
    <main className="min-h-screen bg-white">
      <div className="container-shell py-6 sm:py-8">
        <div className="flex items-center gap-2">
          <ShieldCheck size={20} className="text-[#C21847]" aria-hidden />
          <h1 className="text-[20px] font-bold text-[#282C3F] sm:text-[24px]">Server audit log</h1>
        </div>
        <p className="mt-1 text-[12px] text-[#535766]">
          Real entries written by the API. Newest first. {data ? `${data.pagination.total} total` : ""}
        </p>

        {error ? (
          <p className="mt-4 text-[12px] text-[#C21847]">{error}</p>
        ) : null}

        {!data && !error ? (
          <p className="mt-4 text-[12px] text-[#5F636E]">Loading…</p>
        ) : null}

        {data && data.items.length === 0 ? (
          <p className="mt-4 text-[12px] text-[#5F636E]">No audit entries yet.</p>
        ) : null}

        {data && data.items.length > 0 ? (
          <div className="mt-4 overflow-x-auto rounded-[4px] border border-[#EAEAEC]">
            <table className="min-w-full text-[12px]">
              <thead className="bg-[#F5F5F6] text-left text-[11px] font-bold uppercase tracking-[.04em] text-[#535766]">
                <tr>
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Actor</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Target</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.id} className="border-t border-[#EAEAEC]">
                    <td className="whitespace-nowrap px-3 py-2 text-[#5F636E]">{new Date(row.createdAt).toLocaleString()}</td>
                    <td className="px-3 py-2 text-[#282C3F]">{row.actor?.name ?? row.actor?.email ?? "—"}</td>
                    <td className="px-3 py-2 font-bold text-[#282C3F]">{row.action}</td>
                    <td className="px-3 py-2 text-[#535766]">{row.targetType} · {row.targetId}</td>
                  </tr>
                ))}
                {data.items.map((row) => {
                  const meta = row.metadata as { message?: string; stack?: string } | null;
                  if (!meta?.message) return null;
                  return (
                    <tr key={`${row.id}-detail`} className="border-t border-[#F5F5F6] bg-[#FAFAFA]">
                      <td colSpan={4} className="px-3 py-2 text-[11px] text-[#535766]">
                        <span className="font-bold text-[#C21847]">Detail:</span> {meta.message}
                        {meta.stack ? (
                          <details className="mt-1">
                            <summary className="cursor-pointer text-[10px] font-bold uppercase tracking-[.04em] text-[#5F636E]">Stack trace</summary>
                            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-[10px] text-[#5F636E]">{meta.stack}</pre>
                          </details>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {data && data.pagination.totalPages > 1 ? (
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-[4px] border border-[#D4D5D9] px-3 py-1.5 text-[11px] font-bold text-[#282C3F] disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-[11px] text-[#535766]">Page {page} of {data.pagination.totalPages}</span>
            <button
              type="button"
              disabled={page >= data.pagination.totalPages}
              onClick={() => setPage((p) => Math.min(data.pagination.totalPages, p + 1))}
              className="rounded-[4px] border border-[#D4D5D9] px-3 py-1.5 text-[11px] font-bold text-[#282C3F] disabled:opacity-40"
            >
              Next
            </button>
          </div>
        ) : null}
      </div>
    </main>
  );
}
