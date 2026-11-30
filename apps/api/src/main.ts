import { Logger, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import helmet from "helmet";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  // Logs are not buffered: a logger is never attached later, so buffering would
  // silently swallow startup and fatal errors in production.
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  app.use(helmet());
  app.setGlobalPrefix("api/v1");
  // Money is BigInt in the database. Serialize it as a string instead of
  // letting JSON.stringify throw a 500 for any endpoint that returns a raw
  // Prisma row containing a money column.
  app.getHttpAdapter().getInstance().set("json replacer", (_key: string, value: unknown) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  app.enableCors({
    origin: config.get<string>("CORS_ORIGINS", "http://localhost:3000").split(",").map((value) => value.trim()),
    credentials: true,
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

  const port = config.get<number>("PORT", 4000);
  await app.listen(port, "0.0.0.0");
  Logger.log(`ANAN API listening on 0.0.0.0:${port} (${config.get<string>("NODE_ENV", "development")}).`, "Bootstrap");
}

bootstrap().catch((error: unknown) => {
  Logger.error("ANAN API failed to start.", error instanceof Error ? error.stack : String(error), "Bootstrap");
  process.exitCode = 1;
});