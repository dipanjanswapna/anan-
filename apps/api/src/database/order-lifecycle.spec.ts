import { aggregateParentOrderStatus } from "./order-lifecycle";

describe("aggregateParentOrderStatus", () => {
  it("leaves the parent alone while any seller order waits for acceptance", () => {
    expect(aggregateParentOrderStatus(["PENDING_ACCEPTANCE", "DELIVERED"])).toBeNull();
    expect(aggregateParentOrderStatus(["AWAITING_ADMIN_CONFIRMATION", "CANCELLED"])).toBeNull();
    expect(aggregateParentOrderStatus([])).toBeNull();
  });

  it("cancels the parent only when every seller order is rejected or cancelled", () => {
    expect(aggregateParentOrderStatus(["REJECTED", "CANCELLED"])).toBe("CANCELLED");
    expect(aggregateParentOrderStatus(["CANCELLED", "DELIVERED"])).toBe("PARTIALLY_COMPLETED");
  });

  it("marks the parent delivered only when every seller order is delivered", () => {
    expect(aggregateParentOrderStatus(["DELIVERED", "DELIVERED"])).toBe("DELIVERED");
  });

  it("uses PARTIALLY_COMPLETED for delivered plus cancelled or rejected parcels", () => {
    expect(aggregateParentOrderStatus(["DELIVERED", "CANCELLED", "REJECTED"])).toBe("PARTIALLY_COMPLETED");
    expect(aggregateParentOrderStatus(["DELIVERED", "CANCELLED"])).toBe("PARTIALLY_COMPLETED");
  });

  it("uses PARTIALLY_SHIPPED when shipped parcels mix with open, delivered or closed parcels", () => {
    expect(aggregateParentOrderStatus(["SHIPPED", "PROCESSING"])).toBe("PARTIALLY_SHIPPED");
    expect(aggregateParentOrderStatus(["DELIVERED", "PROCESSING"])).toBe("PARTIALLY_SHIPPED");
    expect(aggregateParentOrderStatus(["SHIPPED", "CANCELLED"])).toBe("SHIPPED");
    expect(aggregateParentOrderStatus(["SHIPPED", "SHIPPED"])).toBe("SHIPPED");
  });

  it("is PROCESSING when all seller orders are accepted or processing", () => {
    expect(aggregateParentOrderStatus(["ACCEPTED", "PROCESSING"])).toBe("PROCESSING");
    expect(aggregateParentOrderStatus(["PROCESSING", "CANCELLED"])).toBe("PROCESSING");
  });
});
