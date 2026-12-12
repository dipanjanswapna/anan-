import { mapProviderStatus } from "./courier-client";

/**
 * RedX status words from the OpenAPI doc (parcel/info status + webhook
 * status). "paid" only means RedX settled the COD with the merchant; it
 * must never mark a parcel delivered. "ready-for-delivery" means RedX
 * received the parcel from the merchant, so it is picked up, not in transit.
 */
describe("RedX status mapping", () => {
  it.each([
    ["pickup-pending", "PICKED_UP"],
    ["ready-for-delivery", "PICKED_UP"],
    ["delivery-in-progress", "OUT_FOR_DELIVERY"],
    ["delivered", "DELIVERED"],
    ["agent-hold", "LABEL_CREATED"],
    ["agent-returning", "RETURNED"],
    ["returned", "RETURNED"],
    ["agent-area-change", "IN_TRANSIT"],
    ["paid", "UNKNOWN"],
    ["cancelled", "DELIVERY_FAILED"],
  ] as const)("maps %s -> %s", (raw, expected) => {
    expect(mapProviderStatus("REDX", raw).mapping).toBe(expected);
  });

  it.each([["ready-for-delivery"], ["delivery-in-progress"], ["agent-hold"]])(
    "does not let generic words override RedX %s",
    (raw) => {
      const mapping = mapProviderStatus("REDX", raw).mapping;
      expect(mapping).not.toBe("DELIVERED");
    },
  );

  it("keeps the raw word for display", () => {
    expect(mapProviderStatus("REDX", "delivery-in-progress").providerStatus).toBe("delivery-in-progress");
  });
});
