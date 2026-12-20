import { ForbiddenException } from "@nestjs/common";
import { CustomerOwnershipService } from "./customer-ownership.service";

describe("CustomerOwnershipService", () => {
  const service = new CustomerOwnershipService();

  it("allows access to own resource", () => {
    expect(() => service.assertOwnResource("cust-a", "cust-a")).not.toThrow();
    expect(service.canAccess("cust-a", "cust-a")).toBe(true);
  });

  it("blocks cross-customer access", () => {
    expect(() => service.assertOwnResource("cust-a", "cust-b")).toThrow(ForbiddenException);
    expect(service.canAccess("cust-a", "cust-b")).toBe(false);
  });

  it("blocks missing ids", () => {
    expect(() => service.assertOwnResource(null, "cust-b")).toThrow(ForbiddenException);
    expect(() => service.assertOwnResource("cust-a", undefined)).toThrow(ForbiddenException);
  });
});