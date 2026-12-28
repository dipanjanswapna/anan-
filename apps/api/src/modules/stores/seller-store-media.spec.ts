import { ConflictException } from "@nestjs/common";
import { SellerStoreService } from "./seller-store.service";

/**
 * Seller store logo/banner uploads used to reject every non-local storage
 * driver with 503. R2, S3 and Supabase Storage must accept the same validated
 * base64 upload and put the bytes through the shared media storage service.
 */
describe("SellerStoreService.uploadMedia with object storage", () => {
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
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const dataUrl = `data:image/png;base64,${png.toString("base64")}`;

  beforeEach(() => {
    process.env.AWS_S3_BUCKET = "anan-media";
    process.env.AWS_REGION = "auto";
    process.env.AWS_ACCESS_KEY_ID = "test-access-key";
    process.env.AWS_SECRET_ACCESS_KEY = "test-secret-key";
    process.env.S3_ENDPOINT_URL = "https://account123.r2.cloudflarestorage.com";
    process.env.MEDIA_PUBLIC_BASE_URL = "https://media.anan.test";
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

  function setup() {
    const putObject = jest.fn().mockResolvedValue(undefined);
    const service = new SellerStoreService(
      {
        $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            $executeRaw: async () => 1,
            customerSession: {
              findFirst: async () => ({ userId: "seller-user-1", user: { role: "SELLER", isActive: true } }),
            },
          }),
      } as any,
      { seller: async () => ({ id: "seller_1", sessionId: "sess-seller" }) } as any,
      {} as any,
      { putObject } as any,
    );
    return { service, putObject };
  }

  it("stores a valid PNG logo through object storage and returns its public URL", async () => {
    const { service, putObject } = setup();

    const result = await service.uploadMedia(undefined, {
      kind: "logo",
      contentType: "image/png",
      dataBase64: dataUrl,
    });

    expect(putObject).toHaveBeenCalledTimes(1);
    const [storageKey, body, contentType] = putObject.mock.calls[0] as [string, Buffer, string];
    expect(storageKey).toMatch(/^stores\/seller_1\/logo-[0-9a-f-]+\.png$/);
    expect(body.equals(png)).toBe(true);
    expect(contentType).toBe("image/png");
    expect(result).toEqual({
      url: `https://media.anan.test/${storageKey}`,
      kind: "logo",
    });
  });

  it("refuses bytes that are not a real PNG before touching storage", async () => {
    const { service, putObject } = setup();

    await expect(
      service.uploadMedia(undefined, {
        kind: "banner",
        contentType: "image/png",
        dataBase64: `data:image/png;base64,${Buffer.from("not an image").toString("base64")}`,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(putObject).not.toHaveBeenCalled();
  });
});
