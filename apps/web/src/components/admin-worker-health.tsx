"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";

type Metrics = {
  runs: number;
  checked: number;
  sent?: number;
  updated?: number;
  skipped?: number;
  failed: number;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastError: string | null;
  timerActive?: boolean;
  running?: boolean;
};

type Health = {
  pathaoTracking: Metrics | null;
  customerSms: Metrics | null;
};

const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4";

function fmt(value: string | null) {
  if (!value) return "never";
  try { return new Date(value).toLocaleString(); } catch { return value; }
}

export function AdminWorkerHealth() {
  const [data, setData] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/delivery/worker-health", { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/admin/login"); return; }
      const payload = await response.json().catch(() => null) as Health | null;
      if (!response.ok) throw new Error((payload as any)?.message ?? "Worker health could not load.");
      setData(payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Worker health could not load.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <section className={card} aria-labelledby="worker-health-title">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 id="worker-health-title" className="text-[14px] font-extrabold text-[#282C3F]">Worker health</h3>
          <p className="mt-1 text-[12px] text-[#535766]">Pathao tracking and customer SMS dispatcher. Counts are since the API process started.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#535766] disabled:opacity-50">
          {loading ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <RefreshCw size={13} aria-hidden />} Refresh
        </button>
      </div>
      {error ? <p className="mt-2 rounded-[4px] bg-rose-50 px-3 py-2 text-[12px] text-rose-700" role="alert">{error}</p> : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {[
          { title: "Pathao tracking", metrics: data?.pathaoTracking ?? null, extra: ["checked", "updated", "failed"] as const },
          { title: "Customer SMS", metrics: data?.customerSms ?? null, extra: ["checked", "sent", "skipped", "failed"] as const },
        ].map((row) => (
          <div key={row.title} className="rounded-[4px] border border-[#EAEAEC] p-3">
            <p className="text-[12px] font-bold text-[#282C3F]">{row.title}</p>
            {row.metrics ? (
              <>
                <p className="mt-1 text-[11px] text-[#535766]">Runs {row.metrics.runs} · last start {fmt(row.metrics.lastStartedAt)} · last finish {fmt(row.metrics.lastFinishedAt)}</p>
                <p className="mt-1 text-[11px] text-[#535766]">
                  {row.extra.map((key) => `${key} ${row.metrics?.[key] ?? 0}`).join(" · ")}
                </p>
                {row.metrics.lastError ? <p className="mt-1 text-[11px] text-rose-700">{row.metrics.lastError}</p> : null}
              </>
            ) : (
              <p className="mt-1 text-[11px] text-[#535766]">Worker not running in this process.</p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
