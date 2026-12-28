import { SocialMediaStorageService } from "./social-media-storage.service";

/**
 * KI-091: social quarantine uploads belong in the private bucket
 * (PRIVATE_S3_BUCKET, falling back to the shared bucket when unset) and the
 * API must accept R2 presigned preview URLs from the configured endpoint
 * host while still refusing any other host or a different object key.
 */
const TOKEN = `Bearer ${"t".repeat(48)}`;
const QUARANTINE_KEY = "social/quarantine/creator-1/123e4567-e89b-12d3-a456-426614174000.jpg";

function makeService(values: Record<string, string | undefined>) {
  const tx = {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => ({ userId: "user-1" })) },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1", user: { role: "CUSTOMER" } })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    creatorProfile: { findUnique: jest.fn(async () => ({ id: "creator-1" })) },
  };
  const config = { get: jest.fn((key: string) => values[key]) };
  return new SocialMediaStorageService(prisma as never, config as never);
}

const R2 = {
  AWS_REGION: "auto",
  AWS_S3_BUCKET: "anan-public-media",
  AWS_ACCESS_KEY_ID: "key-id",
  AWS_SECRET_ACCESS_KEY: "secret",
  S3_ENDPOINT_URL: "https://account123.r2.cloudflarestorage.com",
  SOCIAL_MEDIA_WORKER_URL: "https://worker.example.test",
  SOCIAL_MEDIA_WORKER_TOKEN: "worker-token",
};

describe("SocialMediaStorageService private bucket + R2 preview (KI-091)", () => {
  let fetchSpy: jest.SpyInstance;
  afterEach(() => fetchSpy?.mockRestore());

  it("signs quarantine uploads into PRIVATE_S3_BUCKET when set", async () => {
    const service = makeService({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" });
    const result = await service.prepare(TOKEN, { mediaType: "IMAGE", contentType: "image/jpeg", sizeBytes: 100 });
    expect(result.mode).toBe("S3");
    if (result.mode === "S3") {
      expect(result.uploadUrl).toContain(
        "https://account123.r2.cloudflarestorage.com/anan-private-files/social/quarantine/creator-1/",
      );
    }
  });

  it("falls back to the shared bucket when PRIVATE_S3_BUCKET is unset", async () => {
    const service = makeService({ ...R2 });
    const result = await service.prepare(TOKEN, { mediaType: "IMAGE", contentType: "image/jpeg", sizeBytes: 100 });
    expect(result.mode).toBe("S3");
    if (result.mode === "S3") {
      expect(result.uploadUrl).toContain(
        "https://account123.r2.cloudflarestorage.com/anan-public-media/social/quarantine/creator-1/",
      );
    }
  });

  it("accepts an R2 presigned preview URL from the configured endpoint host for the same key", async () => {
    const previewUrl = `https://account123.r2.cloudflarestorage.com/anan-private-files/${QUARANTINE_KEY}?X-Amz-Signature=abc`;
    fetchSpy = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ previewUrl, expiresInSeconds: 60 }), { status: 200 }));
    const service = makeService({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" });
    await expect(service.createQuarantinePreviewUrl(QUARANTINE_KEY)).resolves.toBe(previewUrl);
  });

  it("still accepts an AWS presigned preview URL when no endpoint is configured", async () => {
    const previewUrl = `https://anan-public-media.s3.ap-south-1.amazonaws.com/${QUARANTINE_KEY}?X-Amz-Signature=abc`;
    fetchSpy = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ previewUrl, expiresInSeconds: 60 }), { status: 200 }));
    const { S3_ENDPOINT_URL: _ignored, ...aws } = R2;
    const service = makeService({ ...aws, AWS_REGION: "ap-south-1" });
    await expect(service.createQuarantinePreviewUrl(QUARANTINE_KEY)).resolves.toBe(previewUrl);
  });

  it("refuses a preview URL from an unconfigured host", async () => {
    const previewUrl = `https://evil.example.test/anan-private-files/${QUARANTINE_KEY}?X-Amz-Signature=abc`;
    fetchSpy = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ previewUrl, expiresInSeconds: 60 }), { status: 200 }));
    const service = makeService({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" });
    await expect(service.createQuarantinePreviewUrl(QUARANTINE_KEY)).rejects.toThrow("invalid preview URL");
  });

  it("refuses a preview URL for a different object key on the right host", async () => {
    const previewUrl =
      "https://account123.r2.cloudflarestorage.com/anan-private-files/social/quarantine/creator-2/123e4567-e89b-12d3-a456-426614174000.jpg?X-Amz-Signature=abc";
    fetchSpy = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ previewUrl, expiresInSeconds: 60 }), { status: 200 }));
    const service = makeService({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" });
    await expect(service.createQuarantinePreviewUrl(QUARANTINE_KEY)).rejects.toThrow("invalid preview URL");
  });
});
