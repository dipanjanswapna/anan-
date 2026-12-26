import { publicMediaUrl } from "./media-url";

describe("publicMediaUrl with an S3-compatible endpoint", () => {
  const keys = [
    "AWS_S3_BUCKET",
    "AWS_REGION",
    "AWS_ACCESS_KEY_ID",
    "AWS_SECRET_ACCESS_KEY",
    "S3_ENDPOINT_URL",
    "MEDIA_PUBLIC_BASE_URL",
    "SUPABASE_URL",
    "SUPABASE_MEDIA_BUCKET",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_SECRET_KEY",
  ] as const;
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

  beforeEach(() => {
    process.env.AWS_S3_BUCKET = "anan-media";
    process.env.AWS_REGION = "auto";
    process.env.AWS_ACCESS_KEY_ID = "test-access-key";
    process.env.AWS_SECRET_ACCESS_KEY = "test-secret-key";
    process.env.S3_ENDPOINT_URL = "https://account123.r2.cloudflarestorage.com/";
    delete process.env.MEDIA_PUBLIC_BASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_MEDIA_BUCKET;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
  });

  afterAll(() => {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });

  it("prefers MEDIA_PUBLIC_BASE_URL when it is set", () => {
    process.env.MEDIA_PUBLIC_BASE_URL = "https://media.anan.test/";
    expect(publicMediaUrl("products/seller/product/a.jpg")).toBe(
      "https://media.anan.test/products/seller/product/a.jpg",
    );
  });

  it("uses the R2 endpoint path instead of a non-existent AWS host when no public base URL is set", () => {
    const url = publicMediaUrl("products/seller/product/a.jpg");
    expect(url).toBe(
      "https://account123.r2.cloudflarestorage.com/anan-media/products/seller/product/a.jpg",
    );
    expect(url).not.toContain("amazonaws.com");
  });

  it("keeps virtual-hosted AWS URLs when no endpoint is configured", () => {
    delete process.env.S3_ENDPOINT_URL;
    expect(publicMediaUrl("products/seller/product/a.jpg")).toBe(
      "https://anan-media.s3.auto.amazonaws.com/products/seller/product/a.jpg",
    );
  });
});
