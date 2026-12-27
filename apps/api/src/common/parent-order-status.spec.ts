import { aggregateParentOrderStatus } from "./parent-order-status";

describe("aggregateParentOrderStatus", () => {
  it("marks all delivered as DELIVERED", () => {
    expect(aggregateParentOrderStatus(["DELIVERED", "DELIVERED"])).toBe("DELIVERED");
  });

  it("marks shipped or delivered mix as SHIPPED", () => {
    expect(aggregateParentOrderStatus(["SHIPPED", "PENDING_ACCEPTANCE"])).toBe("SHIPPED");
    expect(aggregateParentOrderStatus(["DELIVERED", "SHIPPED"])).toBe("SHIPPED");
  });

  it("marks all cancelled or rejected as CANCELLED", () => {
    expect(aggregateParentOrderStatus(["CANCELLED", "REJECTED"])).toBe("CANCELLED");
  });

  it("marks processing or accepted as PROCESSING", () => {
    expect(aggregateParentOrderStatus(["PROCESSING", "PENDING_ACCEPTANCE"])).toBe("PROCESSING");
    expect(aggregateParentOrderStatus(["ACCEPTED", "PENDING_ACCEPTANCE"])).toBe("PROCESSING");
  });

  it("keeps pending orders pending", () => {
    expect(aggregateParentOrderStatus(["PENDING_ACCEPTANCE", "PENDING_ACCEPTANCE"])).toBe("PENDING_SELLER_ACCEPTANCE");
    expect(aggregateParentOrderStatus([])).toBe("PENDING_SELLER_ACCEPTANCE");
  });
});
