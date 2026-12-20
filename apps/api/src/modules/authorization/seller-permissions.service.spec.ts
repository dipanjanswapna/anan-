import { SellerPermissionsService } from "./seller-permissions.service";

describe("SellerPermissionsService", () => {
  const service = new SellerPermissionsService();

  it("returns all permissions for a seller", () => {
    const perms = service.permissionsForUser("SELLER");
    expect(perms.length).toBeGreaterThan(0);
    expect(perms).toContain("dashboard.view");
  });

  it("returns empty for non-seller", () => {
    expect(service.permissionsForUser("CUSTOMER")).toEqual([]);
  });

  it("hasPermission checks allowlist", () => {
    expect(service.hasPermission("SELLER", "products.view")).toBe(true);
    expect(service.hasPermission("SELLER", "not.a.permission")).toBe(false);
    expect(service.hasPermission("CUSTOMER", "products.view")).toBe(false);
  });
});