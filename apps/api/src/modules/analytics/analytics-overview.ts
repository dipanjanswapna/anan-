import { WEB_VITAL_METRICS, type VitalRating } from "./analytics-input";

/**
 * Pure shaping of the Admin performance dashboard. The database rows are daily
 * aggregate counters; this file turns them into the small payload the Admin
 * page renders. Nothing here invents data: an empty range returns zeros.
 */

export type OverviewInput = {
  days: number;
  fromDay: string;
  toDay: string;
  pageViews: Array<{ dayKey: string; path: string; referrerHost?: string; views: number; visitors: number }>;
  vitals: Array<{ dayKey: string; metric: string; rating: string; count: number; sumValue: number }>;
  api: Array<{
    dayKey: string;
    method: string;
    route: string;
    statusClass: string;
    count: number;
    totalDurationMs: number;
    slowCount: number;
  }>;
  visitorDays: Array<{ dayKey: string; visitorHash: string }>;
};

export type AdminAnalyticsOverview = {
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

function round(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function dayRange(fromDay: string, toDay: string): string[] {
  const days: string[] = [];
  const start = Date.parse(`${fromDay}T00:00:00Z`);
  const end = Date.parse(`${toDay}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return days;
  for (let time = start; time <= end; time += 24 * 60 * 60 * 1000) {
    days.push(new Date(time).toISOString().slice(0, 10));
  }
  return days;
}

export function buildOverview(input: OverviewInput): AdminAnalyticsOverview {
  const days = dayRange(input.fromDay, input.toDay);

  const viewsByDay = new Map<string, number>();
  const pageTotals = new Map<string, { views: number; visitors: number }>();
  const referrerTotals = new Map<string, number>();
  let totalViews = 0;
  for (const row of input.pageViews) {
    totalViews += row.views;
    viewsByDay.set(row.dayKey, (viewsByDay.get(row.dayKey) ?? 0) + row.views);
    const page = pageTotals.get(row.path) ?? { views: 0, visitors: 0 };
    page.views += row.views;
    page.visitors += row.visitors;
    pageTotals.set(row.path, page);
    if (row.referrerHost) referrerTotals.set(row.referrerHost, (referrerTotals.get(row.referrerHost) ?? 0) + row.views);
  }

  const visitorsByDay = new Map<string, Set<string>>();
  for (const row of input.visitorDays) {
    const set = visitorsByDay.get(row.dayKey) ?? new Set<string>();
    set.add(row.visitorHash);
    visitorsByDay.set(row.dayKey, set);
  }
  const daily = days.map((dayKey) => ({
    dayKey,
    views: viewsByDay.get(dayKey) ?? 0,
    visitors: visitorsByDay.get(dayKey)?.size ?? 0,
  }));
  const totalVisitors = daily.reduce((sum, day) => sum + day.visitors, 0);

  const topPages = [...pageTotals.entries()]
    .map(([path, totals]) => ({ path, views: totals.views, visitors: totals.visitors }))
    .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path))
    .slice(0, 10);
  const topReferrers = [...referrerTotals.entries()]
    .map(([host, views]) => ({ host, views }))
    .sort((a, b) => b.views - a.views || a.host.localeCompare(b.host))
    .slice(0, 10);

  const metricRows = new Map<string, { count: number; sum: number; byRating: Record<VitalRating, number> }>();
  for (const row of input.vitals) {
    const metric = metricRows.get(row.metric) ?? { count: 0, sum: 0, byRating: { GOOD: 0, NEEDS_IMPROVEMENT: 0, POOR: 0 } };
    metric.count += row.count;
    metric.sum += row.sumValue;
    if (row.rating === "GOOD" || row.rating === "NEEDS_IMPROVEMENT" || row.rating === "POOR") {
      metric.byRating[row.rating] += row.count;
    }
    metricRows.set(row.metric, metric);
  }
  const metrics = WEB_VITAL_METRICS.map((name) => {
    const row = metricRows.get(name) ?? { count: 0, sum: 0, byRating: { GOOD: 0, NEEDS_IMPROVEMENT: 0, POOR: 0 } };
    const good = row.byRating.GOOD;
    const needsImprovement = row.byRating.NEEDS_IMPROVEMENT;
    const poor = row.byRating.POOR;
    const goodShare = row.count > 0 ? good / row.count : 0;
    // p75 rating: the 75th percentile falls in GOOD when at least 75% of
    // samples are good, and in NEEDS_IMPROVEMENT when good + needs-improvement
    // reaches 75%. This is the standard Core Web Vitals pass assessment.
    const p75Rating: VitalRating | null =
      row.count === 0
        ? null
        : good / row.count >= 0.75
          ? "GOOD"
          : (good + needsImprovement) / row.count >= 0.75
            ? "NEEDS_IMPROVEMENT"
            : "POOR";
    return {
      metric: name,
      samples: row.count,
      good,
      needsImprovement,
      poor,
      goodShare: round(goodShare, 4),
      p75Rating,
      average: round(row.count > 0 ? row.sum / row.count : 0, name === "CLS" ? 3 : 1),
    };
  });

  let totalRequests = 0;
  let errorRequests = 0;
  let slowRequests = 0;
  let totalDurationMs = 0;
  const routeTotals = new Map<
    string,
    { method: string; route: string; requests: number; errorRequests: number; slowRequests: number; totalDurationMs: number }
  >();
  for (const row of input.api) {
    totalRequests += row.count;
    totalDurationMs += row.totalDurationMs;
    slowRequests += row.slowCount;
    const isError = row.statusClass === "5xx";
    if (isError) errorRequests += row.count;
    const key = `${row.method}|${row.route}`;
    const route = routeTotals.get(key) ?? {
      method: row.method,
      route: row.route,
      requests: 0,
      errorRequests: 0,
      slowRequests: 0,
      totalDurationMs: 0,
    };
    route.requests += row.count;
    route.totalDurationMs += row.totalDurationMs;
    route.slowRequests += row.slowCount;
    if (isError) route.errorRequests += row.count;
    routeTotals.set(key, route);
  }
  const routes = [...routeTotals.values()]
    .sort((a, b) => b.requests - a.requests || b.errorRequests - a.errorRequests)
    .slice(0, 15)
    .map((row) => ({
      method: row.method,
      route: row.route,
      requests: row.requests,
      errorRequests: row.errorRequests,
      errorRate: round(row.requests > 0 ? row.errorRequests / row.requests : 0, 4),
      slowRequests: row.slowRequests,
      averageDurationMs: round(row.requests > 0 ? row.totalDurationMs / row.requests : 0, 1),
    }));

  return {
    range: { days: input.days, fromDay: input.fromDay, toDay: input.toDay },
    traffic: { totalViews, totalVisitors, daily, topPages, topReferrers },
    vitals: { metrics },
    api: {
      totalRequests,
      errorRequests,
      errorRate: round(totalRequests > 0 ? errorRequests / totalRequests : 0, 4),
      slowRequests,
      slowRate: round(totalRequests > 0 ? slowRequests / totalRequests : 0, 4),
      averageDurationMs: round(totalRequests > 0 ? totalDurationMs / totalRequests : 0, 1),
      routes,
    },
    generatedAt: new Date().toISOString(),
  };
}
