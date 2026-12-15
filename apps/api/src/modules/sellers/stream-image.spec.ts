import { PassThrough } from "node:stream";
import { readFile } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { ConflictException, PayloadTooLargeException } from "@nestjs/common";
import { matchesImageSignature, streamImageToFile } from "./stream-image";

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function streamOf(chunks: Buffer[]): PassThrough {
  const stream = new PassThrough();
  for (const chunk of chunks) stream.write(chunk);
  stream.end();
  return stream;
}

function tempTarget(): string {
  return path.join(os.tmpdir(), `stream-image-test-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
}

describe("matchesImageSignature", () => {
  it("accepts a PNG header for image/png", () => {
    expect(matchesImageSignature(Buffer.concat([PNG_HEADER, Buffer.from([1, 2, 3])]), "image/png")).toBe(true);
  });

  it("rejects a PNG header for image/jpeg", () => {
    expect(matchesImageSignature(PNG_HEADER, "image/jpeg")).toBe(false);
  });

  it("rejects a non-image buffer", () => {
    expect(matchesImageSignature(Buffer.from("hello world"), "image/png")).toBe(false);
  });

  it("rejects an empty buffer", () => {
    expect(matchesImageSignature(Buffer.alloc(0), "image/png")).toBe(false);
  });
});

describe("streamImageToFile", () => {
  it("streams a PNG to the target and returns the byte count", async () => {
    const bytes = Buffer.concat([PNG_HEADER, Buffer.from([1, 2, 3])]);
    const target = tempTarget();
    const count = await streamImageToFile({
      stream: streamOf([PNG_HEADER, Buffer.from([1, 2, 3])]),
      target,
      contentType: "image/png",
      maxBytes: bytes.length,
    });
    expect(count).toBe(bytes.length);
    const written = await readFile(target);
    expect(written.equals(bytes)).toBe(true);
  });

  it("rejects a body larger than maxBytes", async () => {
    const target = tempTarget();
    await expect(
      streamImageToFile({
        stream: streamOf([Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5])]),
        target,
        contentType: "image/jpeg",
        maxBytes: 4,
      }),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
  });

  it("rejects a stream that is not an image for the given content type", async () => {
    const target = tempTarget();
    await expect(
      streamImageToFile({
        stream: streamOf([Buffer.from("hello")]),
        target,
        contentType: "image/png",
        maxBytes: 20,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("rejects a stream that is destroyed before the image data ends", async () => {
    const target = tempTarget();
    const stream = new PassThrough();
    stream.write(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    stream.destroy();
    await expect(
      streamImageToFile({
        stream,
        target,
        contentType: "image/png",
        maxBytes: 20,
      }),
    ).rejects.toThrow();
  });

  it("rejects an empty stream", async () => {
    const target = tempTarget();
    await expect(
      streamImageToFile({
        stream: streamOf([]),
        target,
        contentType: "image/png",
        maxBytes: 20,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
