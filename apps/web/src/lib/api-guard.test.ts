import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  API_JSON_BODY_LIMIT_BYTES,
  API_UPLOAD_STREAM_BODY_LIMIT_BYTES,
  apiBodyLimitForPath,
  evaluateApiRequest,
} from "./api-guard";

function makeRequest(
  pathname: string,
  options: { method?: string; headers?: Record<string, string | undefined> } = {},
) {
  const h = new Map<string, string>();
  for (const [k, v] of Object.entries(options.headers ?? {})) {
    if (v !== undefined) h.set(k.toLowerCase(), v);
  }
  return {
    method: options.method ?? "POST",
    nextUrl: { pathname },
    headers: { get: (name: string) => h.get(name.toLowerCase()) ?? null },
  };
}

describe("evaluateApiRequest", () => {
  beforeEach(() => {
    process.env.ANAN_APP_ORIGIN = "https://app.example.com";
    delete process.env.ANAN_TRUSTED_ORIGINS;
  });
  afterEach(() => {
    delete process.env.ANAN_APP_ORIGIN;
    delete process.env.ANAN_TRUSTED_ORIGINS;
  });

  it("allows a same-origin mutation", () => {
    const result = evaluateApiRequest(
      makeRequest("/api/admin/products", {
        headers: { host: "app.example.com", origin: "https://app.example.com", "content-length": "100" },
      }),
    );
    expect(result).toEqual({ ok: true });
  });

  it("rejects a cross-site mutation", () => {
    const result = evaluateApiRequest(
      makeRequest("/api/admin/products", {
        headers: { host: "app.example.com", origin: "https://evil.example" },
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it("rejects a cross-site mutation on a cookie-authenticated proxy", () => {
    const result = evaluateApiRequest(
      makeRequest("/api/seller/promotions", {
        method: "PATCH",
        headers: { host: "app.example.com", origin: "https://evil.example" },
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it("keeps the documented missing-origin fallback for non-browser callers", () => {
    const result = evaluateApiRequest(
      makeRequest("/api/admin/products", { headers: { host: "app.example.com" } }),
    );
    expect(result).toEqual({ ok: true });
  });

  it("accepts a configured trusted origin", () => {
    const result = evaluateApiRequest(
      makeRequest("/api/auth/demo", {
        headers: { host: "internal.local", origin: "https://app.example.com" },
      }),
    );
    expect(result).toEqual({ ok: true });
  });

  it("allows GET requests without origin checks", () => {
    const result = evaluateApiRequest(
      makeRequest("/api/catalog/products", {
        method: "GET",
        headers: { origin: "https://evil.example" },
      }),
    );
    expect(result).toEqual({ ok: true });
  });

  it("rejects JSON proxy bodies above 1 MiB", () => {
    const result = evaluateApiRequest(
      makeRequest("/api/admin/products", {
        headers: {
          host: "app.example.com",
          origin: "https://app.example.com",
          "content-length": String(API_JSON_BODY_LIMIT_BYTES + 1),
        },
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(413);
  });

  it("allows product image streams up to 12 MiB and rejects larger ones", () => {
    const ok = evaluateApiRequest(
      makeRequest("/api/admin/products/p1/images/direct/stream", {
        headers: {
          host: "app.example.com",
          origin: "https://app.example.com",
          "content-length": String(API_UPLOAD_STREAM_BODY_LIMIT_BYTES),
        },
      }),
    );
    expect(ok).toEqual({ ok: true });

    const tooLarge = evaluateApiRequest(
      makeRequest("/api/seller/products/p1/images/direct/stream", {
        headers: {
          host: "app.example.com",
          origin: "https://app.example.com",
          "content-length": String(API_UPLOAD_STREAM_BODY_LIMIT_BYTES + 1),
        },
      }),
    );
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.status).toBe(413);
  });

  it("exempts only the public MFS webhook forwarder from same-origin checks", () => {
    const webhook = evaluateApiRequest(
      makeRequest("/api/payments/mfs/webhook", {
        headers: { host: "app.example.com", origin: "https://forwarder.example" },
      }),
    );
    expect(webhook).toEqual({ ok: true });

    const customerSubmit = evaluateApiRequest(
      makeRequest("/api/payments/mfs/submit", {
        headers: { host: "app.example.com", origin: "https://evil.example" },
      }),
    );
    expect(customerSubmit.ok).toBe(false);
    if (!customerSubmit.ok) expect(customerSubmit.status).toBe(403);
  });

  it("rejects an invalid Content-Length and normalizes trailing slashes", () => {
    const invalid = evaluateApiRequest(
      makeRequest("/api/admin/products", {
        headers: { host: "app.example.com", "content-length": "not-a-number" },
      }),
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.status).toBe(400);

    expect(apiBodyLimitForPath("/api/admin/products/p1/images/direct/stream/")).toBe(
      API_UPLOAD_STREAM_BODY_LIMIT_BYTES,
    );
    expect(apiBodyLimitForPath("/api/admin/products")).toBe(API_JSON_BODY_LIMIT_BYTES);
  });
});
