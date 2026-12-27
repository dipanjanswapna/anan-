"use client";
import { useEffect, useState } from "react";

type RecoveryJob = {
  id: string;
  jobKey: string;
  operation: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  availableAt: string;
  lastError: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  incidentId: string | null;
  createdAt: string;
  completedAt: string | null;
};

export function AdminRecoveryJobs() {
  const [items, setItems] = useState<RecoveryJob[]>([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function load(nextStatus = status) {
    const query = nextStatus ? `?status=${encodeURIComponent(nextStatus)}` : "";
    const response = await fetch(`/api/admin/recovery-jobs${query}`, { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign("/login?next=/admin/recovery-jobs");
      return;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Unable to load recovery jobs.");
    setItems(data.jobs || []);
  }

  useEffect(() => {
    void load("").catch((e) => setError(e instanceof Error ? e.message : "Unable to load recovery jobs.")).finally(() => setLoading(false));
  }, []);

  async function retry(id: string) {
    setBusy(id);
    setError("");
    try {
      const response = await fetch(`/api/admin/recovery-jobs/${id}/retry`, { method: "PATCH" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to retry job.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to retry job.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-brand-700">ANAN Admin Console</p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-ink sm:text-[30px]">Recovery jobs</h1>
          <p className="mt-1 text-sm text-[#535766]">Durable recovery queue for retry and verification work.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setLoading(true);
              void load(e.target.value).catch((err) => setError(err instanceof Error ? err.message : "Refresh failed.")).finally(() => setLoading(false));
            }}
            className="rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#535766]"
          >
            <option value="">All statuses</option>
            <option value="PENDING">PENDING</option>
            <option value="PROCESSING">PROCESSING</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="DEAD_LETTER">DEAD_LETTER</option>
          </select>
          <button
            onClick={() => {
              setLoading(true);
              void load().catch((e) => setError(e instanceof Error ? e.message : "Refresh failed.")).finally(() => setLoading(false));
            }}
            className="inline-flex items-center gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#535766]"
          >
            Refresh
          </button>
        </div>
      </header>
      {error && <p role="alert" className="mt-5 rounded-[4px] bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? (
        <p className="py-20 text-center text-sm text-[#535766]">Loading recovery jobs…</p>
      ) : !items.length ? (
        <div className="mt-7 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center">
          <p className="font-bold text-ink">No recovery jobs</p>
          <p className="mt-1 text-sm text-[#535766]">Jobs enqueued from incidents will appear here.</p>
        </div>
      ) : (
        <div className="mt-7 space-y-3">
          {items.map((item) => (
            <article key={item.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-extrabold text-ink">{item.operation}</h2>
                    <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-bold text-[#535766]">{item.status}</span>
                    <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-bold text-[#535766]">
                      {item.attempts}/{item.maxAttempts} attempts
                    </span>
                  </div>
                  {item.lastError && <p className="mt-2 break-words text-sm leading-6 text-[#535766]">{item.lastError}</p>}
                  <p className="mt-2 text-[11px] text-[#5F636E]">
                    {item.jobKey} · available {new Date(item.availableAt).toLocaleString("en-BD")}
                    {item.relatedEntityType ? ` · ${item.relatedEntityType} ${item.relatedEntityId ?? ""}` : ""}
                  </p>
                  {item.incidentId && <p className="mt-1 text-[11px] text-[#5F636E]">Incident: {item.incidentId}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.status !== "PENDING" && (
                    <button
                      disabled={!!busy}
                      onClick={() => void retry(item.id)}
                      className="rounded-[4px] bg-ink px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                    >
                      Retry
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}