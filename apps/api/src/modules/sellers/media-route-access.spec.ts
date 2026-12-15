import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import type { Request, Response } from "express";
import { ProductImagesController } from "./product-images.controller";

/**
 * Route-level proof for KI-061: the open local-media route must not serve a
 * private key. Chat attachments and quarantined uploads are readable only
 * through the route that checks the reader.
 */

function fakeResponse() {
  const headers: Record<string, string> = {};
  const result = { status: 0, json: undefined as unknown, headers };
  const res = {
    setHeader: (name: string, value: string) => {
      headers[name.toLowerCase()] = value;
    },
    status: (code: number) => {
      result.status = code;
      return res;
    },
    json: (body: unknown) => {
      result.json = body;
    },
    sendFile: (target: string) => {
      result.status = 200;
      headers["file"] = target;
    },
  };
  return { res: res as unknown as Response, result };
}

describe("GET /media/* (local driver)", () => {
  let root: string;
  let controller: ProductImagesController;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), "media-access-"));
    process.env.MEDIA_LOCAL_DIR = root;
    mkdirSync(path.join(root, "chat", "user-1"), { recursive: true });
    mkdirSync(path.join(root, "products", "seller-1", "product-1"), { recursive: true });
    writeFileSync(path.join(root, "chat", "user-1", "a.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
    writeFileSync(path.join(root, "products", "seller-1", "product-1", "b.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
    controller = new ProductImagesController({} as never);
  });

  afterAll(() => {
    delete process.env.MEDIA_LOCAL_DIR;
    rmSync(root, { recursive: true, force: true });
  });

  function call(storageKey: string) {
    const { res, result } = fakeResponse();
    controller.serveLocalMedia(
      { path: `/api/v1/media/${storageKey}` } as unknown as Request,
      res,
    );
    return result;
  }

  it("answers a chat attachment key with 404 and no store", () => {
    const result = call("chat/user-1/a.jpg");
    expect(result.status).toBe(404);
    expect(result.headers["cache-control"]).toBe("private, no-store");
    expect(result.headers["file"]).toBeUndefined();
  });

  it("serves a product photo with the immutable public cache", () => {
    const result = call("products/seller-1/product-1/b.jpg");
    expect(result.status).toBe(200);
    expect(result.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  it("answers an escaping key with 404", () => {
    const result = call("products/../../../etc/passwd");
    expect(result.status).toBe(404);
  });
});
