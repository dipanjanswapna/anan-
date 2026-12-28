import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { CmsMediaStorageService } from "./cms-media-storage.service";

/** Storage-driver env that would flip putObject off local disk. */
const DRIVER_ENV = [
  "AWS_S3_BUCKET",
  "AWS_REGION",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "SUPABASE_URL",
  "SUPABASE_MEDIA_BUCKET",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
] as const;

function dataUrl(contentType: string, content: Buffer | string): string {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  return `data:${contentType};base64,${buffer.toString("base64")}`;
}

describe("CmsMediaStorageService any-format uploads", () => {
  let dir: string;
  let storage: CmsMediaStorageService;
  const savedEnv = Object.fromEntries(DRIVER_ENV.map((key) => [key, process.env[key]]));

  beforeEach(async () => {
    // Local driver: no S3/R2 or Supabase config may leak in from the shell.
    for (const key of DRIVER_ENV) delete process.env[key];
    dir = await mkdtemp(path.join(tmpdir(), "anan-cms-media-"));
    storage = new CmsMediaStorageService({
      get: (key: string) => (key === "MEDIA_LOCAL_DIR" ? dir : undefined),
    } as never);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  afterAll(() => {
    for (const key of DRIVER_ENV) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });

  it("stores PDF, text, CSV, ZIP and Office files as documents", async () => {
    const cases: Array<[string, string, string, string]> = [
      ["application/pdf", "%PDF-1.4 test", "report.pdf", "pdf"],
      ["text/plain", "hello world", "notes.txt", "txt"],
      ["text/csv", "a,b\n1,2\n", "sheet.csv", "csv"],
      ["application/zip", "PK\u0003\u0004 zipdata", "bundle.zip", "zip"],
      ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx-bytes", "letter.docx", "docx"],
      ["audio/mpeg", "ID3 audio", "track.mp3", "mp3"],
    ];
    for (const [contentType, body, fileName, ext] of cases) {
      const saved = await storage.save({ fileName, dataUrl: dataUrl(contentType, body) });
      expect(saved.kind).toBe("DOCUMENT");
      expect(saved.contentType).toBe(contentType);
      expect(saved.storageKey).toMatch(new RegExp(`^cms/documents/[0-9a-f-]+\\.${ext}$`));
      const read = await storage.read(saved.storageKey);
      expect(read?.toString("utf8")).toBe(body);
    }
  });

  it("stores GIF and SVG images and sanitizes SVG script", async () => {
    const gif = await storage.save({ fileName: "anim.gif", dataUrl: dataUrl("image/gif", "GIF89a data") });
    expect(gif.kind).toBe("IMAGE");
    expect(gif.storageKey).toMatch(/^cms\/images\/[0-9a-f-]+\.gif$/);

    const svg = await storage.save({
      fileName: "icon.svg",
      dataUrl: dataUrl("image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="1"/></svg>'),
    });
    expect(svg.kind).toBe("IMAGE");
    const content = (await storage.read(svg.storageKey))?.toString("utf8") ?? "";
    expect(content).not.toMatch(/<script/i);
    expect(content).toContain("<rect");
  });

  it("still rejects a fake image and a fake PDF", async () => {
    await expect(
      storage.save({ fileName: "fake.png", dataUrl: dataUrl("image/png", "not a png") }),
    ).rejects.toThrow(/does not match/i);
    await expect(
      storage.save({ fileName: "fake.pdf", dataUrl: dataUrl("application/pdf", "not a pdf") }),
    ).rejects.toThrow(/does not match/i);
  });
});

describe("CmsMediaStorageService object-storage driver (KI-091)", () => {
  it("writes via putObject (not local disk), reads via getObject, removes via deleteObject, and mints no public URL", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "anan-cms-media-remote-"));
    try {
      const objects = new Map<string, Buffer>();
      const driver = {
        putObject: jest.fn(async (key: string, body: Buffer) => {
          objects.set(key, body);
        }),
        getObject: jest.fn(async (key: string) => objects.get(key) ?? null),
        deleteObject: jest.fn(async (key: string) => {
          objects.delete(key);
        }),
      };
      const storage = new CmsMediaStorageService(
        { get: (key: string) => (key === "MEDIA_LOCAL_DIR" ? dir : undefined) } as never,
        driver as never,
      );

      const saved = await storage.save({ fileName: "notes.txt", dataUrl: dataUrl("text/plain", "durable cms bytes") });

      expect(driver.putObject).toHaveBeenCalledTimes(1);
      const [key, body, contentType, options] = driver.putObject.mock.calls[0] as unknown as [
        string,
        Buffer,
        string,
        { cacheControl?: string },
      ];
      expect(key).toBe(saved.storageKey);
      expect(key).toMatch(/^cms\/documents\/[0-9a-f-]+\.txt$/);
      expect(body.toString("utf8")).toBe("durable cms bytes");
      expect(contentType).toBe("text/plain");
      // Unapproved CMS media must not carry the public immutable policy.
      expect(options).toEqual({ cacheControl: "private, no-store", visibility: "private" });
      // Nothing landed on local disk, and no public URL is exposed: the
      // caller serves /api/cms/media/<id> only after approval.
      expect(await readdir(dir)).toEqual([]);
      expect(saved.storageKey).not.toMatch(/^https?:\/\//);
      expect(saved).not.toHaveProperty("url");

      expect((await storage.read(saved.storageKey))?.toString("utf8")).toBe("durable cms bytes");
      expect(driver.getObject).toHaveBeenCalledWith(saved.storageKey, { visibility: "private" });

      await storage.remove(saved.storageKey);
      expect(driver.deleteObject).toHaveBeenCalledWith(saved.storageKey, { visibility: "private" });
      expect(await storage.read(saved.storageKey)).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("local mode round-trips through the local driver and remove deletes the file", async () => {
    const savedEnv = Object.fromEntries(DRIVER_ENV.map((key) => [key, process.env[key]]));
    for (const key of DRIVER_ENV) delete process.env[key];
    const dir = await mkdtemp(path.join(tmpdir(), "anan-cms-media-local-"));
    try {
      const storage = new CmsMediaStorageService({
        get: (key: string) => (key === "MEDIA_LOCAL_DIR" ? dir : undefined),
      } as never);
      const saved = await storage.save({ fileName: "a.txt", dataUrl: dataUrl("text/plain", "local bytes") });
      expect((await storage.read(saved.storageKey))?.toString("utf8")).toBe("local bytes");
      await storage.remove(saved.storageKey);
      expect(await storage.read(saved.storageKey)).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
      for (const key of DRIVER_ENV) {
        if (savedEnv[key] === undefined) delete process.env[key];
        else process.env[key] = savedEnv[key];
      }
    }
  });
});
