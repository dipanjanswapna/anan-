import { MediaSweepService } from "./media-sweep.service";

/**
 * KI-091 private-bucket split: chat/CMS (visibility "private") objects go to
 * PRIVATE_S3_BUCKET / SUPABASE_PRIVATE_MEDIA_BUCKET when configured and fall
 * back to today's shared public bucket when unset, so the current Render env
 * keeps working unchanged. Public media paths never move.
 */
const SUPABASE_ENV = [
  "SUPABASE_URL",
  "SUPABASE_MEDIA_BUCKET",
  "SUPABASE_PRIVATE_MEDIA_BUCKET",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
] as const;

function configFrom(values: Record<string, string | undefined>) {
  return { get: (key: string) => values[key] } as never;
}

const R2 = {
  AWS_REGION: "auto",
  AWS_S3_BUCKET: "anan-public-media",
  AWS_ACCESS_KEY_ID: "key-id",
  AWS_SECRET_ACCESS_KEY: "secret",
  S3_ENDPOINT_URL: "https://account123.r2.cloudflarestorage.com",
};

describe("MediaSweepService private bucket split (KI-091)", () => {
  const savedEnv = Object.fromEntries(SUPABASE_ENV.map((key) => [key, process.env[key]]));
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    for (const key of SUPABASE_ENV) delete process.env[key];
    fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue(new Response("ok", { status: 200 }));
  });

  afterEach(() => fetchSpy.mockRestore());

  afterAll(() => {
    for (const key of SUPABASE_ENV) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });

  const urls = () => fetchSpy.mock.calls.map((call) => String(call[0]));

  it("routes private puts to PRIVATE_S3_BUCKET and keeps public puts in the public bucket", async () => {
    const driver = new MediaSweepService(null, configFrom({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" }));
    await driver.putObject("chat/user-1/file.jpg", Buffer.from("x"), "image/jpeg", {
      cacheControl: "private, no-store",
      visibility: "private",
    });
    await driver.putObject("products/seller/p/a.jpg", Buffer.from("x"), "image/jpeg");
    expect(urls()[0]).toBe("https://account123.r2.cloudflarestorage.com/anan-private-files/chat/user-1/file.jpg");
    expect(fetchSpy.mock.calls[0][1].headers["Cache-Control"]).toBe("private, no-store");
    expect(urls()[1]).toBe("https://account123.r2.cloudflarestorage.com/anan-public-media/products/seller/p/a.jpg");
  });

  it("falls back to the shared bucket when PRIVATE_S3_BUCKET is unset (current Render env)", async () => {
    const driver = new MediaSweepService(null, configFrom({ ...R2 }));
    await driver.putObject("chat/user-1/file.jpg", Buffer.from("x"), "image/jpeg", { visibility: "private" });
    expect(urls()[0]).toBe("https://account123.r2.cloudflarestorage.com/anan-public-media/chat/user-1/file.jpg");
  });

  it("honours PRIVATE_S3_ENDPOINT_URL over S3_ENDPOINT_URL for private objects only", async () => {
    const driver = new MediaSweepService(
      null,
      configFrom({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files", PRIVATE_S3_ENDPOINT_URL: "https://private456.r2.cloudflarestorage.com/" }),
    );
    await driver.putObject("cms/documents/doc.pdf", Buffer.from("x"), "application/pdf", { visibility: "private" });
    expect(urls()[0]).toBe("https://private456.r2.cloudflarestorage.com/anan-private-files/cms/documents/doc.pdf");
  });

  it("reads a pre-split private object from the public bucket when the private bucket misses", async () => {
    fetchSpy
      .mockResolvedValueOnce(new Response("missing", { status: 404 }))
      .mockResolvedValueOnce(new Response("legacy-bytes", { status: 200 }));
    const driver = new MediaSweepService(null, configFrom({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" }));
    const bytes = await driver.getObject("chat/user-1/old.jpg", { visibility: "private" });
    expect(bytes?.toString()).toBe("legacy-bytes");
    expect(urls()[0]).toContain("/anan-private-files/chat/user-1/old.jpg");
    expect(urls()[1]).toContain("/anan-public-media/chat/user-1/old.jpg");
  });

  it("deletes a private object from both buckets so no public copy survives the split", async () => {
    const driver = new MediaSweepService(null, configFrom({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" }));
    await driver.deleteObject("chat/user-1/file.jpg", { visibility: "private" });
    expect(urls()).toHaveLength(2);
    expect(urls()[0]).toContain("/anan-private-files/chat/user-1/file.jpg");
    expect(urls()[1]).toContain("/anan-public-media/chat/user-1/file.jpg");
  });

  it("deletes a public object from the public bucket only", async () => {
    const driver = new MediaSweepService(null, configFrom({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" }));
    await driver.deleteObject("products/seller/p/a.jpg");
    expect(urls()).toHaveLength(1);
    expect(urls()[0]).toContain("/anan-public-media/products/seller/p/a.jpg");
  });

  it("routes private Supabase objects to SUPABASE_PRIVATE_MEDIA_BUCKET, public ones stay put", async () => {
    process.env.SUPABASE_URL = "https://project.supabase.co";
    process.env.SUPABASE_MEDIA_BUCKET = "anan-public-media";
    process.env.SUPABASE_PRIVATE_MEDIA_BUCKET = "anan-private-files";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
    const driver = new MediaSweepService(null, configFrom({}));
    await driver.putObject("chat/user-1/file.jpg", Buffer.from("x"), "image/jpeg", { visibility: "private" });
    await driver.putObject("products/seller/p/a.jpg", Buffer.from("x"), "image/jpeg");
    expect(urls()[0]).toBe("https://project.supabase.co/storage/v1/object/anan-private-files/chat/user-1/file.jpg");
    expect(urls()[1]).toBe("https://project.supabase.co/storage/v1/object/anan-public-media/products/seller/p/a.jpg");
  });

  it("falls back to the shared Supabase bucket when no private bucket is set", async () => {
    process.env.SUPABASE_URL = "https://project.supabase.co";
    process.env.SUPABASE_MEDIA_BUCKET = "anan-public-media";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
    const driver = new MediaSweepService(null, configFrom({}));
    await driver.putObject("chat/user-1/file.jpg", Buffer.from("x"), "image/jpeg", { visibility: "private" });
    expect(urls()[0]).toBe("https://project.supabase.co/storage/v1/object/anan-public-media/chat/user-1/file.jpg");
  });

  it("refuses unsafe keys on every visibility", async () => {
    const driver = new MediaSweepService(null, configFrom({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" }));
    await expect(driver.putObject("../escape.jpg", Buffer.from("x"), "image/jpeg", { visibility: "private" })).rejects.toThrow();
    await expect(driver.deleteObject("chat/../../escape.jpg", { visibility: "private" })).rejects.toThrow();
    await expect(driver.getObject("../escape.jpg", { visibility: "private" })).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sweep lists both buckets, keeps referenced private objects, deletes each orphan from its own bucket", async () => {
    const old = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
    const listXml = (keys: string[]) =>
      `<ListBucketResult>${keys
        .map((key) => `<Contents><Key>${key}</Key><Size>3</Size><LastModified>${old}</LastModified></Contents>`)
        .join("")}<IsTruncated>false</IsTruncated></ListBucketResult>`;
    fetchSpy.mockImplementation(async (input: unknown, init?: { method?: string }) => {
      const url = String(input);
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      if (url.includes("/anan-private-files")) return new Response(listXml(["chat/user-1/kept.jpg", "chat/user-1/orphan.jpg"]), { status: 200 });
      return new Response(listXml(["products/orphan.jpg"]), { status: 200 });
    });
    const prisma = {
      productImage: { findMany: async () => [] },
      productMediaUpload: { findMany: async () => [], deleteMany: async () => ({ count: 0 }) },
      socialMedia: { findMany: async () => [{ storageKey: "social/approved/x.jpg" }] },
      chatAttachment: { findMany: async () => [{ storageKey: "chat/user-1/kept.jpg" }] },
      cmsMediaAsset: { findMany: async () => [] },
    };
    const driver = new MediaSweepService(prisma as never, configFrom({ ...R2, PRIVATE_S3_BUCKET: "anan-private-files" }));
    const result = await driver.sweep({ apply: true, graceHours: 24 });
    expect(result.scanned).toBe(3);
    expect(result.orphanKeys.sort()).toEqual(["chat/user-1/orphan.jpg", "products/orphan.jpg"]);
    expect(result.deleted).toBe(2);
    const deletes = fetchSpy.mock.calls.filter((call) => call[1]?.method === "DELETE").map((call) => String(call[0]));
    expect(deletes.some((url) => url.includes("/anan-private-files/chat/user-1/orphan.jpg"))).toBe(true);
    expect(deletes.some((url) => url.includes("/anan-public-media/products/orphan.jpg"))).toBe(true);
    expect(deletes.some((url) => url.includes("kept.jpg"))).toBe(false);
  });
});
