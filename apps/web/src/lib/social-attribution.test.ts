import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearSocialAttributionToken,
  recordSocialProductClick,
  socialAttributionToken,
} from "./social-attribution";

const TOKEN = "sat_" + "a".repeat(43);

function stubStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("social attribution token storage", () => {
  it("keeps the token minted by a product click", async () => {
    const store = stubStorage();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          attributionToken: TOKEN,
          attributionExpiresAt: new Date(Date.now() + 60_000).toISOString(),
        }),
      })),
    );
    recordSocialProductClick("post-1", "prod-1");
    await vi.waitFor(() => expect(store.size).toBe(1));
    expect(socialAttributionToken()).toBe(TOKEN);
  });

  it("ignores a click response without a well-formed token", async () => {
    const store = stubStorage();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ recorded: true }) })),
    );
    recordSocialProductClick("post-1", "prod-1");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(store.size).toBe(0);
    expect(socialAttributionToken()).toBeUndefined();
  });

  it("drops an expired token instead of sending it to checkout", () => {
    stubStorage({
      "anan:social-attribution": JSON.stringify({
        token: TOKEN,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    });
    expect(socialAttributionToken()).toBeUndefined();
  });

  it("clears the token after an order is placed", () => {
    stubStorage({
      "anan:social-attribution": JSON.stringify({
        token: TOKEN,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
    clearSocialAttributionToken();
    expect(socialAttributionToken()).toBeUndefined();
  });
});
