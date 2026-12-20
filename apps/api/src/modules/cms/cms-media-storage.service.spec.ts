import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { CmsMediaStorageService } from "./cms-media-storage.service";

function dataUrl(contentType: string, content: Buffer | string): string {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  return `data:${contentType};base64,${buffer.toString("base64")}`;
}

describe("CmsMediaStorageService any-format uploads", () => {
  let dir: string;
  let storage: CmsMediaStorageService;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "anan-cms-media-"));
    storage = new CmsMediaStorageService({ get: () => dir } as never);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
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
