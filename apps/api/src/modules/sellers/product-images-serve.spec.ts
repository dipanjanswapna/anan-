import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { ProductImagesController } from "./product-images.controller";

/**
 * Regression: the default local media root is `<cwd>/.media`. Express/send
 * refuses dot-segment paths unless `dotfiles: "allow"` is passed, so every
 * locally stored product image answered 500 while the file existed.
 */
describe("serveLocalMedia", () => {
  const previous = process.env.MEDIA_LOCAL_DIR;
  let root: string;

  beforeAll(() => {
    root = path.join(mkdtempSync(path.join(tmpdir(), "anan-media-")), ".media");
    mkdirSync(path.join(root, "products", "staging", "tok"), { recursive: true });
    writeFileSync(path.join(root, "products", "staging", "tok", "img.jpg"), "JPEGDATA");
    process.env.MEDIA_LOCAL_DIR = root;
  });

  afterAll(() => {
    if (previous === undefined) delete process.env.MEDIA_LOCAL_DIR;
    else process.env.MEDIA_LOCAL_DIR = previous;
  });

  function mockResponse() {
    const res: Record<string, unknown> = {
      headersSent: false,
      setHeader: jest.fn(),
      status: jest.fn(() => res),
      json: jest.fn(() => res),
      sendFile: jest.fn(),
    };
    return res;
  }

  it("serves a public key from a dot-segment root with dotfiles allowed", () => {
    const controller = new ProductImagesController({} as never);
    const res = mockResponse();
    controller.serveLocalMedia(
      { path: "/api/v1/media/products/staging/tok/img.jpg" } as never,
      res as never,
    );
    expect(res.sendFile).toHaveBeenCalledWith(
      path.join(root, "products", "staging", "tok", "img.jpg"),
      { dotfiles: "allow" },
      expect.any(Function),
    );
  });

  it("still refuses a private key with 404", () => {
    const controller = new ProductImagesController({} as never);
    const res = mockResponse();
    controller.serveLocalMedia({ path: "/api/v1/media/chat/secret.jpg" } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.sendFile).not.toHaveBeenCalled();
  });
});
