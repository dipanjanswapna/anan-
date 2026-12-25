"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";

type Attempt = { id: string; success: boolean; failureCode: string | null; failureMessage: string | null; attemptNumber: number; createdAt: string };
type Failure = {
  shipmentId: string; sellerOrderId: string; orderId: string; sellerName: string; provider: string | null;
  accountType: string | null; status: string; trackingNumber: string | null; bookingAttempts: number;
  lastBookingError: string | null; failureReason: string | null; lastFailedAttemptAt: string | null; updatedAt: string; attempts: Attempt[];
};

function when(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function AdminBookingFailures() {
  const [rows, setRows] = useState<Failure[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/delivery/booking-failures", { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (response.status === 401) { window.location.assign("/admin/login"); return; }
      if (!response.ok) throw new Error((payload as { message?: string } | null)?.message ?? "Unable to load booking failures.");
      setRows(Array.isArray((payload as { failures?: Failure[] } | null)?.failures) ? (payload as { failures: Failure[] }).failures : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load booking failures.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-[16px] font-extrabold text-[#282C3F]">
            <TriangleAlert size={18} className="text-brand-600" aria-hidden /> Booking failures
          </h1>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#5e526d] disabled:opacity-50">
            {loading ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <RefreshCw size={13} aria-hidden />} Refresh
          </button>
        </div>
        <p className="mt-1 text-[12px] text-[#535766]">Parcels whose booking failed or was retried, with the last provider error. No credential or request body is shown.</p>
        {error ? <p className="mt-3 rounded-[4px] bg-rose-50 px-3 py-2 text-[12px] text-rose-700" role="alert">{error}</p> : null}
        {loading ? (
          <p className="mt-4 text-[12px] text-[#535766]" role="status">Loading booking failures…</p>
        ) : rows.length ? (
          <div className="mt-3 space-y-2">
            {rows.map((row) => (
              <article key={row.shipmentId} className="rounded-[4px] border border-[#EAEAEC] p-3 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-extrabold text-[#282C3F]">{row.sellerName} · {row.provider ?? "hand"}</p>
                  <span className="text-[10.5px] text-[#8E99A5]">{when(row.lastFailedAttemptAt ?? row.updatedAt)}</span>
                </div>
                <p className="mt-1 text-[#535766]">Order {row.orderId} · status {row.status} · attempts {row.bookingAttempts}{row.accountType ? ` · ${row.accountType}` : ""}</p>
                {row.lastBookingError ? <p className="mt-1 text-rose-700">{row.lastBookingError}</p> : null}
                {row.trackingNumber ? <p className="mt-1 text-[#535766]">Tracking {row.trackingNumber}</p> : null}
                {row.attempts.length ? (
                  <ul className="mt-2 space-y-1 border-t border-[#EAEAEC] pt-2 text-[11px] text-[#535766]">
                    {row.attempts.map((attempt) => (
                      <li key={attempt.id}>#{attempt.attemptNumber} · {attempt.success ? "ok" : "failed"} · {when(attempt.createdAt)}{attempt.failureMessage ? ` · ${attempt.failureMessage}` : ""}</li>
                    ))}
                  </ul>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-4 rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-8 text-center text-[12px] text-[#535766]">No booking failure recorded.</p>
        )}
      </section>
    </div>
  );
}
