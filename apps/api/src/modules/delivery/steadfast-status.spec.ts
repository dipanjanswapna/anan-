import { mapProviderStatus } from "./courier-client";

/**
 * Steadfast (Packzy) status words from the API guide.
 * Rider-reported outcomes arrive as "*_approval_pending" and must NOT be
 * treated as final: ANAN keeps the parcel in transit until Steadfast
 * confirms delivered / partial_delivered / cancelled.
 */
describe("Steadfast status mapping", () => {
  it.each([
    ["delivered_approval_pending", "IN_TRANSIT"],
    ["partial_delivered_approval_pending", "IN_TRANSIT"],
    ["cancelled_approval_pending", "IN_TRANSIT"],
    ["unknown_approval_pending", "IN_TRANSIT"],
    ["delivered", "DELIVERED"],
    ["partial_delivered", "DELIVERED"],
    ["cancelled", "DELIVERY_FAILED"],
    ["partial_delivered_return_received", "RETURNED"],
    ["cancelled_return_received", "RETURNED"],
    ["pending", "LABEL_CREATED"],
    ["in_review", "LABEL_CREATED"],
    ["hold", "LABEL_CREATED"],
    ["exceptional", "UNKNOWN"],
  ] as const)("maps %s -> %s", (raw, expected) => {
    expect(mapProviderStatus("STEADFAST", raw).mapping).toBe(expected);
  });

  it("keeps the raw word for display", () => {
    const update = mapProviderStatus("STEADFAST", "delivered_approval_pending");
    expect(update.providerStatus).toBe("delivered_approval_pending");
  });
});
