import {
  contentTypeForExtension,
  extensionForUpload,
  isActiveContentType,
  normalizeContentType,
  safeFileExtension,
} from "./media-file-types";

describe("media-file-types", () => {
  it("normalizes content types and strips parameters", () => {
    expect(normalizeContentType("Image/PNG; charset=binary")).toBe("image/png");
    expect(normalizeContentType(" application/pdf ")).toBe("application/pdf");
    expect(normalizeContentType("")).toBe("application/octet-stream");
    expect(normalizeContentType("not a type")).toBe("application/octet-stream");
  });

  it("maps common file types and falls back to the file name", () => {
    expect(extensionForUpload("application/pdf", "report.bin")).toBe("pdf");
    expect(extensionForUpload("video/mp4", "clip.bin")).toBe("mp4");
    expect(extensionForUpload("application/octet-stream", "archive.tar.gz")).toBe("gz");
    expect(extensionForUpload("application/x-unknown", "sheet.xlsx")).toBe("xlsx");
    expect(extensionForUpload("application/x-unknown", "no-extension")).toBe("bin");
    expect(extensionForUpload("application/x-unknown", "../../evil file")).toBe("bin");
  });

  it("rejects unsafe file name extensions", () => {
    expect(safeFileExtension("photo.JPG")).toBe("jpg");
    expect(safeFileExtension("weird.na me")).toBeNull();
    expect(safeFileExtension("noext")).toBeNull();
  });

  it("returns a content type for stored extensions", () => {
    expect(contentTypeForExtension("pdf")).toBe("application/pdf");
    expect(contentTypeForExtension("PNG")).toBe("image/png");
    expect(contentTypeForExtension("mp3")).toBe("audio/mpeg");
    expect(contentTypeForExtension("bin")).toBe("application/octet-stream");
  });

  it("flags active content that must download instead of opening inline", () => {
    expect(isActiveContentType("text/html")).toBe(true);
    expect(isActiveContentType("image/svg+xml")).toBe(true);
    expect(isActiveContentType("application/xhtml+xml")).toBe(true);
    expect(isActiveContentType("text/javascript")).toBe(true);
    expect(isActiveContentType("application/pdf")).toBe(false);
    expect(isActiveContentType("image/png")).toBe(false);
    expect(isActiveContentType("video/mp4")).toBe(false);
  });
});
