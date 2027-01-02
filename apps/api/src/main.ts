import { Logger, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { ServerErrorFilter } from "./common/server-error.filter";
import { createApiRateLimitMiddleware, LocalIpRateLimiter } from "./modules/auth/api-rate-limit";
import { AuthRateLimitService } from "./modules/auth/auth-rate-limit.service";
import { PrismaService } from "./database/prisma.service";
import { installRequestBodyLimits } from "./modules/media/upload-limits";
import { evaluateMediaStorage } from "./modules/media/media-storage-preflight";
import { captureServerError, flushSentry, initSentry } from "./observability/sentry";

async function bootstrap(): Promise<void> {
  // Error tracking starts before Nest so startup and request failures are
  // reported. With no SENTRY_DSN the call is a no-op.
  initSentry();
  // Logs are not buffered: a logger is never attached later, so buffering would
  // silently swallow startup and fatal errors in production.
  // Body parsing is installed by hand: ordinary requests have a small limit,
  // only known upload routes get a larger one, and upload concurrency is capped
  // per process (KI-076).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const config = app.get(ConfigService);

  // Production local-media preflight (KI-091 plan item 8). Warn loudly and
  // flag /health/ready degraded when production would store uploads on local
  // disk only; refuse to boot only when the owner opts in with
  // MEDIA_STORAGE_STRICT=true, so a production env that legitimately lacks
  // storage vars yet is not crashed by this check.
  const mediaStorage = evaluateMediaStorage(process.env);
  if (mediaStorage.degraded) {
    Logger.error(
      JSON.stringify({
        event: "media_storage_degraded",
        driver: mediaStorage.driver,
        strict: mediaStorage.strict,
        missingEnvNames: mediaStorage.missing,
        message: mediaStorage.message,
      }),
      "Bootstrap",
    );
    if (mediaStorage.strict) {
      throw new Error(
        "MEDIA_STORAGE_STRICT=true and production media storage is local-only; refusing to start. Configure object storage (see missingEnvNames in the media_storage_degraded log line) or unset MEDIA_STORAGE_STRICT.",
      );
    }
  } else {
    Logger.log(mediaStorage.message, "Bootstrap");
  }

  installRequestBodyLimits(app, {
    globalLimit: config.get<string>("API_BODY_LIMIT", "1mb"),
    maxConcurrentUploads: Number(config.get<string | number>("API_UPLOAD_MAX_CONCURRENCY", 4)),
  });
  app.use(helmet());
  // Structured request id on every response for log correlation / incidents.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const incoming = req.headers["x-request-id"];
    const requestId = typeof incoming === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(incoming)
      ? incoming : `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    res.setHeader("x-request-id", requestId);
    (req as Request & { requestId?: string }).requestId = requestId;
    next();
  });
  app.setGlobalPrefix("api/v1");
  // Money is BigInt in the database. Serialize it as a string instead of
  // letting JSON.stringify throw a 500 for any endpoint that returns a raw
  // Prisma row containing a money column.
  app.getHttpAdapter().getInstance().set("json replacer", (_key: string, value: unknown) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  const allowedOrigins = config
    .get<string>("CORS_ORIGINS", "http://localhost:3000")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  // Credentialed CORS cannot be combined with a wildcard origin: the browser
  // rejects that pair, and silently falling back to `*` would let any site read
  // authenticated responses. Refuse to start instead of misconfiguring auth.
  if (allowedOrigins.includes("*")) {
    throw new Error(
      "CORS_ORIGINS must list explicit origins because the API allows credentialed requests.",
    );
  }
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  });
  // Session and OTP responses are per-user. Never let a browser, proxy or CDN
  // store one, and vary on the credentials that produced it.
  app.use("/api/v1/auth", (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Vary", "Authorization, Origin");
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.enableShutdownHooks();

  // Global error filter: unexpected errors are logged and returned as a safe
  // JSON response instead of crashing the request or the process.
  try {
    const prisma = app.get(PrismaService);
    app.useGlobalFilters(new ServerErrorFilter(prisma));
  } catch {
    // Prisma may not be available in test contexts; skip the filter there.
  }

  // Global API flood shield runs in process memory: no database query on each
  // request. Auth actions still use the shared PostgreSQL counters in
  // AuthRateLimitService, which stay consistent across API replicas.
  const rateLimiter = app.get(AuthRateLimitService);
  if (rateLimiter.enabled) {
    app.use(
      createApiRateLimitMiddleware({
        limiter: new LocalIpRateLimiter(),
        resolveIp: (req) => rateLimiter.clientIp(req),
        windowMs: rateLimiter.limits.windowMs,
        authLimit: Number(config.get<string | number>("API_AUTH_IP_LIMIT", 20)),
        generalLimit: Number(config.get<string | number>("API_GENERAL_IP_LIMIT", 200)),
      }),
    );
  }

  const port = config.get<number>("PORT", 4000);
  await app.listen(port, "0.0.0.0");
  Logger.log(`ANAN API listening on 0.0.0.0:${port} (${config.get<string>("NODE_ENV", "development")}).`, "Bootstrap");
}

process.on("uncaughtException", (error: Error) => {
  Logger.error("Uncaught exception; exiting for restart.", error.stack, "Bootstrap");
  captureServerError(error, { fatal: true, kind: "uncaughtException" });
  void flushSentry(2000).finally(() => process.exit(1));
});
process.on("unhandledRejection", (reason: unknown) => {
  Logger.error("Unhandled rejection; exiting for restart.", reason instanceof Error ? reason.stack : String(reason), "Bootstrap");
  captureServerError(reason, { fatal: true, kind: "unhandledRejection" });
  void flushSentry(2000).finally(() => process.exit(1));
});

bootstrap().catch((error: unknown) => {
  Logger.error("ANAN API failed to start.", error instanceof Error ? error.stack : String(error), "Bootstrap");
  captureServerError(error, { fatal: true, kind: "startup" });
  void flushSentry(2000).finally(() => {
    process.exitCode = 1;
  });
});