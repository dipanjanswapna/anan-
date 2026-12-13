import { Logger, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { AuthRateLimitService } from "./modules/auth/auth-rate-limit.service";

async function bootstrap(): Promise<void> {
  // Logs are not buffered: a logger is never attached later, so buffering would
  // silently swallow startup and fatal errors in production.
  // Body parsing is installed by hand so the local media driver can accept a
  // base64 product photo (the browser downscales it before sending).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const config = app.get(ConfigService);

  app.useBodyParser("json", { limit: "16mb" });
  app.useBodyParser("urlencoded", { extended: true, limit: "16mb" });
  app.use(helmet());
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

  // Shared, PostgreSQL-backed rate limiting (safe across API replicas).
  const rateLimiter = app.get(AuthRateLimitService);
  app.use(async (req: Request, res: Response, next: NextFunction) => {
    const ip = rateLimiter.clientIp(req) ?? "unknown";
    const authPath = req.path.startsWith("/api/v1/auth");
    const scope = authPath ? "api.auth.ip" : "api.general.ip";
    const limit = authPath
      ? Number(config.get<string | number>("API_AUTH_IP_LIMIT", 20))
      : Number(config.get<string | number>("API_GENERAL_IP_LIMIT", 200));
    const decision = await rateLimiter.consume(scope as never, ip, limit);
    if (!decision.allowed) {
      res.status(429).json({ message: "Too many requests. Please try again later.", retryAfterSeconds: decision.retryAfterSeconds });
      return;
    }
    next();
  });

  const port = config.get<number>("PORT", 4000);
  await app.listen(port, "0.0.0.0");
  Logger.log(`ANAN API listening on 0.0.0.0:${port} (${config.get<string>("NODE_ENV", "development")}).`, "Bootstrap");
}

process.on("uncaughtException", (error: Error) => {
  Logger.error("Uncaught exception; exiting for restart.", error.stack, "Bootstrap");
  process.exit(1);
});
process.on("unhandledRejection", (reason: unknown) => {
  Logger.error("Unhandled rejection; exiting for restart.", reason instanceof Error ? reason.stack : String(reason), "Bootstrap");
  process.exit(1);
});

bootstrap().catch((error: unknown) => {
  Logger.error("ANAN API failed to start.", error instanceof Error ? error.stack : String(error), "Bootstrap");
  process.exitCode = 1;
});