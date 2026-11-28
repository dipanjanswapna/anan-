import { hasValidMediaSignature } from "./social-media-validation";

describe("hasValidMediaSignature", () => {
  it("accepts JPEG, PNG and WebP signatures only as images", () => {
    expect(hasValidMediaSignature("IMAGE", "image/jpeg", Uint8Array.from([0xff, 0xd8, 0xff, 0x00]))).toBe(true);
    expect(hasValidMediaSignature("IMAGE", "image/png", Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(hasValidMediaSignature("IMAGE", "image/webp", Uint8Array.from([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]))).toBe(true);
    expect(hasValidMediaSignature("VIDEO", "image/jpeg", Uint8Array.from([0xff, 0xd8, 0xff]))).toBe(false);
  });

  it("accepts MP4 and WebM signatures only as videos", () => {
    expect(hasValidMediaSignature("VIDEO", "video/mp4", Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0]))).toBe(true);
    expect(hasValidMediaSignature("VIDEO", "video/webm", Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3]))).toBe(true);
    expect(hasValidMediaSignature("IMAGE", "video/webm", Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3]))).toBe(false);
  });

  it("rejects unknown, truncated and spoofed signatures", () => {
    expect(hasValidMediaSignature("IMAGE", "image/png", new Uint8Array([1, 2, 3]))).toBe(false);
    expect(hasValidMediaSignature("IMAGE", "image/gif", new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBe(false);
    expect(hasValidMediaSignature("VIDEO", "video/mp4", new Uint8Array(12))).toBe(false);
  });
});
