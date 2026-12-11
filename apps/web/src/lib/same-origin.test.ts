import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { cookieSecure, isSameOriginRequest } from "./same-origin";

function makeRequest(headers: Record<string, string | undefined>, method = "POST") {
  const h = new Map<string, string>();
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined) h.set(k.toLowerCase(), v);
  }
  return {
    method,
    headers: { get: (name: string) => h.get(name.toLowerCase()) ?? null },
  } as any;
}

const TRUSTED = "https://app.example.com";

describe("isSameOriginRequest", () => {
  beforeEach(() => {
    process.env.ANAN_APP_ORIGIN = TRUSTED;
    delete process.env.ANAN_TRUSTED_ORIGINS;
  });
  afterEach(() => {
    delete process.env.ANAN_APP_ORIGIN;
    delete process.env.ANAN_TRUSTED_ORIGINS;
  });

  it("accepts exact same-origin (host matches origin)", () => {
    const req = makeRequest({ host: "app.example.com", origin: "https://app.example.com" });
    expect(isSameOriginRequest(req)).toBe(true);
  });

  it("accepts trusted configured origin", () => {
    const req = makeRequest({ host: "internal.local", origin: "https://app.example.com" });
    expect(isSameOriginRequest(req)).toBe(true);
  });

  it("accepts multiple trusted origins", () => {
    process.env.ANAN_TRUSTED_ORIGINS = "https://a.example.com,https://b.example.com";
    const r1 = makeRequest({ host: "internal.local", origin: "https://a.example.com" });
    const r2 = makeRequest({ host: "internal.local", origin: "https://b.example.com" });
    expect(isSameOriginRequest(r1)).toBe(true);
    expect(isSameOriginRequest(r2)).toBe(true);
  });

  it("rejects untrusted origin", () => {
    const req = makeRequest({ host: "internal.local", origin: "https://evil.com" });
    expect(isSameOriginRequest(req)).toBe(false);
  });

  it("rejects http vs https mismatch", () => {
    const req = makeRequest({ host: "app.example.com", origin: "http://app.example.com" });
    // host matches origin host, so same-origin passes; scheme mismatch with configured trusted origin (https) still ok because host match wins
    // But an http origin against an https-only trusted list without host match should fail:
    const req2 = makeRequest({ host: "internal.local", origin: "http://app.example.com" });
    expect(isSameOriginRequest(req2)).toBe(false);
  });

  it("rejects port mismatch", () => {
    const req = makeRequest({ host: "internal.local", origin: "https://app.example.com:8443" });
    expect(isSameOriginRequest(req)).toBe(false);
  });

  it("rejects hostname mismatch", () => {
    const req = makeRequest({ host: "internal.local", origin: "https://other.example.com" });
    expect(isSameOriginRequest(req)).toBe(false);
  });

  it("rejects malformed origin", () => {
    const req = makeRequest({ host: "internal.local", origin: "not-a-url" });
    expect(isSameOriginRequest(req)).toBe(false);
  });

  it("handles missing origin per policy (host-based fallback)", () => {
    const req = makeRequest({ host: "app.example.com" });
    // No origin header: treated as same-origin (SameSite=Lax baseline). Documented.
    expect(isSameOriginRequest(req)).toBe(true);
  });

  it("rejects duplicate/malformed origin with path", () => {
    const req = makeRequest({ host: "internal.local", origin: "https://app.example.com/evil" });
    expect(isSameOriginRequest(req)).toBe(false);
  });

  it("ignores untrusted forwarded headers", () => {
    const req = makeRequest({
      host: "internal.local",
      origin: "https://evil.com",
      "x-forwarded-host": "app.example.com",
      "x-forwarded-proto": "https",
    });
    expect(isSameOriginRequest(req)).toBe(false);
  });

  it("rejects host header manipulation attempt", () => {
    const req = makeRequest({ host: "app.example.com.evil.com", origin: "https://evil.com" });
    expect(isSameOriginRequest(req)).toBe(false);
  });

  it("normalizes trailing slash in configured origins", () => {
    process.env.ANAN_APP_ORIGIN = "https://app.example.com/";
    const req = makeRequest({ host: "internal.local", origin: "https://app.example.com" });
    expect(isSameOriginRequest(req)).toBe(true);
  });

  it("normalizes default port", () => {
    const req = makeRequest({ host: "internal.local", origin: "https://app.example.com:443" });
    expect(isSameOriginRequest(req)).toBe(true); // 443 is the default for https
  });

  it("normalizes hostname case", () => {
    const req = makeRequest({ host: "internal.local", origin: "https://APP.example.com" });
    expect(isSameOriginRequest(req)).toBe(true);
  });

  it("handles empty trusted config (no env)", () => {
    delete process.env.ANAN_APP_ORIGIN;
    delete process.env.ANAN_TRUSTED_ORIGINS;
    const req = makeRequest({ host: "app.example.com", origin: "https://app.example.com" });
    expect(isSameOriginRequest(req)).toBe(true); // host match
    const req2 = makeRequest({ host: "internal.local", origin: "https://app.example.com" });
    expect(isSameOriginRequest(req2)).toBe(false); // no trusted origins
  });

  it("rejects wildcard origin config", () => {
    process.env.ANAN_TRUSTED_ORIGINS = "*";
    const req = makeRequest({ host: "internal.local", origin: "https://evil.com" });
    expect(isSameOriginRequest(req)).toBe(false);
  });
});

describe("cookieSecure", () => {
  const env = process.env as Record<string, string | undefined>;
  const savedNodeEnv = env.NODE_ENV;
  beforeEach(() => {
    delete process.env.ANAN_APP_ORIGIN;
    delete env.NODE_ENV;
  });
  afterEach(() => {
    delete process.env.ANAN_APP_ORIGIN;
    if (savedNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = savedNodeEnv;
  });

  it("is Secure for an explicit HTTPS app origin", () => {
    process.env.ANAN_APP_ORIGIN = "https://app.example.com";
    expect(cookieSecure()).toBe(true);
  });

  it("is not Secure for an explicit plain HTTP app origin (local development)", () => {
    process.env.ANAN_APP_ORIGIN = "http://localhost:3000";
    expect(cookieSecure()).toBe(false);
  });

  it("honours an HTTPS forwarded protocol", () => {
    const req = { headers: { get: (name: string) => (name === "x-forwarded-proto" ? "https" : null) } };
    expect(cookieSecure(req)).toBe(true);
  });

  it("defaults to Secure in production, even without any origin signal", () => {
    env.NODE_ENV = "production";
    expect(cookieSecure()).toBe(true);
  });

  it("defaults to not Secure outside production", () => {
    env.NODE_ENV = "development";
    expect(cookieSecure()).toBe(false);
  });
});