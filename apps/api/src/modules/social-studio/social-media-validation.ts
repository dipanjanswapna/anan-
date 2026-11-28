export function hasValidMediaSignature(mediaType: "IMAGE" | "VIDEO", contentType: string, bytes: Uint8Array): boolean {
  if (contentType === "image/jpeg") return mediaType === "IMAGE" && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") return mediaType === "IMAGE" && bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  if (contentType === "image/webp") return mediaType === "IMAGE" && bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  if (contentType === "video/mp4") return mediaType === "VIDEO" && bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(4, 8)) === "ftyp";
  if (contentType === "video/webm") return mediaType === "VIDEO" && bytes.length >= 4 &&
    bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  return false;
}
