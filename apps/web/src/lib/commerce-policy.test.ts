import { describe, expect, it } from "vitest";
import { deliverySummary, paymentSummary, type CommercePolicy } from "./commerce-policy";

describe("commerce policy copy", () => {
  it("never claims card or mobile money when the policy cannot be read", () => {
    const text = paymentSummary(null);
    expect(text).toBe("Payment options are confirmed at checkout.");
    expect(text).not.toMatch(/card|mobile money|bKash|Nagad/i);
  });

  it("uses the server summary when the policy is available", () => {
    const policy = { paymentSummary: "Cash on delivery is available today." } as CommercePolicy;
    expect(paymentSummary(policy)).toBe("Cash on delivery is available today.");
  });

  it("delivery fallback makes no coverage promise", () => {
    expect(deliverySummary(null)).toBe("Delivery charges are confirmed at checkout.");
  });
});
