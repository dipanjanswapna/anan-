import { mapProviderStatus, redxParcelChargePaisa, redxParcelStatus } from "./courier-client";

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

  it.each([
    ["Parcel has been picked up from the merchant", "PICKED_UP"],
    ["Parcel is out for delivery to the customer", "OUT_FOR_DELIVERY"],
    ["Parcel has been delivered to Muhammad Sakib", "DELIVERED"],
    ["Parcel has been returned to the merchant", "RETURNED"],
    ["Delivery attempt failed. Please collect the parcel.", "DELIVERY_FAILED"],
    ["Parcel is in transit to the destination hub", "IN_TRANSIT"],
    ["Package is created successfully", "LABEL_CREATED"],
    ["COD has been paid to the merchant", "UNKNOWN"],
  ] as const)("maps track sentence %s -> %s", (raw, expected) => {
    expect(mapProviderStatus("REDX", raw).mapping).toBe(expected);
  });

  it("reads top-level parcel/info shape", () => {
    const info = { tracking_id: "20A316MOG0DI", charge: 60, status: "pickup-pending", pickup_location: { id: 504839, area_id: 1 } };
    expect(redxParcelChargePaisa(info)).toBe(6000n);
    expect(redxParcelStatus(info)).toBe("pickup-pending");
  });

  it("reads wrapped parcel/info shape", () => {
    const info = { parcel: { charge: 65, status: "delivery-in-progress" } };
    expect(redxParcelChargePaisa(info)).toBe(6500n);
    expect(redxParcelStatus(info)).toBe("delivery-in-progress");
  });

  it("keeps the raw word for display", () => {
    expect(mapProviderStatus("REDX", "delivery-in-progress").providerStatus).toBe("delivery-in-progress");
  });
});
