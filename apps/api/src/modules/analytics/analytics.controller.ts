import { Body, Controller, Headers, HttpCode, Post, Query, Req, Get } from "@nestjs/common";
import type { Request } from "express";
import { AuthRateLimitService } from "../auth/auth-rate-limit.service";
import { platformDayKey } from "../../database/platform-time";
import { AnalyticsService } from "./analytics.service";
import { CollectPageViewDto, CollectWebVitalDto } from "./dto/analytics.dto";

/** Anonymous storefront collection endpoints (validated by DTOs, behind the global IP limit). */
@Controller("analytics")
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly rateLimit: AuthRateLimitService,
  ) {}

  @Post("pageview")
  @HttpCode(202)
  collectPageView(@Body() input: CollectPageViewDto, @Req() request: Request) {
    const now = new Date();
    const dayKey = platformDayKey(now);
    const visitorHash = this.analytics.visitorHashFor(dayKey, this.rateLimit.clientIp(request), request.headers["user-agent"]);
    return this.analytics.recordPageView({
      path: input.path,
      referrerHost: input.referrerHost,
      visitorHash,
      now,
    });
  }

  @Post("vitals")
  @HttpCode(202)
  collectWebVital(@Body() input: CollectWebVitalDto) {
    return this.analytics.recordWebVital({
      path: input.path,
      metric: input.metric,
      value: input.value,
    });
  }
}

/** Admin performance dashboard read endpoint. */
@Controller("admin/analytics")
export class AdminAnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get()
  overview(@Headers("authorization") authorization?: string, @Query("days") days?: string) {
    return this.analytics.getAdminOverview(authorization, days);
  }
}
