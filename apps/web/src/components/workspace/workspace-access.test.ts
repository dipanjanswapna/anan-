import { describe, expect, it } from "vitest";
import { canAccessWorkspace } from "./workspace-access";

describe("canAccessWorkspace", () => {
  it("allows ADMIN and STAFF into the admin console", () => {
    expect(canAccessWorkspace("admin", "ADMIN")).toBe(true);
    expect(canAccessWorkspace("admin", "STAFF")).toBe(true);
  });

  it("refuses CUSTOMER and SELLER from the admin console", () => {
    expect(canAccessWorkspace("admin", "CUSTOMER")).toBe(false);
    expect(canAccessWorkspace("admin", "SELLER")).toBe(false);
  });

  it("allows only SELLER into the seller centre", () => {
    expect(canAccessWorkspace("seller", "SELLER")).toBe(true);
    expect(canAccessWorkspace("seller", "CUSTOMER")).toBe(false);
    expect(canAccessWorkspace("seller", "ADMIN")).toBe(false);
    expect(canAccessWorkspace("seller", "STAFF")).toBe(false);
  });

  it("refuses missing or unknown roles everywhere", () => {
    expect(canAccessWorkspace("admin", null)).toBe(false);
    expect(canAccessWorkspace("admin", undefined)).toBe(false);
    expect(canAccessWorkspace("seller", "")).toBe(false);
    expect(canAccessWorkspace("admin", "SUPER_ADMIN")).toBe(false);
  });
});
