-- In-house performance and analytics: daily aggregate tables for storefront
-- page views, Core Web Vitals, pseudonymous daily visitor dedupe and API
-- request timings. No external provider and no raw IP or account id is stored.
-- Rows are pruned by the API flush using ANALYTICS_RETENTION_DAYS (default 90).

-- CreateTable
CREATE TABLE "PageViewDaily" (
    "id" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "referrerHost" TEXT NOT NULL DEFAULT '',
    "views" INTEGER NOT NULL DEFAULT 0,
    "visitors" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PageViewDaily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalyticsVisitorDaily" (
    "id" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "referrerHost" TEXT NOT NULL DEFAULT '',
    "visitorHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalyticsVisitorDaily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebVitalDaily" (
    "id" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "rating" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "sumValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebVitalDaily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiMetricDaily" (
    "id" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "statusClass" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "totalDurationMs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "slowCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApiMetricDaily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PageViewDaily_dayKey_idx" ON "PageViewDaily"("dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "PageViewDaily_dayKey_path_referrerHost_key" ON "PageViewDaily"("dayKey", "path", "referrerHost");

-- CreateIndex
CREATE INDEX "AnalyticsVisitorDaily_dayKey_idx" ON "AnalyticsVisitorDaily"("dayKey");

-- CreateIndex
CREATE INDEX "AnalyticsVisitorDaily_createdAt_idx" ON "AnalyticsVisitorDaily"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AnalyticsVisitorDaily_dayKey_path_referrerHost_visitorHash_key" ON "AnalyticsVisitorDaily"("dayKey", "path", "referrerHost", "visitorHash");

-- CreateIndex
CREATE INDEX "WebVitalDaily_dayKey_metric_idx" ON "WebVitalDaily"("dayKey", "metric");

-- CreateIndex
CREATE UNIQUE INDEX "WebVitalDaily_dayKey_path_metric_rating_key" ON "WebVitalDaily"("dayKey", "path", "metric", "rating");

-- CreateIndex
CREATE INDEX "ApiMetricDaily_dayKey_route_idx" ON "ApiMetricDaily"("dayKey", "route");

-- CreateIndex
CREATE UNIQUE INDEX "ApiMetricDaily_dayKey_method_route_statusClass_key" ON "ApiMetricDaily"("dayKey", "method", "route", "statusClass");

