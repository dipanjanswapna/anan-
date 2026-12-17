import { describe, expect, it } from "vitest";
import { analyticsPagePath, canTrackAnalytics, isTrackablePath, referrerHostFor } from "./analytics-client";

describe("analytics client rules", () => {
  it("tracks storefront paths only", () => {
    expect(isTrackablePath("/")).toBe(true);
    expect(isTrackablePath("/products/punjabi")).toBe(true);
    expect(isTrackablePath("/admin/analytics")).toBe(false);
    expect(isTrackablePath("/seller/dashboard")).toBe(false);
    expect(isTrackablePath("/api/catalog")).toBe(false);
    expect(isTrackablePath("//evil.example")).toBe(false);
    expect(isTrackablePath("products")).toBe(false);
  });

  it("strips trailing slashes and drops query or hash input", () => {
    expect(analyticsPagePath("/products/punjabi/")).toBe("/products/punjabi");
    expect(analyticsPagePath("/")).toBe("/");
    expect(analyticsPagePath("/products?q=shirt")).toBe("/products");
    expect(analyticsPagePath("/products#top")).toBe("/products");
    expect(analyticsPagePath("/admin")).toBeNull();
    expect(analyticsPagePath(`/${"a".repeat(201)}`)).toBeNull();
  });

  it("sends only foreign referrer hosts", () => {
    expect(referrerHostFor("https://www.google.com/search?q=anan", "anan.com")).toBe("www.google.com");
    expect(referrerHostFor("https://anan.com/products", "anan.com")).toBeNull();
    expect(referrerHostFor("", "anan.com")).toBeNull();
    expect(referrerHostFor("not a url", "anan.com")).toBeNull();
    expect(referrerHostFor("javascript:alert(1)", "anan.com")).toBeNull();
  });

  it("requires analytics consent, no Do Not Track and a storefront path", () => {
    const base = { analyticsConsent: true, doNotTrack: false, pathname: "/products" };
    expect(canTrackAnalytics(base)).toBe(true);
    expect(canTrackAnalytics({ ...base, analyticsConsent: false })).toBe(false);
    expect(canTrackAnalytics({ ...base, doNotTrack: true })).toBe(false);
    expect(canTrackAnalytics({ ...base, pathname: "/admin" })).toBe(false);
  });
});
