import { EventEmitter } from "node:events";
import { ForbiddenException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { AnalyticsAggregator } from "./analytics-aggregator";
import { ApiMetricsInterceptor } from "./api-metrics.interceptor";
import {
  classifyStatus,
  normalizeAnalyticsPath,
  normalizeApiRoute,
  normalizeReferrerHost,
  vitalRating,
} from "./analytics-input";
import { AnalyticsService } from "./analytics.service";

/**
 * In-house performance and analytics system.
 *
 * These tests pin the privacy and memory rules (paths without query strings,
 * private surfaces skipped, server-side ratings, bounded buffers), the
 * aggregate flush (views, unique visitors, vitals, API timings, retention) and
 * both directions of the Admin read guard.
 */

const NOW = new Date("2026-12-17T10:00:00Z");
const TODAY = "2026-12-17";

function config(overrides: Record<string, unknown> = {}): ConfigService {
  const values: Record<string, unknown> = {
    ANALYTICS_ENABLED: true,
    ANALYTICS_FLUSH_INTERVAL_MS: 30000,
    ANALYTICS_RETENTION_DAYS: 90,
    ...overrides,
  };
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

function fakePrisma(options: { createdVisitors?: number; findMany?: Record<string, unknown[]> } = {}) {
  const upserts: Record<string, unknown[]> = { pageViewDaily: [], webVitalDaily: [], apiMetricDaily: [] };
  const deletes: Record<string, unknown[]> = {
    pageViewDaily: [],
    webVitalDaily: [],
    apiMetricDaily: [],
    analyticsVisitorDaily: [],
  };
  const prisma = {
    analyticsVisitorDaily: {
      createMany: jest.fn(async ({ data }: { data: unknown[] }) => ({
        count: options.createdVisitors ?? data.length,
      })),
      deleteMany: jest.fn(async (args: unknown) => {
        deletes.analyticsVisitorDaily.push(args);
        return { count: 0 };
      }),
      findMany: jest.fn(async () => options.findMany?.analyticsVisitorDaily ?? []),
    },
    pageViewDaily: {
      upsert: jest.fn(async (args: unknown) => {
        upserts.pageViewDaily.push(args);
        return {};
      }),
      deleteMany: jest.fn(async (args: unknown) => {
        deletes.pageViewDaily.push(args);
        return { count: 0 };
      }),
      findMany: jest.fn(async () => options.findMany?.pageViewDaily ?? []),
    },
    webVitalDaily: {
      upsert: jest.fn(async (args: unknown) => {
        upserts.webVitalDaily.push(args);
        return {};
      }),
      deleteMany: jest.fn(async (args: unknown) => {
        deletes.webVitalDaily.push(args);
        return { count: 0 };
      }),
      findMany: jest.fn(async () => options.findMany?.webVitalDaily ?? []),
    },
    apiMetricDaily: {
      upsert: jest.fn(async (args: unknown) => {
        upserts.apiMetricDaily.push(args);
        return {};
      }),
      deleteMany: jest.fn(async (args: unknown) => {
        deletes.apiMetricDaily.push(args);
        return { count: 0 };
      }),
      findMany: jest.fn(async () => options.findMany?.apiMetricDaily ?? []),
    },
  };
  return { prisma, upserts, deletes };
}

function access(allow = true) {
  return {
    anyAdmin: jest.fn(async () => {
      if (!allow) throw new ForbiddenException("This action needs an admin session.");
      return { id: "admin-1", role: "ADMIN", isSuperAdmin: true, permissions: [], sessionId: "s1" };
    }),
  };
}

describe("analytics input rules", () => {
  it("accepts storefront paths and strips trailing slashes", () => {
    expect(normalizeAnalyticsPath("/products/punjabi/")).toBe("/products/punjabi");
    expect(normalizeAnalyticsPath("/")).toBe("/");
  });

  it("refuses private surfaces, query strings and unsafe shapes", () => {
    expect(normalizeAnalyticsPath("/admin/users")).toBeNull();
    expect(normalizeAnalyticsPath("/seller/products")).toBeNull();
    expect(normalizeAnalyticsPath("/api/v1/catalog")).toBeNull();
    expect(normalizeAnalyticsPath("/products?q=secret")).toBeNull();
    expect(normalizeAnalyticsPath("//evil.example")).toBeNull();
    expect(normalizeAnalyticsPath("products")).toBeNull();
    expect(normalizeAnalyticsPath("/products\n")).toBeNull();
    expect(normalizeAnalyticsPath(`/${"a".repeat(200)}`)).toBeNull();
  });

  it("keeps only a host name as referrer", () => {
    expect(normalizeReferrerHost("Google.COM")).toBe("google.com");
    expect(normalizeReferrerHost("https://google.com/search?q=x")).toBeNull();
    expect(normalizeReferrerHost("evil.com/path")).toBeNull();
  });

  it("rates vitals on the server with the official thresholds", () => {
    expect(vitalRating("LCP", 2500)).toBe("GOOD");
    expect(vitalRating("LCP", 2501)).toBe("NEEDS_IMPROVEMENT");
    expect(vitalRating("LCP", 4001)).toBe("POOR");
    expect(vitalRating("CLS", 0.1)).toBe("GOOD");
    expect(vitalRating("CLS", 0.26)).toBe("POOR");
    expect(vitalRating("INP", 150)).toBe("GOOD");
    expect(vitalRating("INP", -1)).toBeNull();
    expect(vitalRating("TTFB", Number.NaN)).toBeNull();
  });

  it("classifies status codes and collapses id segments in routes", () => {
    expect(classifyStatus(204)).toBe("2xx");
    expect(classifyStatus(304)).toBe("3xx");
    expect(classifyStatus(404)).toBe("4xx");
    expect(classifyStatus(503)).toBe("5xx");
    expect(classifyStatus(999)).toBe("other");
    expect(normalizeApiRoute("/api/v1/orders/12345/items")).toBe("/api/v1/orders/:id/items");
    expect(normalizeApiRoute("/api/v1/orders/cm4abc123def456ghi789jkl/items?x=1")).toBe("/api/v1/orders/:id/items");
    expect(normalizeApiRoute("")).toBe("unmatched");
  });
});

describe("analytics aggregator", () => {
  it("bounds memory by refusing new groups past the cap", () => {
    const aggregator = new AnalyticsAggregator(2);
    expect(aggregator.recordPageView({ dayKey: TODAY, path: "/a", visitorHash: "v1" })).toBe(true);
    expect(aggregator.recordPageView({ dayKey: TODAY, path: "/b", visitorHash: "v1" })).toBe(true);
    expect(aggregator.recordPageView({ dayKey: TODAY, path: "/c", visitorHash: "v1" })).toBe(false);
    // An existing group still counts after the cap is reached.
    expect(aggregator.recordPageView({ dayKey: TODAY, path: "/a", visitorHash: "v2" })).toBe(true);
    const snapshot = aggregator.drain();
    expect(snapshot.pageviews).toHaveLength(2);
    expect(snapshot.pageviews.find((group) => group.path === "/a")).toMatchObject({ views: 2, visitors: ["v1", "v2"] });
    expect(aggregator.pending).toBe(0);
  });
});

describe("analytics service flush", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  function service(prisma: ReturnType<typeof fakePrisma>["prisma"], overrides: Record<string, unknown> = {}) {
    return new AnalyticsService(prisma as never, config(overrides), access() as never);
  }

  it("rejects invalid page views and vitals without buffering them", async () => {
    const { prisma } = fakePrisma();
    const analytics = service(prisma);
    expect(analytics.recordPageView({ path: "/admin", visitorHash: "v1" }).accepted).toBe(false);
    expect(analytics.recordWebVital({ path: "/", metric: "LCP", value: -5 }).accepted).toBe(false);
    expect(analytics.recordWebVital({ path: "/", metric: "BOGUS", value: 100 }).accepted).toBe(false);
    expect(await analytics.flush()).toEqual({ pageviews: 0, vitals: 0, api: 0 });
  });

  it("counts views and unique visitors once per day and path", async () => {
    const { prisma, upserts } = fakePrisma({ createdVisitors: 1 });
    const analytics = service(prisma);
    analytics.recordPageView({ path: "/products/punjabi", referrerHost: "google.com", visitorHash: "v1" });
    analytics.recordPageView({ path: "/products/punjabi", referrerHost: "google.com", visitorHash: "v1" });
    analytics.recordPageView({ path: "/products/punjabi", referrerHost: "google.com", visitorHash: "v2" });

    await analytics.flush();

    expect(prisma.analyticsVisitorDaily.createMany).toHaveBeenCalledWith({
      data: [
        { dayKey: TODAY, path: "/products/punjabi", referrerHost: "google.com", visitorHash: "v1" },
        { dayKey: TODAY, path: "/products/punjabi", referrerHost: "google.com", visitorHash: "v2" },
      ],
      skipDuplicates: true,
    });
    expect(upserts.pageViewDaily[0]).toMatchObject({
      where: { dayKey_path_referrerHost: { dayKey: TODAY, path: "/products/punjabi", referrerHost: "google.com" } },
      create: { views: 3, visitors: 1 },
      update: { views: { increment: 3 }, visitors: { increment: 1 } },
    });
  });

  it("stores vitals per server rating bucket", async () => {
    const { prisma, upserts } = fakePrisma();
    const analytics = service(prisma);
    analytics.recordWebVital({ path: "/", metric: "LCP", value: 2000 });
    analytics.recordWebVital({ path: "/", metric: "LCP", value: 1500 });
    analytics.recordWebVital({ path: "/", metric: "LCP", value: 5000 });

    await analytics.flush();

    const good = upserts.webVitalDaily.find(
      (call) => (call as { where: { dayKey_path_metric_rating: { rating: string } } }).where.dayKey_path_metric_rating.rating === "GOOD",
    ) as { create: { count: number; sumValue: number } };
    const poor = upserts.webVitalDaily.find(
      (call) => (call as { where: { dayKey_path_metric_rating: { rating: string } } }).where.dayKey_path_metric_rating.rating === "POOR",
    ) as { create: { count: number; sumValue: number } };
    expect(good.create).toMatchObject({ count: 2, sumValue: 3500 });
    expect(poor.create).toMatchObject({ count: 1, sumValue: 5000 });
  });

  it("groups API requests by route and counts slow and error responses", async () => {
    const { prisma, upserts } = fakePrisma();
    const analytics = service(prisma);
    analytics.recordApiRequest({ method: "get", route: "/api/v1/orders/12345", statusCode: 200, durationMs: 100 });
    analytics.recordApiRequest({ method: "GET", route: "/api/v1/orders/99999", statusCode: 200, durationMs: 1200 });
    analytics.recordApiRequest({ method: "POST", route: "/api/v1/orders", statusCode: 500, durationMs: 50 });

    await analytics.flush();

    const ok = upserts.apiMetricDaily.find(
      (call) => (call as { where: { dayKey_method_route_statusClass: { route: string } } }).where.dayKey_method_route_statusClass.route === "/api/v1/orders/:id",
    ) as { where: { dayKey_method_route_statusClass: { statusClass: string } }; create: { count: number; totalDurationMs: number; slowCount: number } };
    expect(ok.where.dayKey_method_route_statusClass.statusClass).toBe("2xx");
    expect(ok.create).toMatchObject({ count: 2, totalDurationMs: 1300, slowCount: 1 });

    const error = upserts.apiMetricDaily.find(
      (call) => (call as { where: { dayKey_method_route_statusClass: { statusClass: string } } }).where.dayKey_method_route_statusClass.statusClass === "5xx",
    ) as { create: { count: number } };
    expect(error.create).toMatchObject({ count: 1 });
  });

  it("prunes rows past the retention window once per day", async () => {
    const { prisma, deletes } = fakePrisma();
    const analytics = service(prisma, { ANALYTICS_RETENTION_DAYS: 30 });
    analytics.recordApiRequest({ method: "GET", route: "/api/v1/health", statusCode: 200, durationMs: 5 });

    await analytics.flush();
    expect(prisma.pageViewDaily.deleteMany).toHaveBeenCalledWith({ where: { dayKey: { lt: "2026-11-17" } } });
    expect(prisma.apiMetricDaily.deleteMany).toHaveBeenCalledWith({ where: { dayKey: { lt: "2026-11-17" } } });
    expect(deletes.analyticsVisitorDaily).toHaveLength(1);

    await analytics.flush();
    expect(deletes.pageViewDaily).toHaveLength(1);
  });

  it("hashes visitors per day without storing the raw IP", () => {
    const analytics = service(fakePrisma().prisma);
    const first = analytics.visitorHashFor(TODAY, "203.0.113.9", "TestAgent/1");
    const same = analytics.visitorHashFor(TODAY, "203.0.113.9", "TestAgent/1");
    const nextDay = analytics.visitorHashFor("2026-12-18", "203.0.113.9", "TestAgent/1");
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(first).toBe(same);
    expect(first).not.toBe(nextDay);
    expect(first).not.toContain("203.0.113.9");
  });
});

describe("admin analytics overview", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("refuses a caller that is not an active admin/staff session", async () => {
    const { prisma } = fakePrisma();
    const analytics = new AnalyticsService(prisma as never, config(), access(false) as never);
    await expect(analytics.getAdminOverview("Bearer customer-token")).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.pageViewDaily.findMany).not.toHaveBeenCalled();
  });

  it("shapes traffic, vitals percentiles and API error rates for an allowed admin", async () => {
    const { prisma } = fakePrisma({
      findMany: {
        pageViewDaily: [
          { dayKey: TODAY, path: "/", referrerHost: "google.com", views: 10, visitors: 6 },
          { dayKey: TODAY, path: "/products", referrerHost: "", views: 5, visitors: 4 },
        ],
        webVitalDaily: [
          { dayKey: TODAY, metric: "LCP", rating: "GOOD", count: 3, sumValue: 6000 },
          { dayKey: TODAY, metric: "LCP", rating: "POOR", count: 1, sumValue: 5000 },
        ],
        apiMetricDaily: [
          { dayKey: TODAY, method: "GET", route: "/api/v1/catalog/products", statusClass: "2xx", count: 9, totalDurationMs: 900, slowCount: 0 },
          { dayKey: TODAY, method: "GET", route: "/api/v1/catalog/products", statusClass: "5xx", count: 1, totalDurationMs: 100, slowCount: 0 },
          { dayKey: TODAY, method: "POST", route: "/api/v1/orders", statusClass: "2xx", count: 1, totalDurationMs: 1500, slowCount: 1 },
        ],
        analyticsVisitorDaily: [
          { dayKey: TODAY, visitorHash: "v1" },
          { dayKey: TODAY, visitorHash: "v2" },
          { dayKey: TODAY, visitorHash: "v1" },
        ],
      },
    });
    const analytics = new AnalyticsService(prisma as never, config(), access() as never);

    const overview = await analytics.getAdminOverview("Bearer admin-token", "7");

    expect(overview.range).toEqual({ days: 7, fromDay: "2026-12-11", toDay: TODAY });
    expect(overview.traffic.totalViews).toBe(15);
    expect(overview.traffic.totalVisitors).toBe(2);
    expect(overview.traffic.daily[overview.traffic.daily.length - 1]).toEqual({ dayKey: TODAY, views: 15, visitors: 2 });
    expect(overview.traffic.topPages[0]).toEqual({ path: "/", views: 10, visitors: 6 });
    expect(overview.traffic.topReferrers).toEqual([{ host: "google.com", views: 10 }]);

    const lcp = overview.vitals.metrics.find((metric) => metric.metric === "LCP");
    expect(lcp).toMatchObject({ samples: 4, good: 3, poor: 1, goodShare: 0.75, p75Rating: "GOOD" });

    expect(overview.api.totalRequests).toBe(11);
    expect(overview.api.errorRequests).toBe(1);
    expect(overview.api.slowRequests).toBe(1);
    expect(overview.api.errorRate).toBe(0.0909);
    expect(overview.api.routes[0]).toMatchObject({
      method: "GET",
      route: "/api/v1/catalog/products",
      requests: 10,
      errorRequests: 1,
    });
  });
});

describe("API metrics interceptor", () => {
  it("records one metric per response even when finish and close both fire", () => {
    const recordApiRequest = jest.fn();
    const interceptor = new ApiMetricsInterceptor({ recordApiRequest } as never);
    const response = new EventEmitter() as EventEmitter & { statusCode: number };
    response.statusCode = 201;
    const request = { method: "POST", path: "/api/v1/orders", route: { path: "/api/v1/orders" } };
    const context = {
      getType: () => "http",
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    } as never;
    const next = { handle: () => ({ subscribe: () => undefined }) } as never;

    interceptor.intercept(context, next);
    response.emit("finish");
    response.emit("close");

    expect(recordApiRequest).toHaveBeenCalledTimes(1);
    expect(recordApiRequest).toHaveBeenCalledWith(
      expect.objectContaining({ method: "POST", route: "/api/v1/orders", statusCode: 201 }),
    );
  });
});
