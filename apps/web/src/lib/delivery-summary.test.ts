import { describe, expect, it } from "vitest";
import { deliveryGrossPaisa, paisaValue, sellerDeliveryLabel } from "./delivery-summary";

describe("delivery summary", () => {
  it("uses the server gross fee when present", () => {
    expect(deliveryGrossPaisa({ totalPaisa: "4000", grossFeePaisa: "10000", shippingDiscountPaisa: "6000" })).toBe(10000n);
  });

  it("rebuilds the gross fee from total plus discount when the field is missing", () => {
    expect(deliveryGrossPaisa({ totalPaisa: "4000", shippingDiscountPaisa: "6000" })).toBe(10000n);
    expect(deliveryGrossPaisa({ totalPaisa: "7000" })).toBe(7000n);
  });

  it("falls back to seller rows when the top-level gross fee is missing", () => {
    expect(
      deliveryGrossPaisa({
        totalPaisa: "5000",
        sellers: [
          { deliveryFeePaisa: "2000", grossFeePaisa: "4000" },
          { deliveryFeePaisa: "0", shippingDiscountPaisa: "7000" },
          { deliveryFeePaisa: "3000" },
        ],
      }),
    ).toBe(14000n);
  });

  it("labels a fully waived seller delivery as free", () => {
    expect(sellerDeliveryLabel({ deliveryFeePaisa: "0", grossFeePaisa: "7000" })).toBe("Free delivery");
    expect(sellerDeliveryLabel({ deliveryFeePaisa: "3000", grossFeePaisa: "7000" })).toBe("3000");
  });

  it("treats malformed money strings as zero", () => {
    expect(paisaValue("12.50")).toBe(0n);
    expect(paisaValue(null)).toBe(0n);
    expect(paisaValue("500")).toBe(500n);
  });
});
