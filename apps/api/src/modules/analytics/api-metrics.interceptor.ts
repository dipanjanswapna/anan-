import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import type { Request, Response } from "express";
import { Observable } from "rxjs";
import { AnalyticsService } from "./analytics.service";

type MeasuredRequest = Request & { route?: { path?: string } };

/**
 * Records every API response's method, route, status and duration into the
 * analytics aggregator. It never blocks or alters the response: the counter
 * lives in memory until the next flush, and any error in recording is ignored.
 */
@Injectable()
export class ApiMetricsInterceptor implements NestInterceptor {
  constructor(private readonly analytics: AnalyticsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") return next.handle();
    const http = context.switchToHttp();
    const request = http.getRequest<MeasuredRequest>();
    const response = http.getResponse<Response>();
    const startedAt = process.hrtime.bigint();
    const measured = { done: false };

    const record = () => {
      if (measured.done) return;
      measured.done = true;
      try {
        const routePattern = typeof request.route?.path === "string" && request.route.path ? request.route.path : request.path;
        const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
        this.analytics.recordApiRequest({
          method: request.method,
          route: routePattern,
          statusCode: response.statusCode,
          durationMs,
        });
      } catch {
        // Metrics must never break the request.
      }
    };

    response.once("finish", record);
    response.once("close", record);
    return next.handle();
  }
}
