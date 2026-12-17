"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, Eye, Gauge, LoaderCircle, RefreshCw, Timer, Users } from "lucide-react";

type VitalRating = "GOOD" | "NEEDS_IMPROVEMENT" | "POOR";

type Overview = {
  range: { days: number; fromDay: string; toDay: string };
  traffic: {
    totalViews: number;
    totalVisitors: number;
    daily: Array<{ dayKey: string; views: number; visitors: number }>;
    topPages: Array<{ path: string; views: number; visitors: number }>;
    topReferrers: Array<{ host: string; views: number }>;
  };
  vitals: {
    metrics: Array<{
      metric: string;
      samples: number;
      good: number;
      needsImprovement: number;
      poor: number;
      goodShare: number;
      p75Rating: VitalRating | null;
      average: number;
    }>;
  };
  api: {
    totalRequests: number;
    errorRequests: number;
    errorRate: number;
    slowRequests: number;
    slowRate: number;
    averageDurationMs: number;
    routes: Array<{
      method: string;
      route: string;
      requests: number;
      errorRequests: number;
      errorRate: number;
      slowRequests: number;
      averageDurationMs: number;
    }>;
  };
  generatedAt: string;
};

const RANGES = [7, 30, 90] as const;

const ratingLabel: Record<VitalRating, string> = {
  GOOD: "Good",
  NEEDS_IMPROVEMENT: "Needs improvement",
  POOR: "Poor",
};

const ratingTone: Record<VitalRating, string> = {
  GOOD: "bg-[#EAF7F3] text-[#037A62]",
  NEEDS_IMPROVEMENT: "bg-[#FFF4EC] text-[#B45A1B]",
  POOR: "bg-[#FFF0F4] text-[#C21E45]",
};

const metricHelp: Record<string, string> = {
  LCP: "Largest Contentful Paint — main content load time (ms)",
  INP: "Interaction to Next Paint — input response time (ms)",
  CLS: "Cumulative Layout Shift — visual stability score",
  TTFB: "Time to First Byte — server response start (ms)",
  FCP: "First Contentful Paint — first text/image paint (ms)",
};

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatMetric(metric: string, value: number): string {
  if (metric === "CLS") return value.toFixed(3);
  return `${Math.round(value)} ms`;
}

function KpiCard({ label, value, hint, icon: Icon }: { label: string; value: string; hint: string; icon: typeof Eye }) {
  return (
    <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#535766]">{label}</p>
        <Icon size={15} className="text-[#C21847]" aria-hidden />
      </div>
      <p className="mt-2 text-[24px] font-extrabold leading-none tabular-nums text-[#282C3F]">{value}</p>
      <p className="mt-1.5 text-[10.5px] leading-4 text-[#535766]">{hint}</p>
    </div>
  );
}

export function AdminAnalytics() {
  const [days, setDays] = useState<number>(7);
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (range: number) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/analytics?days=${range}`, { cache: "no-store" });
      if (response.status === 401) {
        window.location.assign(`/admin/login?next=${encodeURIComponent(`/admin/analytics`)}`);
        return;
      }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to load performance analytics.");
      setData(payload as Overview);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load performance analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(days);
  }, [days, load]);

  const maxDailyViews = Math.max(1, ...(data?.traffic.daily.map((day) => day.views) ?? [0]));

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">Platform</p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">
            Performance &amp; analytics
          </h1>
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-6 text-[#535766]">
            In-house storefront traffic, Core Web Vitals and API response timings. Data is anonymous: paths, a host-only
            referrer and daily aggregate counters. No IP address, account id or query string is stored.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Date range" className="inline-flex overflow-hidden rounded-[4px] border border-[#D4D5D9] bg-white">
            {RANGES.map((range) => (
              <button
                key={range}
                type="button"
                aria-pressed={days === range}
                onClick={() => setDays(range)}
                className={`h-9 px-3 text-[10px] font-bold uppercase tracking-[.06em] transition ${
                  days === range ? "bg-[#282C3F] text-white" : "text-[#535766] hover:bg-[#F5F5F6]"
                }`}
              >
                {range} days
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void load(days)}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[10px] font-bold uppercase tracking-[.06em] text-[#282C3F] disabled:opacity-50"
          >
            {loading ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <RefreshCw size={13} aria-hidden />} Refresh
          </button>
        </div>
      </header>

      {error ? (
        <p role="alert" className="flex items-center gap-2 rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] p-3 text-[11.5px] text-[#B23A18]">
          <AlertTriangle size={14} aria-hidden /> {error}
        </p>
      ) : null}

      {loading && !data ? (
        <p className="py-24 text-center text-[12.5px] text-[#5F636E]">Loading performance analytics…</p>
      ) : null}

      {data ? (
        <>
          <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <KpiCard label="Page views" value={formatNumber(data.traffic.totalViews)} hint={`${data.range.fromDay} to ${data.range.toDay}`} icon={Eye} />
            <KpiCard label="Unique visitors (daily)" value={formatNumber(data.traffic.totalVisitors)} hint="Deduplicated per day across pages" icon={Users} />
            <KpiCard label="API requests" value={formatNumber(data.api.totalRequests)} hint={`Average ${Math.round(data.api.averageDurationMs)} ms per request`} icon={Activity} />
            <KpiCard label="API 5xx error rate" value={formatPercent(data.api.errorRate)} hint={`${formatNumber(data.api.errorRequests)} server errors`} icon={AlertTriangle} />
            <KpiCard label="Slow API requests" value={formatPercent(data.api.slowRate)} hint={`${formatNumber(data.api.slowRequests)} requests over 1000 ms`} icon={Timer} />
          </section>

          <section className="grid gap-4 lg:grid-cols-[1.2fr_.8fr]">
            <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]">
                <Eye size={15} className="text-[#C21847]" aria-hidden /> Traffic by day
              </h2>
              {data.traffic.totalViews === 0 ? (
                <p className="mt-3 text-[11.5px] leading-5 text-[#535766]">
                  No page views recorded in this range yet. Views appear after a visitor accepts the Analytics cookie category.
                </p>
              ) : (
                <ul className="mt-4 space-y-2">
                  {data.traffic.daily.map((day) => (
                    <li key={day.dayKey} className="flex items-center gap-3 text-[11px]">
                      <span className="w-[76px] shrink-0 font-mono text-[10px] text-[#535766]">{day.dayKey.slice(5)}</span>
                      <span className="h-3 flex-1 overflow-hidden rounded-[2px] bg-[#F5F5F6]" aria-hidden>
                        <span
                          className="block h-full rounded-[2px] bg-[#FF3F6C]"
                          style={{ width: `${Math.max(day.views > 0 ? 3 : 0, Math.round((day.views / maxDailyViews) * 100))}%` }}
                        />
                      </span>
                      <span className="w-[118px] shrink-0 text-right tabular-nums text-[#282C3F]">
                        {formatNumber(day.views)} views · {formatNumber(day.visitors)} visitors
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <h2 className="text-[14px] font-extrabold text-[#282C3F]">Top referrers</h2>
              {data.traffic.topReferrers.length === 0 ? (
                <p className="mt-3 text-[11.5px] text-[#535766]">No external referrers recorded.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[#EAEAEC]">
                  {data.traffic.topReferrers.map((row) => (
                    <li key={row.host} className="flex items-center justify-between gap-3 py-2 text-[11.5px]">
                      <span className="truncate text-[#282C3F]">{row.host}</span>
                      <span className="shrink-0 font-bold tabular-nums text-[#535766]">{formatNumber(row.views)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <h2 className="mt-6 text-[14px] font-extrabold text-[#282C3F]">Top pages</h2>
              {data.traffic.topPages.length === 0 ? (
                <p className="mt-3 text-[11.5px] text-[#535766]">No page views recorded yet.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[#EAEAEC]">
                  {data.traffic.topPages.map((row) => (
                    <li key={row.path} className="flex items-center justify-between gap-3 py-2 text-[11.5px]">
                      <span className="truncate font-mono text-[10.5px] text-[#282C3F]">{row.path}</span>
                      <span className="shrink-0 tabular-nums text-[#535766]">
                        {formatNumber(row.views)} views · {formatNumber(row.visitors)} visitors
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section aria-label="Core Web Vitals" className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
            <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]">
              <Gauge size={15} className="text-[#C21847]" aria-hidden /> Core Web Vitals
            </h2>
            <p className="mt-1 text-[11px] leading-5 text-[#5F636E]">
              Each sample is rated on the server. The p75 rating is Good when at least 75% of samples are good, and Needs
              improvement when good plus needs-improvement reaches 75%.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {data.vitals.metrics.map((metric) => (
                <article key={metric.metric} className="rounded-[4px] border border-[#EAEAEC] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[12.5px] font-extrabold text-[#282C3F]">{metric.metric}</h3>
                    {metric.p75Rating ? (
                      <span className={`rounded-[4px] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.06em] ${ratingTone[metric.p75Rating]}`}>
                        p75 {ratingLabel[metric.p75Rating]}
                      </span>
                    ) : (
                      <span className="rounded-[4px] bg-[#F5F5F6] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.06em] text-[#535766]">No data</span>
                    )}
                  </div>
                  <p className="mt-1 text-[10px] leading-4 text-[#5F636E]">{metricHelp[metric.metric] ?? metric.metric}</p>
                  {metric.samples > 0 ? (
                    <>
                      <p className="mt-2 text-[20px] font-extrabold leading-none tabular-nums text-[#282C3F]">
                        {formatMetric(metric.metric, metric.average)}
                      </p>
                      <p className="mt-1 text-[10px] text-[#535766]">average · {formatNumber(metric.samples)} samples</p>
                      <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-[#F5F5F6]" aria-hidden>
                        <span className="bg-[#03A685]" style={{ width: `${metric.goodShare * 100}%` }} />
                        <span className="bg-[#F5A623]" style={{ width: `${metric.samples ? (metric.needsImprovement / metric.samples) * 100 : 0}%` }} />
                        <span className="bg-[#D61C4E]" style={{ width: `${metric.samples ? (metric.poor / metric.samples) * 100 : 0}%` }} />
                      </div>
                      <p className="mt-1.5 text-[10px] text-[#535766]">
                        {formatPercent(metric.goodShare)} good · {formatNumber(metric.needsImprovement)} needs work · {formatNumber(metric.poor)} poor
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 text-[11px] text-[#535766]">No samples yet.</p>
                  )}
                </article>
              ))}
            </div>
          </section>

          <section aria-label="API routes" className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
            <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]">
              <Timer size={15} className="text-[#C21847]" aria-hidden /> Slowest API routes
            </h2>
            {data.api.routes.length === 0 ? (
              <p className="mt-3 text-[11.5px] text-[#535766]">No API requests recorded in this range yet.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-[11.5px]">
                  <thead>
                    <tr className="border-b border-[#EAEAEC] text-[10px] font-bold uppercase tracking-[.06em] text-[#535766]">
                      <th className="py-2 pr-3">Method</th>
                      <th className="py-2 pr-3">Route</th>
                      <th className="py-2 pr-3 text-right">Requests</th>
                      <th className="py-2 pr-3 text-right">5xx rate</th>
                      <th className="py-2 pr-3 text-right">Slow (&gt;1s)</th>
                      <th className="py-2 text-right">Avg time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.api.routes.map((route) => (
                      <tr key={`${route.method}|${route.route}`} className="border-b border-[#F5F5F6] last:border-b-0">
                        <td className="py-2 pr-3 font-bold text-[#282C3F]">{route.method}</td>
                        <td className="py-2 pr-3 font-mono text-[10.5px] text-[#535766]">{route.route}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-[#282C3F]">{formatNumber(route.requests)}</td>
                        <td className={`py-2 pr-3 text-right tabular-nums ${route.errorRate > 0.05 ? "font-bold text-[#B23A18]" : "text-[#535766]"}`}>
                          {formatPercent(route.errorRate)}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-[#535766]">{formatNumber(route.slowRequests)}</td>
                        <td className="py-2 text-right tabular-nums font-bold text-[#282C3F]">{Math.round(route.averageDurationMs)} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <p className="rounded-[4px] border border-[#EAEAEC] bg-white px-4 py-3 text-[10.5px] leading-5 text-[#535766]">
            Counters are flushed from API memory to daily aggregate tables every 30 seconds and on shutdown. Analytics rows
            older than the retention window (default 90 days) are deleted automatically. API latencies are averages and slow
            counts, not percentiles. Generated {new Date(data.generatedAt).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" })} Dhaka.
          </p>
        </>
      ) : null}
    </div>
  );
}
