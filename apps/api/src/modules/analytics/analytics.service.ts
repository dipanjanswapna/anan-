import { createHash } from "node:crypto";
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { WorkerRunner } from "../../database/background-worker";
import { platformDayKey } from "../../database/platform-time";
import { AdminAccessService } from "../auth/admin-access.service";
import { AnalyticsAggregator } from "./analytics-aggregator";
import { buildOverview, type AdminAnalyticsOverview } from "./analytics-overview";
import {
  clampAnalyticsDays,
  classifyStatus,
  normalizeAnalyticsPath,
  normalizeApiRoute,
  normalizeReferrerHost,
  vitalRating,
  WEB_VITAL_METRICS,
  type WebVitalMetric,
} from "./analytics-input";

const DAY_MS = 24 * 60 * 60 * 1000;
const KNOWN_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

export type AnalyticsAccepted = { accepted: boolean };

/**
 * Performance and analytics service.
 *
 * Three anonymous streams are collected without external providers:
 * - storefront page views (path, host-only referrer, daily pseudonymous visitor hash),
 * - browser Core Web Vitals (rated on the server from fixed thresholds),
 * - API request timings recorded by the global interceptor.
 *
 * Events are rolled up in memory and flushed to daily aggregate tables on a
 * timer and on shutdown, so ordinary requests never wait on an analytics
 * write. Retention is bounded (`ANALYTICS_RETENTION_DAYS`, default 90).
 * No IP address, user agent, query string or account id is stored.
 */
@Injectable()
export class AnalyticsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnalyticsService.name);
  private readonly runner = new WorkerRunner("AnalyticsFlushWorker", this.logger);
  private readonly aggregator = new AnalyticsAggregator();
  private lastPruneDayKey: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private enabled(): boolean {
    const raw = this.config.get<string | boolean>("ANALYTICS_ENABLED");
    if (raw === undefined || raw === null || raw === "") return true;
    return String(raw).toLowerCase() !== "false";
  }

  private numberConfig(key: string, fallback: number, min: number, max: number): number {
    const parsed = Number(this.config.get<string | number>(key));
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, Math.trunc(parsed)));
  }

  onModuleInit(): void {
    if (!this.enabled()) return;
    const intervalMs = this.numberConfig("ANALYTICS_FLUSH_INTERVAL_MS", 30_000, 5_000, 300_000);
    this.runner.start(() => this.flush().then(() => undefined), intervalMs);
  }

  async onModuleDestroy(): Promise<void> {
    await this.runner.stop();
    if (!this.enabled() || this.aggregator.pending === 0) return;
    try {
      await this.flush();
    } catch (error) {
      this.logger.warn(
        `Analytics flush on shutdown failed; the next start continues with fresh counters. ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** Daily pseudonymous visitor key. Only the hash is stored, never the raw IP. */
  visitorHashFor(dayKey: string, ip: string | null | undefined, userAgent: string | null | undefined): string {
    return createHash("sha256")
      .update(`${dayKey}|${ip ?? "unknown"}|${userAgent ?? ""}`)
      .digest("hex")
      .slice(0, 32);
  }

  recordPageView(input: {
    path: string;
    referrerHost?: string | null;
    visitorHash: string;
    now?: Date;
  }): AnalyticsAccepted {
    if (!this.enabled()) return { accepted: true };
    const path = normalizeAnalyticsPath(input.path);
    if (!path) return { accepted: false };
    const dayKey = platformDayKey(input.now ?? new Date());
    const referrerHost = normalizeReferrerHost(input.referrerHost);
    this.aggregator.recordPageView({ dayKey, path, referrerHost, visitorHash: input.visitorHash });
    return { accepted: true };
  }

  recordWebVital(input: {
    path: string;
    metric: string;
    value: number;
    now?: Date;
  }): AnalyticsAccepted {
    if (!this.enabled()) return { accepted: true };
    const path = normalizeAnalyticsPath(input.path);
    if (!path) return { accepted: false };
    if (!(WEB_VITAL_METRICS as readonly string[]).includes(input.metric)) return { accepted: false };
    const metric = input.metric as WebVitalMetric;
    const rating = vitalRating(metric, input.value);
    if (!rating) return { accepted: false };
    const dayKey = platformDayKey(input.now ?? new Date());
    this.aggregator.recordVital({ dayKey, path, metric, rating, value: input.value });
    return { accepted: true };
  }

  recordApiRequest(input: {
    method: string;
    route: string;
    statusCode: number;
    durationMs: number;
    now?: Date;
  }): void {
    if (!this.enabled()) return;
    const method = input.method.toUpperCase();
    const dayKey = platformDayKey(input.now ?? new Date());
    this.aggregator.recordApi({
      dayKey,
      method: KNOWN_METHODS.has(method) ? method : "OTHER",
      route: normalizeApiRoute(input.route),
      statusClass: classifyStatus(input.statusCode),
      durationMs: input.durationMs,
    });
  }

  /**
   * Writes the buffered counters and prunes rows past the retention window.
   * Session-guard exception: timer/shutdown cron write of anonymous
   * aggregates with no user session; getAdminOverview also flushes before
   * its (any-admin-checked) read so the dashboard is not stale.
   */
  async flush(): Promise<{ pageviews: number; vitals: number; api: number }> {
    const snapshot = this.aggregator.drain();

    for (const group of snapshot.pageviews) {
      const referrerHost = group.referrerHost ?? "";
      let visitors = group.visitors.length;
      if (group.visitors.length > 0) {
        const created = await this.prisma.analyticsVisitorDaily.createMany({
          data: group.visitors.map((visitorHash) => ({
            dayKey: group.dayKey,
            path: group.path,
            referrerHost,
            visitorHash,
          })),
          skipDuplicates: true,
        });
        if (typeof created?.count === "number") visitors = created.count;
      }
      await this.prisma.pageViewDaily.upsert({
        where: { dayKey_path_referrerHost: { dayKey: group.dayKey, path: group.path, referrerHost } },
        create: { dayKey: group.dayKey, path: group.path, referrerHost, views: group.views, visitors },
        update: { views: { increment: group.views }, visitors: { increment: visitors } },
      });
    }

    for (const group of snapshot.vitals) {
      await this.prisma.webVitalDaily.upsert({
        where: {
          dayKey_path_metric_rating: {
            dayKey: group.dayKey,
            path: group.path,
            metric: group.metric,
            rating: group.rating,
          },
        },
        create: {
          dayKey: group.dayKey,
          path: group.path,
          metric: group.metric,
          rating: group.rating,
          count: group.count,
          sumValue: group.sumValue,
        },
        update: { count: { increment: group.count }, sumValue: { increment: group.sumValue } },
      });
    }

    for (const group of snapshot.api) {
      await this.prisma.apiMetricDaily.upsert({
        where: {
          dayKey_method_route_statusClass: {
            dayKey: group.dayKey,
            method: group.method,
            route: group.route,
            statusClass: group.statusClass,
          },
        },
        create: {
          dayKey: group.dayKey,
          method: group.method,
          route: group.route,
          statusClass: group.statusClass,
          count: group.count,
          totalDurationMs: group.totalDurationMs,
          slowCount: group.slowCount,
        },
        update: {
          count: { increment: group.count },
          totalDurationMs: { increment: group.totalDurationMs },
          slowCount: { increment: group.slowCount },
        },
      });
    }

    await this.pruneIfNeeded(new Date());
    return { pageviews: snapshot.pageviews.length, vitals: snapshot.vitals.length, api: snapshot.api.length };
  }

  private async pruneIfNeeded(now: Date): Promise<void> {
    const todayKey = platformDayKey(now);
    if (this.lastPruneDayKey === todayKey) return;
    const retentionDays = this.numberConfig("ANALYTICS_RETENTION_DAYS", 90, 7, 365);
    const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
    const cutoffDay = platformDayKey(cutoff);
    await this.prisma.pageViewDaily.deleteMany({ where: { dayKey: { lt: cutoffDay } } });
    await this.prisma.webVitalDaily.deleteMany({ where: { dayKey: { lt: cutoffDay } } });
    await this.prisma.apiMetricDaily.deleteMany({ where: { dayKey: { lt: cutoffDay } } });
    await this.prisma.analyticsVisitorDaily.deleteMany({ where: { createdAt: { lt: cutoff } } });
    this.lastPruneDayKey = todayKey;
  }

  /** Admin dashboard payload. Any active Admin/Staff session may read it. */
  async getAdminOverview(authorization: string | undefined, daysRaw?: string): Promise<AdminAnalyticsOverview> {
    await this.adminAccess().anyAdmin(authorization);
    const days = clampAnalyticsDays(daysRaw);
    const now = new Date();
    const toDay = platformDayKey(now);
    const fromDay = platformDayKey(new Date(now.getTime() - (days - 1) * DAY_MS));

    try {
      await this.flush();
    } catch (error) {
      this.logger.warn(
        `Analytics flush before dashboard read failed; showing stored rows only. ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    const range = { dayKey: { gte: fromDay, lte: toDay } };
    const [pageViews, vitals, api, visitorDays] = await Promise.all([
      this.prisma.pageViewDaily.findMany({
        where: range,
        select: { dayKey: true, path: true, referrerHost: true, views: true, visitors: true },
      }),
      this.prisma.webVitalDaily.findMany({
        where: range,
        select: { dayKey: true, metric: true, rating: true, count: true, sumValue: true },
      }),
      this.prisma.apiMetricDaily.findMany({
        where: range,
        select: { dayKey: true, method: true, route: true, statusClass: true, count: true, totalDurationMs: true, slowCount: true },
      }),
      this.prisma.analyticsVisitorDaily.findMany({
        where: range,
        select: { dayKey: true, visitorHash: true },
      }),
    ]);

    return buildOverview({ days, fromDay, toDay, pageViews, vitals, api, visitorDays });
  }
}
