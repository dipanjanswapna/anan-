import { ConfigService } from "@nestjs/config";
import { ConflictException, ServiceUnavailableException } from "@nestjs/common";
import { ProductImagesService } from "./product-images.service";

/**
 * R2/S3-compatible endpoint regression: the signed upload URL and the HEAD
 * verification must use the configured endpoint host and path-style bucket
 * path. Before this fix the service always built bucket.s3.<region>.amazonaws.com,
 * so product uploads failed when R2 was configured.
 */
describe("ProductImagesService signed uploads on an S3-compatible endpoint", () => {
  const values: Record<string, string> = {
    AWS_REGION: "auto",
    AWS_S3_BUCKET: "anan-media",
    AWS_ACCESS_KEY_ID: "test-access-key",
    AWS_SECRET_ACCESS_KEY: "test-secret-key",
    S3_ENDPOINT_URL: "https://account123.r2.cloudflarestorage.com/",
    MEDIA_PUBLIC_BASE_URL: "https://media.anan.test/",
  };
  const config = {
    get: (key: string, fallback?: string) => values[key] ?? fallback,
  } as unknown as ConfigService;

  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function service() {
    return new ProductImagesService({} as any, config);
  }

  it("builds a path-style signed upload URL and public URL on the R2 endpoint", () => {
    const result = (service() as any).createUploadUrl("products/s1/p1/a.jpg", "image/jpeg");
    expect(result.uploadUrl).toMatch(
      /^https:\/\/account123\.r2\.cloudflarestorage\.com\/anan-media\/products\/s1\/p1\/a\.jpg\?/,
    );
    expect(result.uploadUrl).toContain("X-Amz-Algorithm=AWS4-HMAC-SHA256");
    expect(result.uploadUrl).toContain("X-Amz-Signature=");
    expect(result.uploadUrl).not.toContain("amazonaws.com");
    expect(result.publicUrl).toBe("https://media.anan.test/products/s1/p1/a.jpg");
  });

  it("HEAD-verifies the object on the R2 endpoint path and checks type and size", async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: { "content-type": "image/jpeg", "content-length": "5" },
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    await (service() as any).verifyUploadedObject("products/s1/p1/a.jpg", "image/jpeg", 5);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://account123.r2.cloudflarestorage.com/anan-media/products/s1/p1/a.jpg",
    );
    expect(init.method).toBe("HEAD");
    expect(String((init.headers as Record<string, string>).Authorization)).toMatch(
      /^AWS4-HMAC-SHA256 Credential=test-access-key\//,
    );
  });

  it("refuses when the stored object type does not match the upload request", async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: { "content-type": "image/png", "content-length": "5" },
      }),
    ) as unknown as typeof fetch;

    await expect(
      (service() as any).verifyUploadedObject("products/s1/p1/a.jpg", "image/jpeg", 5),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("refuses an invalid S3_ENDPOINT_URL instead of signing against AWS", () => {
    values.S3_ENDPOINT_URL = "not-a-url";
    try {
      expect(() => (service() as any).createUploadUrl("products/s1/p1/a.jpg", "image/jpeg")).toThrow(
        ServiceUnavailableException,
      );
    } finally {
      values.S3_ENDPOINT_URL = "https://account123.r2.cloudflarestorage.com/";
    }
  });
});
