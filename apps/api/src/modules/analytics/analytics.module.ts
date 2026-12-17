import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { AuthModule } from "../auth/auth.module";
import { AdminAnalyticsController, AnalyticsController } from "./analytics.controller";
import { AnalyticsService } from "./analytics.service";
import { ApiMetricsInterceptor } from "./api-metrics.interceptor";

/**
 * In-house performance and analytics system. The global interceptor records
 * API latency/status counters; the controllers accept anonymous storefront
 * events and serve the Admin dashboard.
 */
@Module({
  imports: [AuthModule],
  controllers: [AnalyticsController, AdminAnalyticsController],
  providers: [
    AnalyticsService,
    { provide: APP_INTERCEPTOR, useClass: ApiMetricsInterceptor },
  ],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
