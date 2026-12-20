import { ForbiddenException } from "@nestjs/common";
import { AuthorizationService } from "./authorization.service";

describe("AuthorizationService store ownership", () => {
  const service = new AuthorizationService();

  it("allows access to the same store", () => {
    expect(() => service.assertStoreOwnership("store-a", "store-a")).not.toThrow();
    expect(service.canAccessStore("store-a", "store-a")).toBe(true);
  });

  it("blocks cross-store access", () => {
    expect(() => service.assertStoreOwnership("store-a", "store-b")).toThrow(ForbiddenException);
    expect(service.canAccessStore("store-a", "store-b")).toBe(false);
  });

  it("blocks missing store ids", () => {
    expect(() => service.assertStoreOwnership(null, "store-b")).toThrow(ForbiddenException);
    expect(() => service.assertStoreOwnership("store-a", undefined)).toThrow(ForbiddenException);
  });
});