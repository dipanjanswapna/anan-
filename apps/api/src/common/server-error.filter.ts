import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { captureServerError } from "../observability/sentry";

/**
 * Global exception filter: catches unexpected errors, logs them (so they never
 * crash the process or leave a request hanging), and returns a safe JSON
 * response. Known HttpExceptions pass through with their status/code.
 */
@Catch()
export class ServerErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger("ServerErrorFilter");

  constructor(private readonly prisma: PrismaService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = "An unexpected server error occurred.";

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      message = typeof res === "string" ? res : (res as { message?: string })?.message ?? message;
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
    } else {
      this.logger.error("Unknown exception", String(exception));
    }

    // Best-effort audit log of the failure; never let logging break the response.
    // Log ALL 5xx errors (actorUserId is nullable now), so unexpected server
    // issues are always recorded for review.
    if (status >= 500) {
      captureServerError(exception, {
        method: request?.method,
        path: request?.url,
        status,
      });
      const actorId = (request as { user?: { id?: string } })?.user?.id ?? null;
      this.prisma.adminAuditLog
        .create({
          data: {
            actorUserId: actorId,
            action: "SERVER_ERROR",
            targetType: "HTTP_REQUEST",
            targetId: `${request?.method ?? "?"} ${request?.url ?? "?"}`,
            metadata: {
              status,
              message: exception instanceof Error ? exception.message : String(exception),
              stack: exception instanceof Error ? (exception.stack?.slice(0, 2000) ?? null) : null,
            },
          },
        })
        .catch(() => undefined);
    }

    if (!response.headersSent) {
      response.status(status).json({
        statusCode: status,
        message,
        timestamp: new Date().toISOString(),
        path: request?.url,
      });
    }
  }
}
