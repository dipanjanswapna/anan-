import { afterEach, describe, expect, it, vi } from "vitest";
import { SERVER_FETCH_TIMEOUT_MS, serverFetch } from "./server-fetch";

describe("serverFetch", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("passes an AbortSignal and keeps caller options", async () => {
    const mock = vi.fn().mockResolvedValue(new Response("ok"));
    global.fetch = mock as unknown as typeof fetch;

    await serverFetch("https://api.example.test/catalog/categories", {
      cache: "no-store",
      headers: { accept: "application/json" },
    });

    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.test/catalog/categories");
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(SERVER_FETCH_TIMEOUT_MS).toBe(8000);
  });

  it("aborts a slow response instead of waiting for the page timeout", async () => {
    global.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    }) as unknown as typeof fetch;

    await expect(
      serverFetch("https://api.example.test/catalog/products", {}, 10),
    ).rejects.toThrow();
  });

  it("keeps a caller-supplied signal", async () => {
    const controller = new AbortController();
    const mock = vi.fn().mockResolvedValue(new Response("ok"));
    global.fetch = mock as unknown as typeof fetch;

    await serverFetch("https://api.example.test/auth/session", { signal: controller.signal });

    expect((mock.mock.calls[0][1] as RequestInit).signal).toBe(controller.signal);
  });
});
