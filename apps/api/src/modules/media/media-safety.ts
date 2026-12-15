/**
 * Safe decoded-content checks for uploaded product media.
 *
 * Metadata and size checks alone do not prove that a file is an image. This
 * module checks the decoded bytes of the upload against the declared content
 * type before the bytes reach storage or the database.
 */

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

export function decodeBase64Image(value: string): Buffer | null {
  const base64 = value.includes(",") ? value.slice(value.indexOf(",") + 1) : value;
  try {
    const buffer = Buffer.from(base64, "base64");
    if (!buffer.length) return null;
    return buffer;
  } catch {
    return null;
  }
}

export function imageSignatureMatches(buffer: Buffer, contentType: string): boolean {
  if (contentType === "image/jpeg") {
    return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (contentType === "image/png") {
    return (
      buffer.length > 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    );
  }
  if (contentType === "image/webp") {
    return buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
  }
  if (contentType === "image/avif") {
    return buffer.length > 12 && buffer.toString("ascii", 4, 8) === "ftyp" && buffer.toString("ascii", 8, 12).includes("avif");
  }
  return false;
}

export function validateDecodedImage(buffer: Buffer, contentType: string, maxBytes = MAX_IMAGE_BYTES): boolean {
  return (
    ALLOWED_IMAGE_TYPES.has(contentType) &&
    buffer.length > 0 &&
    buffer.length <= maxBytes &&
    imageSignatureMatches(buffer, contentType)
  );
}
