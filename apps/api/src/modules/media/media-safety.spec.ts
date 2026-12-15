import { decodeBase64Image, imageSignatureMatches, validateDecodedImage } from "./media-safety";

describe("media safety", () => {
  it("decodes a base64 image payload", () => {
    const buffer = decodeBase64Image(Buffer.from("hello").toString("base64"));
    expect(buffer?.toString()).toBe("hello");
  });

  it("rejects a renamed non-image", () => {
    const buffer = Buffer.from("not an image");
    expect(imageSignatureMatches(buffer, "image/png")).toBe(false);
    expect(validateDecodedImage(buffer, "image/png")).toBe(false);
  });

  it("accepts a valid PNG signature", () => {
    const buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    expect(validateDecodedImage(buffer, "image/png")).toBe(true);
  });
});
