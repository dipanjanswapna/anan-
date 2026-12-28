import { describe, expect, it } from "vitest";
import { deliveryGrossPaisa, sellerDeliveryDetailParts, sellerDeliveryLabel } from "./delivery-summary";

describe("delivery summary", () => {
  it("gross prefers server gross, falls back to fee+discount", () => {
    expect(deliveryGrossPaisa({ totalPaisa: "0", grossFeePaisa: "6000", shippingDiscountPaisa: "6000" })).toBe(6000n);
    expect(deliveryGrossPaisa({ totalPaisa: "3000", shippingDiscountPaisa: "3000" })).toBe(6000n);
  });
  it("labels free delivery and detail parts", () => {
    expect(sellerDeliveryLabel({ deliveryFeePaisa: "0", grossFeePaisa: "6000" })).toBe("Free delivery");
    expect(sellerDeliveryDetailParts({ zone: "INSIDE_DHAKA", reason: "SELLER_FREE" })).toEqual(["Inside Dhaka", "Seller free delivery"]);
    expect(sellerDeliveryDetailParts({ zone: "OUTSIDE_DHAKA", reason: "SELLER_FLAT" })).toEqual(["Outside Dhaka", "Seller's own rate"]);
  });
});
