import { ConflictException, PayloadTooLargeException } from "@nestjs/common";
import { createWriteStream } from "node:fs";
import { mkdir, rename, unlink } from "node:fs/promises";
import * as path from "node:path";
import type { Readable } from "node:stream";
import { randomUUID } from "node:crypto";

/** Magic-byte check for the declared image type, so a renamed file cannot pass. */
export function matchesImageSignature(buffer: Buffer, contentType: string): boolean {
  if (contentType === "image/jpeg") return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (contentType === "image/png") return buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === "image/webp") return buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
  if (contentType === "image/avif") return buffer.length > 12 && buffer.toString("ascii", 4, 8) === "ftyp" && buffer.toString("ascii", 8, 12).includes("avif");
  return false;
}

/**
 * Stream an image request body straight to disk (KI-076).
 *
 * The body is never held as one buffer: chunks are written to a temporary
 * `.part` file while a byte counter enforces the 10 MB cap. The first 32
 * bytes are kept for the magic-byte check. A failed or
 * oversized upload removes its partial file and never leaves a final object.
 */
export async function streamImageToFile(input: {
  stream: Readable;
  target: string;
  contentType: string;
  maxBytes: number;
  maxHeadBytes?: number;
  /** "any" skips the image magic-byte check and accepts any file type. */
  mode?: "image" | "any";
}): Promise<number> {
  const { stream, target, contentType, maxBytes } = input;
  const anyFile = input.mode === "any";
  const headLimit = Math.max(16, Math.min(input.maxHeadBytes ?? 32, maxBytes));
  const temp = `${target}.part-${randomUUID()}`;
  await mkdir(path.dirname(target), { recursive: true });
  const out = createWriteStream(temp, { flags: "wx" });
  const head = Buffer.alloc(headLimit);
  let headLength = 0;
  let bytes = 0;
  try {
    for await (const raw of stream) {
      const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as Uint8Array);
      bytes += chunk.length;
      if (bytes > maxBytes) throw new PayloadTooLargeException(anyFile ? "The file is larger than the size limit." : "The image is larger than the size limit.");
      if (headLength < headLimit) {
        const take = Math.min(headLimit - headLength, chunk.length);
        chunk.copy(head, headLength, 0, take);
        headLength += take;
      }
      if (!out.write(chunk)) {
        await new Promise<void>((resolve, reject) => {
          const onDrain = () => { out.off("error", onError); resolve(); };
          const onError = (error: Error) => { out.off("drain", onDrain); reject(error); };
          out.once("drain", onDrain);
          out.once("error", onError);
        });
      }
    }
    // A destroyed request (client disconnect) ends the loop without "end".
    // Never accept a partial file as a valid image.
    if (!stream.readableEnded) {
      throw new ConflictException(anyFile ? "The upload ended before the file data was complete." : "The upload ended before the image data was complete.");
    }
    await new Promise<void>((resolve, reject) => {
      out.end((error?: Error | null) => (error ? reject(error) : resolve()));
    });
  } catch (error) {
    out.destroy();
    await unlink(temp).catch(() => undefined);
    throw error;
  }
  if (bytes < 1) {
    await unlink(temp).catch(() => undefined);
    throw new ConflictException(anyFile ? "The uploaded file is empty." : "The uploaded image is empty.");
  }
  if (!anyFile && !matchesImageSignature(head.subarray(0, headLength), contentType)) {
    await unlink(temp).catch(() => undefined);
    throw new ConflictException("That file is not a valid JPEG, PNG, WebP or AVIF image.");
  }
  try {
    await rename(temp, target);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
  return bytes;
}
