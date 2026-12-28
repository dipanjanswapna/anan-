import { evaluateMediaStorage } from "./media-storage-preflight";
import { HealthController } from "../health/health.controller";

const S3 = {
  AWS_S3_BUCKET: "anan-public",
  AWS_REGION: "auto",
  AWS_ACCESS_KEY_ID: "key",
  AWS_SECRET_ACCESS_KEY: "secret",
};
const SUPABASE = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_MEDIA_BUCKET: "media",
  SUPABASE_SERVICE_ROLE_KEY: "key",
};

describe("evaluateMediaStorage (KI-091 plan item 8)", () => {
  it("production + full S3/R2 config is not degraded", () => {
    const result = evaluateMediaStorage({ NODE_ENV: "production", ...S3 });
    expect(result.driver).toBe("s3");
    expect(result.degraded).toBe(false);
    expect(result.missing).toEqual([]);
  });

  it("production + full Supabase config is not degraded", () => {
    const result = evaluateMediaStorage({ NODE_ENV: "production", ...SUPABASE });
    expect(result.driver).toBe("supabase");
    expect(result.degraded).toBe(false);
  });

  it("production + no object driver is degraded local-only", () => {
    const result = evaluateMediaStorage({ NODE_ENV: "production" });
    expect(result.driver).toBe("local");
    expect(result.degraded).toBe(true);
    expect(result.message).toContain("local");
  });

  it("MEDIA_PUBLIC_BASE_URL alone does not configure a driver", () => {
    const result = evaluateMediaStorage({
      NODE_ENV: "production",
      MEDIA_PUBLIC_BASE_URL: "https://media.example.com",
    });
    expect(result.driver).toBe("local");
    expect(result.degraded).toBe(true);
  });

  it("half-configured S3 stays local and names the missing variables", () => {
    const result = evaluateMediaStorage({
      NODE_ENV: "production",
      AWS_S3_BUCKET: "anan-public",
      AWS_ACCESS_KEY_ID: "key",
    });
    expect(result.driver).toBe("local");
    expect(result.degraded).toBe(true);
    expect(result.missing).toEqual(
      expect.arrayContaining(["AWS_REGION", "AWS_SECRET_ACCESS_KEY"]),
    );
    expect(result.message).not.toContain("anan-public");
  });

  it("development local media is expected, not degraded", () => {
    const result = evaluateMediaStorage({ NODE_ENV: "development" });
    expect(result.driver).toBe("local");
    expect(result.degraded).toBe(false);
  });

  it("strict mode is opt-in via MEDIA_STORAGE_STRICT", () => {
    expect(evaluateMediaStorage({ NODE_ENV: "production" }).strict).toBe(false);
    expect(
      evaluateMediaStorage({ NODE_ENV: "production", MEDIA_STORAGE_STRICT: "true" }).strict,
    ).toBe(true);
    expect(
      evaluateMediaStorage({ NODE_ENV: "production", MEDIA_STORAGE_STRICT: "false" }).strict,
    ).toBe(false);
  });
});

describe("HealthController media degradation flag", () => {
  const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ "?column?": 1 }]) } as never;
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("ready stays 200-shaped but flags local-only production media", async () => {
    process.env = { NODE_ENV: "production" };
    const body = await new HealthController(prisma).readiness();
    expect(body.status).toBe("ready");
    expect(body.degraded).toBe(true);
    expect(body.dependencies.mediaStorage).toBe("local_only_degraded");
    expect(body.dependencies.database).toBe("ok");
  });

  it("ready is not degraded when an object driver is configured", async () => {
    process.env = { NODE_ENV: "production", ...S3 };
    const body = await new HealthController(prisma).readiness();
    expect(body.degraded).toBe(false);
    expect(body.dependencies.mediaStorage).toBe("ok");
  });
});
