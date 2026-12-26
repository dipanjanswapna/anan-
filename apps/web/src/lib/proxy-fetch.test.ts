import { afterEach, describe, expect, it, vi } from "vitest";
import { PROXY_FETCH_TIMEOUT_MS, proxyFetch } from "./proxy-fetch";

describe("proxyFetch", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("uses a 30s default timeout and keeps caller options", async () => {
    const mock = vi.fn().mockResolvedValue(new Response("{}"));
    global.fetch = mock as unknown as typeof fetch;

    await proxyFetch("http://api.example.test/catalog/products", {
      cache: "no-store",
      headers: { authorization: "Bearer test" },
    });

    expect(PROXY_FETCH_TIMEOUT_MS).toBe(30_000);
    const [, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(init.cache).toBe("no-store");
    expect(init.headers).toEqual({ authorization: "Bearer test" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("aborts a slow upstream response", async () => {
    global.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    }) as unknown as typeof fetch;

    await expect(
      proxyFetch("http://api.example.test/admin/orders", {}, 10),
    ).rejects.toThrow();
  });
});
