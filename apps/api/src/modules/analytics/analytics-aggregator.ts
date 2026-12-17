import { API_SLOW_REQUEST_MS, type AnalyticsStatusClass } from "./analytics-input";

/**
 * In-memory roll-up for analytics events. It keeps one counter per
 * (day, page), (day, page, metric, rating) and (day, method, route, status
 * class), so a burst of traffic becomes a small number of database upserts on
 * the next flush instead of one query per request.
 *
 * Memory is bounded: at most `maxGroups` groups per stream and at most
 * `maxVisitorsPerGroup` visitor hashes per page group. Once a limit is hit,
 * further events in that window are dropped rather than growing the process.
 */

export type PageViewGroup = {
  dayKey: string;
  path: string;
  referrerHost: string | null;
  views: number;
  visitors: string[];
};

export type VitalGroup = {
  dayKey: string;
  path: string;
  metric: string;
  rating: string;
  count: number;
  sumValue: number;
};

export type ApiMetricGroup = {
  dayKey: string;
  method: string;
  route: string;
  statusClass: AnalyticsStatusClass;
  count: number;
  totalDurationMs: number;
  slowCount: number;
};

export type AnalyticsSnapshot = {
  pageviews: PageViewGroup[];
  vitals: VitalGroup[];
  api: ApiMetricGroup[];
};

export const MAX_VISITORS_PER_GROUP = 1000;

export class AnalyticsAggregator {
  private readonly pageviews = new Map<
    string,
    { dayKey: string; path: string; referrerHost: string; views: number; visitors: Set<string> }
  >();
  private readonly vitals = new Map<string, VitalGroup>();
  private readonly api = new Map<string, ApiMetricGroup>();

  constructor(private readonly maxGroups = 5000) {}

  recordPageView(input: { dayKey: string; path: string; referrerHost?: string | null; visitorHash: string }): boolean {
    const referrerHost = input.referrerHost ?? "";
    const key = `${input.dayKey}|${input.path}|${referrerHost}`;
    let group = this.pageviews.get(key);
    if (!group) {
      if (this.pageviews.size >= this.maxGroups) return false;
      group = { dayKey: input.dayKey, path: input.path, referrerHost, views: 0, visitors: new Set<string>() };
      this.pageviews.set(key, group);
    }
    group.views += 1;
    if (group.visitors.size < MAX_VISITORS_PER_GROUP) group.visitors.add(input.visitorHash);
    return true;
  }

  recordVital(input: { dayKey: string; path: string; metric: string; rating: string; value: number }): boolean {
    const key = `${input.dayKey}|${input.path}|${input.metric}|${input.rating}`;
    let group = this.vitals.get(key);
    if (!group) {
      if (this.vitals.size >= this.maxGroups) return false;
      group = { dayKey: input.dayKey, path: input.path, metric: input.metric, rating: input.rating, count: 0, sumValue: 0 };
      this.vitals.set(key, group);
    }
    group.count += 1;
    group.sumValue += input.value;
    return true;
  }

  recordApi(input: {
    dayKey: string;
    method: string;
    route: string;
    statusClass: AnalyticsStatusClass;
    durationMs: number;
  }): boolean {
    const key = `${input.dayKey}|${input.method}|${input.route}|${input.statusClass}`;
    let group = this.api.get(key);
    if (!group) {
      if (this.api.size >= this.maxGroups) return false;
      group = {
        dayKey: input.dayKey,
        method: input.method,
        route: input.route,
        statusClass: input.statusClass,
        count: 0,
        totalDurationMs: 0,
        slowCount: 0,
      };
      this.api.set(key, group);
    }
    const duration = Number.isFinite(input.durationMs) ? Math.max(0, input.durationMs) : 0;
    group.count += 1;
    group.totalDurationMs += duration;
    if (duration >= API_SLOW_REQUEST_MS) group.slowCount += 1;
    return true;
  }

  /** Returns the current counters in a plain snapshot and clears the maps. */
  drain(): AnalyticsSnapshot {
    const snapshot: AnalyticsSnapshot = {
      pageviews: [...this.pageviews.values()].map((group) => ({
        dayKey: group.dayKey,
        path: group.path,
        referrerHost: group.referrerHost || null,
        views: group.views,
        visitors: [...group.visitors],
      })),
      vitals: [...this.vitals.values()].map((group) => ({ ...group })),
      api: [...this.api.values()].map((group) => ({ ...group })),
    };
    this.pageviews.clear();
    this.vitals.clear();
    this.api.clear();
    return snapshot;
  }

  get pending(): number {
    return this.pageviews.size + this.vitals.size + this.api.size;
  }
}
