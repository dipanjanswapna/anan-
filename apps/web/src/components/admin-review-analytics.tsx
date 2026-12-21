"use client";

import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { ProductReviewTabs } from "@/components/product-review-tabs";

export function AdminReviewAnalytics() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/products/analytics/review", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Failed to load analytics."))))
      .then((payload) => { if (alive) setData(payload); })
      .catch((reason) => { if (alive) setError(reason instanceof Error ? reason.message : "Failed."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  if (loading) return <p className="py-20 text-center text-sm text-[#535766]">Loading analytics…</p>;
  if (error) return <p className="py-20 text-center text-sm text-red-700">{error}</p>;
  if (!data) return null;

  return (
    <div className="space-y-4">
      <header>
        <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">ANAN Admin Console</p>
        <h1 className="mt-1.5 text-[26px] font-extrabold text-[#282C3F]">Review analytics</h1>
      </header>
      <div className="mt-4">
        <ProductReviewTabs />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#535766]">Total products</p>
          <p className="mt-1 text-[22px] font-extrabold text-[#282C3F]">{data.total}</p>
        </div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#535766]">Open review items</p>
          <p className="mt-1 text-[22px] font-extrabold text-[#282C3F]">{data.openReviewItems}</p>
        </div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#535766]">Assigned products</p>
          <p className="mt-1 text-[22px] font-extrabold text-[#282C3F]">{data.assignedProducts}</p>
        </div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#535766]">Reviewed</p>
          <p className="mt-1 text-[22px] font-extrabold text-[#282C3F]">{data.reviewedCount ?? 0}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#535766]">Avg review time (h)</p>
          <p className="mt-1 text-[22px] font-extrabold text-[#282C3F]">{data.avgReviewTimeHours ?? "—"}</p>
        </div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#535766]">Approval rate</p>
          <p className="mt-1 text-[22px] font-extrabold text-[#282C3F]">{data.approvalRate != null ? `${data.approvalRate}%` : "—"}</p>
        </div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#535766]">Resubmission rate</p>
          <p className="mt-1 text-[22px] font-extrabold text-[#282C3F]">{data.resubmissionRate != null ? `${data.resubmissionRate}%` : "—"}</p>
        </div>
      </div>
      <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#535766]">By status</p>
        <ul className="mt-2 space-y-1">
          {Object.entries(data.byStatus || {}).map(([k, v]) => (
            <li key={k} className="flex justify-between text-[12.5px] text-[#282C3F]"><span>{k}</span><span className="font-bold">{String(v)}</span></li>
          ))}
        </ul>
      </div>
      {(data.reviewerPerformance || []).length > 0 && (
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#535766]">Reviewer performance</p>
          <ul className="mt-2 space-y-1">
            {data.reviewerPerformance.map((r: any) => (
              <li key={r.reviewerUserId} className="flex justify-between text-[12.5px] text-[#282C3F]">
                <span>{r.reviewerUserId}</span>
                <span className="font-bold">{r.reviewedCount} reviewed · {r.avgReviewTimeHours ?? "—"}h avg</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(data.workload || []).length > 0 && (
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#535766]">Reviewer workload (pending)</p>
          <ul className="mt-2 space-y-1">
            {data.workload.map((w: any, i: number) => (
              <li key={i} className="flex justify-between text-[12.5px] text-[#282C3F]">
                <span>{w.reviewerUserId ?? "—"}</span>
                <span className="font-bold">{w.pendingCount} pending</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}