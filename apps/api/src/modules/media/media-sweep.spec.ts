import { ConfigService } from "@nestjs/config";
import { MediaSweepService } from "./media-sweep.service";

/**
 * Media object orphan cleanup (KI-060).
 *
 * Uploads are removed from the database when a product image is replaced, a
 * chat attachment is dropped, or a CMS asset is deleted — but the object in
 * the bucket stayed forever. That is a storage bill and, worse, a privacy
 * residue: a "deleted" photo is still downloadable by URL.
 *
 * The sweep reads the bucket and removes only objects that no row references,
 * only after a grace window so an upload that is still in progress is safe,
 * and only when it is told to apply. These tests pin all four rules.
 */

type MediaRow = { storageKey: string | null };

function service(options: {
  objects: Array<{ key: string; sizeBytes: number; lastModified: Date }>;
  rows: Record<string, MediaRow[]>;
  deleteFails?: boolean;
}) {
  const deleted: string[] = [];
  const prisma = {
    productImage: { findMany: jest.fn(async () => options.rows.productImage ?? []) },
    socialMedia: { findMany: jest.fn(async () => options.rows.socialMedia ?? []) },
    chatAttachment: { findMany: jest.fn(async () => options.rows.chatAttachment ?? []) },
    cmsMediaAsset: { findMany: jest.fn(async () => options.rows.cmsMediaAsset ?? []) },
  };
  const config = { get: (key: string) => ({ MEDIA_LOCAL_DIR: "/tmp/media-sweep-test" })[key] } as unknown as ConfigService;
  const sweeper = new MediaSweepService(prisma as never, config);
  jest.spyOn(sweeper, "listObjects").mockResolvedValue(options.objects);
  jest.spyOn(sweeper, "deleteObject").mockImplementation(async (key: string) => {
    if (options.deleteFails) throw new Error("storage said no");
    deleted.push(key);
  });
  return { sweeper, deleted };
}

const NOW = new Date("2026-12-14T12:00:00Z");
const old = new Date(NOW.getTime() - 48 * 60 * 60 * 1000);
const fresh = new Date(NOW.getTime() - 60 * 60 * 1000);

describe("media orphan sweep", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("never deletes an object a database row still points at", async () => {
    const { sweeper, deleted } = service({
      objects: [
        { key: "products/a.jpg", sizeBytes: 100, lastModified: old },
        { key: "chat/b.jpg", sizeBytes: 100, lastModified: old },
      ],
      rows: {
        productImage: [{ storageKey: "products/a.jpg" }],
        chatAttachment: [{ storageKey: "chat/b.jpg" }],
      },
    });

    const result = await sweeper.sweep({ apply: true });

    expect(deleted).toEqual([]);
    expect(result).toMatchObject({ scanned: 2, orphans: 0, deleted: 0, dryRun: false });
  });

  it("keeps a fresh unreferenced object, because its upload may still be in progress", async () => {
    const { sweeper, deleted } = service({
      objects: [{ key: "products/new.jpg", sizeBytes: 100, lastModified: fresh }],
      rows: {},
    });

    const result = await sweeper.sweep({ apply: true });

    expect(deleted).toEqual([]);
    expect(result).toMatchObject({ scanned: 1, orphans: 0 });
  });

  it("deletes an old unreferenced object once, and a storage error does not stop the run", async () => {
    const { sweeper, deleted } = service({
      objects: [
        { key: "products/orphan-1.jpg", sizeBytes: 100, lastModified: old },
        { key: "products/orphan-2.jpg", sizeBytes: 100, lastModified: old },
      ],
      rows: { productImage: [{ storageKey: null }] },
    });

    const result = await sweeper.sweep({ apply: true });

    expect(deleted.sort()).toEqual(["products/orphan-1.jpg", "products/orphan-2.jpg"]);
    expect(result).toMatchObject({ orphans: 2, deleted: 2, failed: 0 });
  });

  it("counts a failed delete without throwing the sweep away", async () => {
    const { sweeper } = service({
      objects: [
        { key: "products/orphan-1.jpg", sizeBytes: 100, lastModified: old },
        { key: "products/orphan-2.jpg", sizeBytes: 100, lastModified: old },
      ],
      rows: {},
      deleteFails: true,
    });

    const result = await sweeper.sweep({ apply: true });

    expect(result).toMatchObject({ orphans: 2, deleted: 0, failed: 2 });
  });

  it("is a dry run by default: it reports the orphans and deletes nothing", async () => {
    const { sweeper, deleted } = service({
      objects: [{ key: "products/orphan.jpg", sizeBytes: 100, lastModified: old }],
      rows: {},
    });

    const result = await sweeper.sweep();

    expect(deleted).toEqual([]);
    expect(result).toMatchObject({ orphans: 1, deleted: 0, dryRun: true });
    expect(result.orphanKeys).toEqual(["products/orphan.jpg"]);
  });

  it("refuses a key that could escape the media prefix", async () => {
    // The real deleteObject, not a stub: the key check must run before any
    // storage call or file unlink.
    const config = { get: (key: string) => ({ MEDIA_LOCAL_DIR: "/tmp/media-sweep-test" })[key] } as unknown as ConfigService;
    const sweeper = new MediaSweepService({} as never, config);

    await expect(sweeper.deleteObject("../etc/passwd")).rejects.toThrow();
    await expect(sweeper.deleteObject("/etc/passwd")).rejects.toThrow();
    await expect(sweeper.deleteObject("a/../../b.jpg")).rejects.toThrow();
  });
});
