import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const apiRoot = fileURLToPath(new URL("../app/api", import.meta.url));

/**
 * Routes that forward request or response bodies as a stream.
 * A fixed timeout would cut off an in-progress upload or live response.
 */
const STREAMING_ALLOWLIST = new Set([
  "admin/chat/[...path]",
  "admin/product-media/direct/stream",
  "admin/products/[id]/images/direct/stream",
  "chat/[...path]",
  "cms/media/[id]",
  "media/[...path]",
  "media/assets",
  "media/assets/[...path]",
  "seller/product-media/direct/stream",
  "seller/products/[productId]/images/direct/stream",
  "seller/store/upload",
  "social/media/[id]",
]);

function listRouteFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...listRouteFiles(full));
    else if (entry === "route.ts") files.push(full);
  }
  return files;
}

describe("API proxy route timeouts", () => {
  const routes = listRouteFiles(apiRoot);

  it("finds the API route files", () => {
    expect(routes.length).toBeGreaterThan(100);
  });

  it("lists only streaming routes that exist", () => {
    const routeKeys = new Set(
      routes.map((file) =>
        path.relative(apiRoot, file).replaceAll(path.sep, "/").replace(/\/?route\.ts$/, ""),
      ),
    );
    for (const key of STREAMING_ALLOWLIST) expect(routeKeys.has(key), key).toBe(true);
  });

  it("gives every non-streaming proxy fetch a timeout", () => {
    const missing: string[] = [];
    for (const file of routes) {
      const key = path
        .relative(apiRoot, file)
        .replaceAll(path.sep, "/")
        .replace(/\/?route\.ts$/, "");
      if (STREAMING_ALLOWLIST.has(key)) continue;
      const source = readFileSync(file, "utf8");
      if (!/(?<![\w.])fetch\(/.test(source)) continue;
      const hasTimeout =
        source.includes("proxyFetch(") ||
        source.includes("AbortSignal") ||
        source.includes("AbortController") ||
        source.includes("setTimeout");
      if (!hasTimeout) missing.push(key);
    }
    expect(missing).toEqual([]);
  });
});
